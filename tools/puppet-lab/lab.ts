// 2Dの顔の試験ページ。ユドナリウム本体と同じ描画エンジン(puppet-renderer)で、PSD や .p2d を手軽に試す。
// PSD はこのブラウザの中で変換するだけで、どこにも送らない。
import { IdleMotion, FaceMotion, PoseBlend } from '../../src/app/class/model/face-motion';
import { puppetExpressions, TRACKED_NAMES } from '../../src/app/class/model/puppet-expression';
import { expressionLabel, isPresetSelected, listPresets, selectedPose, toggleExpression, togglePreset } from '../../src/app/class/model/face-expression';
import { exposureSheet, findExposures } from './exposure';
import { HEAD_GESTURES, withGesture } from '../../src/app/class/model/head-gesture-data';
import { decodePuppet, defaultGroup, Puppet, PuppetLayer, replaceHeader } from '../../src/app/class/model/puppet-format';
import { parseManifest, PuppetManifest } from '../../src/app/class/model/puppet-manifest';
import { convertPsd } from '../../src/app/class/model/psd-to-puppet';
import { KeyformData } from '../../src/app/class/model/puppet-keyform';
import { parseBodyTurn } from '../../src/app/class/model/puppet-bodyturn';
import { isTuning } from '../../src/app/class/model/puppet-tuning';
import { isViewMaterials, parseViewMaterials, ViewMaterialData } from '../../src/app/class/model/puppet-view';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { visiblePicture } from '../../src/app/class/model/puppet-window';
import { isDepthProfile, isShapeKeys, isShapeTuning, sha256, ShapeStudy } from './shapes';
import { Study } from './study';
import { initMeasure, isMeasuring } from './measure-ui';
import { initTurnScan, isScanning } from './turn-scan';
import { isLayerTuning, LayerEditor, makeGrid } from './editor';
import { isMarks, MarkEditor } from './marks';
import { updateOverlayPointer } from './pointer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- 前回のファイルを覚える(直しては試す繰り返しが楽になる) ----
const DB = 'puppet-lab';
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function remember(name: string, data: ArrayBuffer) {
  try {
    let db = await openDb();
    db.transaction('files', 'readwrite').objectStore('files').put({ name: name, data: data }, 'last');
  } catch (e) { console.warn(e); }
}
async function recall(): Promise<{ name: string, data: ArrayBuffer }> {
  try {
    let db = await openDb();
    return await new Promise(resolve => {
      let request = db.transaction('files').objectStore('files').get('last');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  } catch (e) { return null; }
}

// ---- 状態 ----
let renderer: PuppetRenderer = null;
let puppet: Puppet = null;
let fileName = '';
let exportBlob: Blob = null; // 開いているものの .p2d
let study: Study = null;
let shapes: ShapeStudy = null;
let editor: LayerEditor = null;
let marks: MarkEditor = null;
let psdHash = '', manifestHash = ''; // 開いた PSD と、添えた manifest.json のファイルの SHA-256(形状キーの照合に使う)
let manifest: PuppetManifest = null; // 添えた manifest.json
let viewSpec: ViewMaterialData = null; // 添えた視点別素材の JSON(manifest の中のものより優先する)
let viewNotes: string[] = [];
let lastSource: { name: string, data: ArrayBuffer, kind: 'psd' | 'p2d' } = null;
const idle = new IdleMotion();
const manual: { [name: string]: number } = {};
const available = puppetExpressions();
const poseBlend = new PoseBlend();
let gesture: { id: string, startedAt: number } = null;
// 録画用に、顔を9方向へ回す動き(鼻で円を描く)。終わると、範囲と待機の動きを元に戻す
let orbit: { startedAt: number, seconds: number, yaw: number, pitch: number, restore: { yawLimit: number, pitchLimit: number } | null, idle: boolean } = null;
let chooseNow: (names: string[]) => void = () => {}; // 表情ボタンと同じ選び方(自動の試験から使う)

// ---- 動作の試験(押すと自動で動く) ----
interface AutoStep { at: number; text: string; run: () => void }
interface AutoTest { id: string; label: string; steps: AutoStep[]; end: number }
let auto: { steps: AutoStep[], end: number, startedAt: number, next: number } = null;

function setSlider(id: string, value: number) {
  values[id] = value;
  let input = $('s-' + id) as HTMLInputElement;
  input.value = String(value);
  input.nextElementSibling.textContent = value.toFixed(2);
}
function startGesture(id: string) {
  let item = HEAD_GESTURES.find(entry => entry.id === id);
  if (item.hand && renderer && !renderer.hasHand(item.hand(0).name)) return false;
  gesture = { id: id, startedAt: performance.now() };
  return true;
}
// 試験の前と後の、いつもの状態(首と目線は正面、表情なし、待機の動きだけ)
function calm() {
  for (let [id, , , , start] of SLIDERS) setSlider(id, start);
  ($('idle') as HTMLInputElement).checked = true;
  ($('follow') as HTMLInputElement).checked = false;
  ($('wander') as HTMLInputElement).checked = false;
  chooseNow([]);
  gesture = null;
}

function autoTests(): AutoTest[] {
  let tests: AutoTest[] = [];
  let add = (id: string, label: string, steps: AutoStep[], end: number) => tests.push({ id, label, steps: [{ at: 0, text: '', run: calm }, ...steps, { at: end, text: '', run: calm }], end });
  add('breath', '呼吸・待機', [{ at: 0.1, text: '呼吸と待機の動き(まばたき・わずかな首振り・肩と胸のゆれ)を見ています', run: () => {} }], 8);
  add('look', '首と視線', [{ at: 0.1, text: '首と視線が動き続けます', run: () => ($('wander') as HTMLInputElement).checked = true }], 9);
  // 表情は代表的なものだけ(全部は「表情ボタン」で選べる)
  let pick = ['笑顔', '満面の笑み', 'ウインク', '怒り', '悲しみ', '驚き', '照れ', '目を閉じる', 'わーい', 'ガーン', '目が回る', 'ぷんぷん', 'メロメロ'];
  let faces = (toon: boolean) => {
    let list = listPresets(available).filter(preset => !!preset.toon === toon);
    let chosen = list.filter(preset => pick.includes(preset.label));
    return chosen.length ? chosen : list.slice(0, 6);
  };
  for (let [id, label, list] of [['face', '表情', faces(false)], ['toon', '漫画風の表情', faces(true)]] as [string, string, ReturnType<typeof faces>][]) {
    if (!list.length) continue;
    add(id, label, list.map((preset, i) => ({ at: 0.3 + i * 1.5, text: `${label}: ${preset.label}`, run: () => chooseNow(togglePreset([], available, preset)) })), 0.3 + list.length * 1.5);
  }
  let vowels: [string, string][] = [['aa', 'あ'], ['ih', 'い'], ['ou', 'う'], ['ee', 'え'], ['oh', 'お']];
  add('mouth', '口', vowels.flatMap(([id, name], i) => [
    { at: 0.3 + i * 0.7, text: `口: ${name}`, run: () => setSlider(id, 1) },
    { at: 0.3 + i * 0.7 + 0.45, text: `口: ${name}`, run: () => setSlider(id, 0) }]), 0.3 + vowels.length * 0.7 + 0.3);
  let gestureSteps = (ids: string[]) => {
    let at = 0.3, steps: AutoStep[] = [];
    for (let item of HEAD_GESTURES.filter(entry => ids.includes(entry.id))) {
      steps.push({ at, text: `しぐさ: ${item.label}`, run: () => { if (!startGesture(item.id)) $('autonow').textContent = `しぐさ: ${item.label}(この絵には手の絵が無いので飛ばしました)`; } });
      at += item.seconds + 0.4;
    }
    return { steps, end: at };
  };
  let others = HEAD_GESTURES.map(item => item.id).filter(id => id !== 'wave' && !/^turn\d/.test(id));
  let g1 = gestureSteps(others), g2 = gestureSteps(['wave']);
  add('gestures', 'しぐさ', g1.steps, g1.end);
  add('wave', '手を振る', g2.steps, g2.end);
  add('hop', '弾み', [0, 1, 2].map(i => ({ at: 0.3 + i * 1.8, text: '全身の弾み', run: () => { if (study.tuningNow.hopReact) renderer?.hop(); else $('autonow').textContent = '弾みが「なし」です。「動きの強さ」の「全身の弾み」で選んでください'; } })), 6);
  return tests;
}

function runAuto(ids: string[]) {
  if (!renderer) { $('autonow').textContent = '先に PSD か .p2d を開いてください'; return; }
  let steps: AutoStep[] = [], offset = 0, tests = autoTests();
  for (let test of tests.filter(entry => ids.includes(entry.id))) {
    steps.push(...test.steps.map(step => ({ ...step, at: step.at + offset })));
    offset += test.end + 0.6;
  }
  steps.sort((a, b) => a.at - b.at);
  auto = { steps, end: offset, startedAt: performance.now(), next: 0 };
}
function startOrbit() {
  if (!renderer) { $('autonow').textContent = '先に PSD か .p2d を開いてください'; return; }
  stopOrbit();
  let tuning = study.tuningNow, wide = ($('orbitrange') as HTMLSelectElement).value === 'wide';
  let restore = wide ? { yawLimit: tuning.yawLimit, pitchLimit: tuning.pitchLimit } : null;
  if (wide) study.patchTuning({ yawLimit: 30, pitchLimit: 20 });
  let now = study.tuningNow, idle = ($('idle') as HTMLInputElement).checked;
  if (($('orbitquiet') as HTMLInputElement).checked) ($('idle') as HTMLInputElement).checked = false;
  orbit = { startedAt: performance.now(), seconds: Number(($('orbitsec') as HTMLSelectElement).value), yaw: now.yawLimit * 1.1, pitch: now.pitchLimit * 1.1, restore: restore, idle: idle };
  $('autonow').textContent = `顔を回しています(約 ${orbit.seconds} 秒。左右 ${now.yawLimit}°・上下 ${now.pitchLimit}°)`;
}
function stopOrbit(text = '') {
  if (!orbit) return;
  if (orbit.restore) study.patchTuning(orbit.restore);
  ($('idle') as HTMLInputElement).checked = orbit.idle;
  orbit = null;
  if (text) $('autonow').textContent = text;
}
// 鼻の通り道: 正面 → 上 → (右上・右・右下・下・左下・左・左上) → 上 → 正面。一回りは一定の速さ
function orbitPath(u: number, yaw: number, pitch: number): { yaw: number, pitch: number } {
  let ease = (t: number) => t * t * (3 - 2 * t);
  if (u < 0.1) return { yaw: 0, pitch: -pitch * ease(u / 0.1) };
  if (0.9 <= u) return { yaw: 0, pitch: -pitch * (1 - ease((u - 0.9) / 0.1)) };
  let angle = 2 * Math.PI * (u - 0.1) / 0.8;
  return { yaw: yaw * Math.sin(angle), pitch: -pitch * Math.cos(angle) };
}
function stopAuto(text: string) {
  if (!auto) return;
  auto = null;
  calm();
  $('autonow').textContent = text;
}

// 首と目線を正面にし、動き続けるものを止める。表情はそのまま(目印・塗りの編集用)
function frontView() {
  for (let [id, , , , start] of SLIDERS.filter(([id]) => /^(head|eye)/.test(id))) {
    values[id] = start;
    let input = $('s-' + id) as HTMLInputElement;
    input.value = String(start);
    input.nextElementSibling.textContent = String(start);
  }
  for (let id of ['idle', 'follow', 'wander']) ($(id) as HTMLInputElement).checked = false;
  gesture = null;
  $('status').textContent = '正面で止めました。「動かす」タブの「待機の動き」で、また動かせます';
}
let pointer = { x: 0, y: 0, inside: false };

const SLIDERS: [string, string, number, number, number][] = [
  // id, ラベル, 最小, 最大, 初期値
  ['headYaw', '首 左右(度)', -30, 30, 0],
  ['headPitch', '首 上下(度・下が正)', -20, 20, 0],
  ['headRoll', '首 傾き(度)', -25, 25, 0],
  ['eyeYaw', '目線 左右(度)', -30, 30, 0],
  ['eyePitch', '目線 上下(度・下が正)', -20, 20, 0],
  ['blinkLeft', 'まばたき 本人の左', 0, 1, 0],
  ['blinkRight', 'まばたき 本人の右', 0, 1, 0],
  ['aa', '口 あ', 0, 1, 0],
  ['ih', '口 い', 0, 1, 0],
  ['ou', '口 う', 0, 1, 0],
  ['ee', '口 え', 0, 1, 0],
  ['oh', '口 お', 0, 1, 0],
  ['track_smile_L', 'カメラの笑顔 本人の左', 0, 1, 0],
  ['track_smile_R', 'カメラの笑顔 本人の右', 0, 1, 0],
  ['track_frown', 'カメラのへの字', 0, 1, 0],
  ['track_wide', 'カメラの目の見開き', 0, 1, 0],
];
const values: { [id: string]: number } = {};

function buildControls() {
  let box = $('sliders');
  for (let [id, label, min, max, start] of SLIDERS) {
    values[id] = start;
    let row = document.createElement('label');
    row.className = 'row';
    let text = document.createElement('span');
    text.textContent = label;
    let input = document.createElement('input');
    input.type = 'range'; input.id = 's-' + id;
    input.min = String(min); input.max = String(max); input.step = "any"; input.value = String(start);
    let shown = document.createElement('output');
    shown.textContent = String(start);
    input.oninput = () => { values[id] = Number(input.value); shown.textContent = Number(input.value).toFixed(2); };
    row.append(text, input, shown);
    box.append(row);
  }
  // 表情はユドナリウムの顔ウィンドウと同じ選び方(同じ場所のものは入れ替わる)。ボタンは日本語、元の名前はマウスを乗せると出る
  let strength = () => Number(($('strength') as HTMLInputElement).value) / 100;
  let choose = chooseNow = (names: string[]) => {
    for (let name of Object.keys(manual)) delete manual[name];
    for (let name of names) manual[name] = strength();
    $('expressions').querySelectorAll('button').forEach((button: HTMLButtonElement) => button.classList.toggle('on',
      button.dataset.preset ? isPresetSelected(names, available, listPresets(available)[Number(button.dataset.preset)]) : names.includes(button.dataset.name)));
  };
  let row = (title: string) => {
    let box = document.createElement('div'); box.className = 'exprow';
    let head = document.createElement('span'); head.textContent = title; box.append(head);
    $('expressions').append(box);
    return box;
  };
  let presetRow = row('組み合わせ'), toonRow = row('漫画風');
  listPresets(available).forEach((preset, i) => {
    let button = document.createElement('button');
    button.textContent = preset.label; button.dataset.preset = String(i);
    button.title = preset.names.map(expressionLabel).join(' + ') + (preset.pose ? '(頭の向き・視線つき)' : '');
    button.onclick = () => choose(togglePreset(Object.keys(manual), available, preset));
    (preset.toon ? toonRow : presetRow).append(button);
  });
  for (let [group, title] of [['face', '顔全体'], ['eye', '目'], ['brow', '眉'], ['mouth', '口'], ['mark', '漫符(いくつでも)']] as [string, string][]) {
    let box = row(title);
    for (let info of available.filter(info => info.group === group)) {
      let button = document.createElement('button');
      button.textContent = expressionLabel(info.name); button.title = info.name; button.dataset.name = info.name;
      button.onclick = () => choose(toggleExpression(Object.keys(manual), available, info.name));
      box.append(button);
    }
  }
  $('strength').oninput = () => {
    for (let name of Object.keys(manual)) manual[name] = Number(($('strength') as HTMLInputElement).value) / 100;
  };
  for (let item of HEAD_GESTURES) {
    let button = document.createElement('button');
    button.textContent = item.label;
    button.onclick = () => {
      if (item.hand && renderer && !renderer.hasHand(item.hand(0).name)) {
        $('status').textContent = 'この絵には、手のポーズの絵(非表示の arm_lower_L__wave など)がありません';
        return;
      }
      gesture = { id: item.id, startedAt: performance.now() };
    };
    $(item.body ? 'bodygestures' : 'gestures').append(button);
  }
  let tests = autoTests();
  for (let test of tests) {
    let button = document.createElement('button');
    button.textContent = test.label;
    button.onclick = () => runAuto([test.id]);
    $('autotests').append(button);
  }
  $('autoall').onclick = () => runAuto(tests.map(test => test.id));
  $('autostop').onclick = () => stopAuto('止めました');
  $('orbitgo').onclick = startOrbit;
  $('orbitstop').onclick = () => stopOrbit('止めました');
  $('reset').onclick = () => {
    for (let [id, , , , start] of SLIDERS) {
      values[id] = start;
      let input = $('s-' + id) as HTMLInputElement;
      input.value = String(start);
      input.nextElementSibling.textContent = String(start);
    }
    choose([]);
  };
}

// ---- 読み込み ----
async function open(name: string, data: ArrayBuffer, source: 'psd' | 'p2d', keyforms: KeyformData = null) {
  $('status').textContent = '読み込み中…';
  lastSource = { name: name, data: data, kind: source };
  psdHash = source === 'psd' ? await sha256(data) : '';
  try {
    let blob: Blob;
    let notes: string[] = [];
    if (source === 'psd') {
      let converted = await convertPsd(new File([data], name), name.replace(/\.[^.]+$/, ''),
        viewSpec ? { ...(manifest || { layers: {}, warnings: [] }), views: viewSpec } : manifest);
      blob = converted.blob;
      notes = [...viewNotes, ...converted.warnings];
    } else blob = new Blob([data]);
    let next = await decodePuppet(await blob.arrayBuffer());
    study.closeCompare();
    renderer?.dispose();
    renderer = new PuppetRenderer(next);
    (window as any).__renderer = renderer; // 点検用(画面の動きを手で確かめるとき)
    puppet = next;
    exportBlob = blob;
    fileName = name;
    showLayers(next, notes);
    drawFlat(next);
    ($('export') as HTMLButtonElement).disabled = !exportBlob;
    $('title').textContent = `${name}(${next.header.width}×${next.header.height}、${next.header.layers.length} レイヤー)`;
    $('status').textContent = '';
    study.open(renderer, next, keyforms);
    shapes.opened(renderer, next, psdHash, manifestHash);
    editor.open(renderer, next);
    marks.open(renderer, next);
    ($('flatopen') as HTMLButtonElement).disabled = false;
    closeGrid();
    remember(name, data);
  } catch (e) {
    console.error(e);
    $('status').textContent = '開けませんでした: ' + (e && (e as Error).message || e);
  }
}

// PSD / .p2d と、添える JSON(manifest、キーフォーム、視点別素材、調整値)を、まとめて受け取る
async function openFiles(files: FileList | File[]) {
  let list = Array.from(files);
  let main = list.find(file => /\.(psd|p2d)$/i.test(file.name));
  let keyforms: any = null, bodyTurnSource: any = null, added = false, viewsAdded = false, tuning: any = null, shapeSource: any = null, layerTuning: any = null, markSource: any = null, depthSource: any = null;
  for (let json of list.filter(file => /\.json$/i.test(file.name))) {
    try {
      let source = JSON.parse(await json.text());
      if (isTuning(source)) { tuning = source; continue; }
      if (isShapeKeys(source)) { shapeSource = source; continue; }
      if (isDepthProfile(source)) { depthSource = source; continue; }
      if (isShapeTuning(source)) { shapes.loadTuning(source); continue; }
      if (isLayerTuning(source)) { layerTuning = source; continue; }
      if (isMarks(source)) { markSource = source; continue; }
      if (isViewMaterials(source)) {
        let read = parseViewMaterials(source);
        viewSpec = read.data;
        viewNotes = read.warnings;
        viewsAdded = true;
        continue;
      }
      if (source?.format === 'p2d-keyforms' || Array.isArray(source?.forms)) { keyforms = source; continue; }
      if (source?.format === 'p2d-body-turn') { bodyTurnSource = source; continue; }
      manifest = parseManifest(source);
      manifestHash = await sha256(await json.arrayBuffer());
      added = true;
      $('manifest').textContent = `manifest: ${json.name}(${Object.keys(manifest.layers).length} 件)`;
    } catch (e) {
      $('manifest').textContent = `${json.name} を読めませんでした: ` + (e as Error).message;
    }
  }
  if (bodyTurnSource) {
    let read = parseBodyTurn(bodyTurnSource);
    $('status').textContent = read.data ? `体の回転の対応点を読みました(${read.data.points.length} 点)` : read.warnings.join(' / ');
    if (read.data) { manifest = manifest || parseManifest({}); manifest.bodyTurn = read.data; added = true; }
  }
  if (shapeSource) shapes.select(shapeSource);
  if (main) await open(main.name, await main.arrayBuffer(), /\.p2d$/i.test(main.name) ? 'p2d' : 'psd', keyforms);
  // manifest だけ足したときは、同じファイルを読み直す(編集中の補正は、manifest に補正が無ければ残す)
  else if (added && lastSource) await open(lastSource.name, lastSource.data, lastSource.kind, keyforms || (manifest.keyforms ? null : study.keyforms));
  else if (viewsAdded) {
    // 斜めの絵は PSD の非表示レイヤーにあるので、PSD から読み直す
    if (lastSource?.kind === 'psd') await open(lastSource.name, lastSource.data, 'psd', keyforms || study.keyforms);
    else $('status').textContent = '視点別素材は、素材のレイヤーが入った PSD と一緒に選んでください';
  }
  else if (keyforms && renderer) study.load(keyforms);
  else if (keyforms) $('status').textContent = 'キーフォームは、先に PSD か .p2d を開いてから読み込んでください';
  if (tuning) study.loadTuning(tuning);
  if (layerTuning) editor.load(layerTuning);
  if (markSource) marks.load(markSource);
  if (shapeSource && !main && !added && !viewsAdded && renderer) shapes.apply(shapeSource, psdHash, manifestHash);
  if (depthSource) shapes.loadDepth(depthSource);
}

// ---- 役割の一覧と点検 ----
const ROLE_LABEL: { [role: string]: string } = {
  face: '顔', ear: '耳', blush: '頬', nose: '鼻', neck: '首', eyeWhite: '白目', iris: '虹彩', pupil: '瞳孔', eyeHighlight: '瞳ハイライト',
  lashUpper: '上まつ毛', lashLower: '下まつ毛', crease: '二重', brow: '眉', lipUpper: '上唇', lipLower: '下唇', teethUpper: '上の歯',
  teethLower: '下の歯', tongue: '舌', mouthInside: '口内', hairFront: '前髪', hairSide: '横髪', hairBack: '後ろ髪', hairHighlight: '髪ハイライト',
  hairShadow: '髪の影', hat: '帽子', mouthShape: '口の差分', eyeShape: '目の差分', body: '体',
};
const GROUP_LABEL: { [group: string]: string } = { head: '頭', neck: '首', body: '体' };

function check(layers: PuppetLayer[]): string[] {
  let notes: string[] = [];
  let has = (role: string, side = '') => layers.some(layer => layer.role === role && (!side || layer.side === side));
  if (!has('face')) notes.push('顔(輪郭)がありません。顔の動きが小さくなります');
  if (!has('eyeWhite')) notes.push('白目がありません。まばたきは上まつ毛を下ろすだけになります');
  if (!has('lipUpper') && !has('lipLower')) notes.push('唇がありません。口は動きません');
  for (let role of ['eyeWhite', 'iris', 'lashUpper', 'brow']) {
    if (has(role) && (!has(role, 'L') || !has(role, 'R'))) {
      notes.push(`${ROLE_LABEL[role]}は左右そろっていません(${has(role, 'L') ? '向かって左だけ' : has(role, 'R') ? '向かって右だけ' : '左右の指定なし'})`);
    }
  }
  let variants = layers.filter(layer => layer.hidden);
  if (variants.length) notes.push(`非表示の差分 ${variants.length} 枚(${variants.map(layer => layer.variant || layer.name).join('、')})は、選ばれたときだけ描きます`);
  let body = layers.filter(layer => layer.role === 'body' && !layer.hidden && defaultGroup(layer.role) === (layer.group || 'body')).map(layer => layer.name);
  if (body.length) notes.push(`役割を判定できなかったレイヤー: ${body.slice(0, 8).join('、')}${8 < body.length ? ` ほか${body.length - 8}件` : ''}`);
  return notes;
}

function showLayers(next: Puppet, converterNotes: string[]) {
  let layers = next.header.layers;
  let notes = [...new Set([...converterNotes, ...check(layers)])];
  $('notes').innerHTML = notes.length ? notes.map(note => `<li>${escape(note)}</li>`).join('') : '<li class="ok">点検で気づいた点はありません</li>';
  let rows = layers.map((layer, index) => `<tr class="${layer.role === 'body' ? 'unknown' : ''}" data-name="${escape(layer.name)}">
    <td>${layers.length - index}</td><td>${escape(layer.name)}${layer.hidden ? ' <i>(差分)</i>' : ''}</td><td>${ROLE_LABEL[layer.role] || layer.role}</td><td>${GROUP_LABEL[layer.group || defaultGroup(layer.role)]}</td><td>${layer.side === 'L' ? '左' : layer.side === 'R' ? '右' : ''}</td>
    <td>${layer.blend === 'normal' ? '' : layer.blend}${layer.opacity < 1 ? ' ' + Math.round(layer.opacity * 100) + '%' : ''}</td><td>${layer.w}×${layer.h}</td></tr>`);
  // 手前のものを上に並べる(PSD のレイヤーパネルと同じ向き)
  $('layers').innerHTML = `<tr><th>順</th><th>名前</th><th>役割</th><th>群</th><th>左右</th><th>合成</th><th>大きさ</th></tr>` + rows.reverse().join('');
}

function escape(text: string): string {
  return text.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[ch]);
}

// 元絵(エンジンを通さず、レイヤーをそのまま重ねたもの)。エンジンの絵と見比べて、順番や欠けを見つける
function drawFlat(next: Puppet) {
  let canvas = $('flat') as HTMLCanvasElement;
  let { width, height } = next.header;
  canvas.width = width; canvas.height = height;
  let context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  let pictures = { layers: next.header.layers, images: next.images, masks: next.header.masks || [], maskImages: next.masks || [] };
  next.header.layers.forEach((layer, index) => {
    if (layer.hidden) return; // 表情差分は、元絵には重ねない
    context.globalAlpha = layer.opacity;
    context.globalCompositeOperation = layer.blend === 'multiply' ? 'multiply' : layer.blend === 'add' ? 'lighter' : layer.blend === 'screen' ? 'screen' : 'source-over';
    context.drawImage(visiblePicture(pictures, index), layer.x, layer.y); // マスクとクリッピングを掛けた絵
  });
  context.globalAlpha = 1; context.globalCompositeOperation = 'source-over';
}

// 元絵を別のウィンドウで開く(エンジンの絵を大きく使うため、ページには置かない)
function openFlat() {
  if (!puppet) return;
  // 押した直後に開く(画像を作った後だと、ポップアップとして止められる)
  let view = window.open('', 'puppet-lab-flat', 'width=720,height=900');
  if (!view) { $('status').textContent = 'ウィンドウを開けませんでした(ブラウザのポップアップを許可してください)'; return; }
  ($('flat') as HTMLCanvasElement).toBlob(blob => {
    if (!blob || view.closed) return;
    let url = URL.createObjectURL(blob);
    view.document.title = '元絵(レイヤーをそのまま重ねたもの)';
    view.document.body.style.cssText = 'margin:0;background:repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 16px 16px;display:flex;align-items:center;justify-content:center;height:100vh';
    view.document.body.replaceChildren(Object.assign(view.document.createElement('img'), { src: url, style: 'max-width:100%;max-height:100vh' }));
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}

function closeGrid() { $('gridbox').classList.remove('on'); }

// ---- 描画 ----
let last = performance.now();
let frames = 0, fpsAt = last;

function frame(now: number) {
  requestAnimationFrame(frame);
  let delta = (now - last) / 1000;
  last = now;
  if (isMeasuring() || isScanning()) return;
  frames++;
  if (1000 <= now - fpsAt) { $('fps').textContent = `${Math.round(frames * 1000 / (now - fpsAt))} fps`; frames = 0; fpsAt = now; }
  if (!renderer) return;

  let stage = $('stage') as HTMLCanvasElement;
  let box = stage.getBoundingClientRect();
  let ratio = Math.min(2, window.devicePixelRatio || 1);
  let width = Math.max(1, Math.round(box.width * ratio)), height = Math.max(1, Math.round(box.height * ratio));
  if (stage.width !== width || stage.height !== height) { stage.width = width; stage.height = height; }

  if (auto) {
    let elapsed = (now - auto.startedAt) / 1000;
    while (auto.next < auto.steps.length && auto.steps[auto.next].at <= elapsed) {
      let step = auto.steps[auto.next++];
      if (step.text) $('autonow').textContent = step.text + `(あと約 ${Math.max(0, Math.ceil(auto.end - elapsed))} 秒)`;
      step.run();
    }
    if (auto && auto.end <= elapsed) stopAuto('終わりました');
  }
  let time = now / 1000;
  let motion: FaceMotion = {
    blinkLeft: values.blinkLeft, blinkRight: values.blinkRight,
    expressions: { aa: values.aa, ih: values.ih, ou: values.ou, ee: values.ee, oh: values.oh, ...Object.fromEntries(TRACKED_NAMES.map(name => [name, values[name]])) },
    eyeYaw: values.eyeYaw, eyePitch: values.eyePitch,
    headYaw: values.headYaw, headPitch: values.headPitch, headRoll: values.headRoll,
  };
  let still = study.editing; // 点を編集している間は、待機の揺れ・マウスの追従・首の傾き・呼吸を止める
  if (still) motion.headRoll = 0;
  if (!still && ($('idle') as HTMLInputElement).checked) {
    let wiggle = idle.next(time, true, !!selectedPose(Object.keys(manual), available)?.calm);
    motion.blinkLeft = Math.max(motion.blinkLeft, wiggle.blinkLeft);
    motion.blinkRight = Math.max(motion.blinkRight, wiggle.blinkRight);
    motion.idle = wiggle.idle;
    motion.headYaw += wiggle.headYaw; motion.headPitch += wiggle.headPitch; motion.headRoll += wiggle.headRoll;
  }
  if (!still && ($('follow') as HTMLInputElement).checked && pointer.inside) {
    motion.headYaw += pointer.x * 22; motion.headPitch += pointer.y * 14;
    motion.eyeYaw += pointer.x * 18; motion.eyePitch += pointer.y * 12;
  }
  if (!still && ($('wander') as HTMLInputElement).checked) {
    motion.eyeYaw = 25 * Math.sin(time * 1.7); motion.eyePitch = 18 * Math.sin(time * 1.1);
    motion.headYaw = 22 * Math.sin(time * 0.9 + 1); motion.headPitch = 10 * Math.sin(time * 0.7); motion.headRoll = 10 * Math.sin(time * 0.6);
  }
  if (orbit) {
    let u = (now - orbit.startedAt) / 1000 / orbit.seconds;
    if (1 <= u) stopOrbit('終わりました');
    else {
      let at = orbitPath(u, orbit.yaw, orbit.pitch);
      motion.headYaw = at.yaw; motion.headPitch = at.pitch; motion.headRoll = 0;
    }
  }
  if (gesture) {
    let t = (now - gesture.startedAt) / 1000;
    let item = HEAD_GESTURES.find(entry => entry.id === gesture.id);
    if (item.seconds <= t) gesture = null;
    else motion = withGesture(motion, item, t);
  }
  motion = poseBlend.apply(motion, still ? null : selectedPose(Object.keys(manual), available), delta, Number(($('strength') as HTMLInputElement).value) / 100);
  let view = { zoom: Number(($('zoom') as HTMLInputElement).value) / 100, time: still ? 0 : time, delta: delta, reference: ($('reference') as HTMLInputElement).checked };
  shapes.drive(motion, now);
  shapes.note(motion);
  let faces = study.driveMouth(motion, manual, time);
  renderer.draw(stage, motion, view, faces);
  study.drawCompare(motion, view, faces);
  study.draw(now);
}

function start() {
  buildControls();
  initTurnScan({ renderer: () => renderer, zoom: () => Number(($('zoom') as HTMLInputElement).value) / 100 });
  initMeasure({ renderer: () => renderer, tuning: () => study.tuningNow, patch: values => study.patchTuning(values), gestureChoices: () => HEAD_GESTURES.map(item => ({ id: item.id, label: item.label })) });
  study = new Study({
    // つまみの首 左右 ±30 / 上下 ±20 が、エンジンの最大角に当たる
    setAngle: (yaw, pitch) => {
      let pose = renderer.pose;
      for (let [id, value] of [['headYaw', yaw / pose.yawMax * 30], ['headPitch', pitch / pose.pitchMax * 20]] as [string, number][]) {
        let input = $('s-' + id) as HTMLInputElement;
        input.value = String(value);
        input.oninput(null);
      }
    },
    message: text => $('status').textContent = text,
    download: download,
    fileName: () => fileName.replace(/\.[^.]+$/, '') || 'puppet',
  });
  shapes = new ShapeStudy({
    setAngle: (yaw, pitch) => {
      let pose = renderer?.pose;
      if (!pose) return;
      for (let [id, value] of [['headYaw', yaw / pose.yawMax * 30], ['headPitch', pitch / pose.pitchMax * 20]] as [string, number][]) {
        let input = $('s-' + id) as HTMLInputElement;
        input.value = String(value);
        input.oninput(null);
      }
    },
    message: text => $('status').textContent = text,
    download: download,
    refresh: () => { study.extra = shapes.switches; study.refresh(); },
    depth: source => study.setDepth(source),
  });
  editor = new LayerEditor({
    message: text => $('status').textContent = text,
    download: download,
    fileName: () => fileName.replace(/\.[^.]+$/, '') || 'puppet',
    roleLabel: role => ROLE_LABEL[role] || role,
    solo: name => { ($('solo') as HTMLSelectElement).value = name; $('solo').onchange(null); },
    soloNow: () => ($('solo') as HTMLSelectElement).value,
    front: frontView,
  });
  marks = new MarkEditor({
    message: text => $('status').textContent = text,
    download: download,
    fileName: () => fileName.replace(/\.[^.]+$/, '') || 'puppet',
    patchTuning: values => study.patchTuning(values),
    tuningNow: () => study.tuningNow,
    tuningFirst: () => study.tuningFirst,
    front: frontView,
  });
  study.overlay = context => { shapes.draw(context); editor.draw(context); marks.draw(context); };
  study.extra = shapes.switches;
  let stage = $('stage');
  stage.onpointermove = event => {
    let box = stage.getBoundingClientRect();
    pointer = { x: ((event.clientX - box.left) / box.width - 0.5) * 2, y: ((event.clientY - box.top) / box.height - 0.5) * 2, inside: true };
  };
  stage.onpointerleave = () => pointer.inside = false;

  ($('pick') as HTMLInputElement).onchange = event => {
    let files = (event.target as HTMLInputElement).files;
    if (files.length) openFiles(files);
    (event.target as HTMLInputElement).value = '';
  };
  window.addEventListener('dragover', event => event.preventDefault());
  window.addEventListener('drop', event => {
    event.preventDefault();
    let files = event.dataTransfer?.files;
    if (files?.length) openFiles(files);
  });
  $('background').onchange = () => {
    let picked = ($('background') as HTMLSelectElement).value;
    $('stagebox').style.background = picked === 'checker' ? 'repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 16px 16px' : picked;
  };
  // 研究欄で決めた補正と立体の強さ、頭の向きの設定(おすすめ設定など)、レイヤーの調整も、一緒に入れる
  $('export').onclick = async () => {
    let patch = study.headerPatch, config = { ...(patch.config || puppet.header.config || {}), lab: shapes.labSettings() };
    download(replaceHeader(await exportBlob.arrayBuffer(), { ...patch, config: config, shapes: puppet.header.shapes, depth: config.lab.hybrid ? puppet.header.depth : undefined, layers: puppet.header.layers }), fileName.replace(/\.[^.]+$/, '') + '.p2d');
    $('status').textContent = '.p2d を書き出しました。頭の向きの設定とレイヤーの調整も入っています';
  };
  $('flatopen').onclick = openFlat;
  // 右の欄のタブ
  let tabs = [...document.querySelectorAll<HTMLButtonElement>('#tabs button')];
  let showTab = (name: string) => {
    for (let button of tabs) button.classList.toggle('on', button.dataset.tab === name);
    document.querySelectorAll<HTMLElement>('.pane').forEach(pane => pane.classList.toggle('on', pane.dataset.pane === name));
    updateOverlayPointer();
    try { localStorage.setItem('puppet-lab-tab', name); } catch (e) { }
  };
  for (let button of tabs) button.onclick = () => showTab(button.dataset.tab);
  try { let kept = localStorage.getItem('puppet-lab-tab'); if (kept && tabs.some(button => button.dataset.tab === kept)) showTab(kept); } catch (e) { }
  // 角度の格子
  let buildGrid = () => {
    if (!renderer) { $('status').textContent = '先に PSD か .p2d を開いてください'; return; }
    $('gridinfo').textContent = '作っています…';
    $('gridbox').classList.add('on');
    setTimeout(() => {
      let result = makeGrid(puppet, renderer, study.keyforms, study.driveMouth({ expressions: {} } as FaceMotion, manual, 0),
        Number(($('zoom') as HTMLInputElement).value) / 100, ($('background') as HTMLSelectElement).value);
      let target = $('gridcanvas') as HTMLCanvasElement;
      target.width = result.canvas.width; target.height = result.canvas.height;
      target.getContext('2d').drawImage(result.canvas, 0, 0);
      $('gridinfo').textContent = result.total ? `折れて裏返った所が ${result.total} か所: ${result.bad.join('、')}。設定を少し弱めると直ることがあります` : '9 つの角度とも、網目の折れはありません';
    }, 30);
  };
  $('gridmake').onclick = $('gridagain').onclick = buildGrid;
  $('gridclose').onclick = closeGrid;
  $('exposerun').onclick = async () => {
    if (!renderer) { $('exposeout').textContent = '先に PSD か .p2d を開いてください'; return; }
    let button = $('exposerun') as HTMLButtonElement, { only, hide, ...settings } = renderer.study as any;
    button.disabled = true;
    try {
      let list = await findExposures(puppet, settings, text => $('exposeout').textContent = text), shown = list.slice(0, 40);
      let sheet = exposureSheet(shown), target = $('exposecanvas') as HTMLCanvasElement;
      target.width = list.length ? sheet.width : 0; target.height = list.length ? sheet.height : 0;
      if (list.length) target.getContext('2d').drawImage(sheet, 0, 0);
      let count = (kind: string) => list.filter(item => item.kind === kind).length;
      $('exposeout').textContent = list.length ? `穴 ${count('hole')}・色の違う帯や面 ${count('odd')}・点や細い線 ${count('speck')}・広く見える所 ${count('wide')}。目立つ順に ${shown.length} か所を並べました` : '気になる所は見つかりませんでした';
      ($('exposesave') as HTMLButtonElement).disabled = !list.length;
    } catch (e) {
      console.error(e);
      $('exposeout').textContent = '点検できませんでした: ' + (e as Error).message;
    } finally { button.disabled = false; }
  };
  $('exposesave').onclick = () => ($('exposecanvas') as HTMLCanvasElement).toBlob(blob => blob && download(blob, (fileName.replace(/\.[^.]+$/, '') || 'puppet') + '-check.png'));
  $('gridsave').onclick = () => ($('gridcanvas') as HTMLCanvasElement).toBlob(blob => blob && download(blob, (fileName.replace(/\.[^.]+$/, '') || 'puppet') + '-grid.png'));
  $('shot').onclick = () => ($('stage') as HTMLCanvasElement).toBlob(blob => blob && download(blob, 'puppet-lab.png'));
  $('last').onclick = async () => {
    let item = await recall();
    if (item) await open(item.name, item.data, /\.p2d$/i.test(item.name) ? 'p2d' : 'psd');
    else $('status').textContent = '前回のファイルがありません';
  };
  recall().then(item => { if (item) $('last').textContent = `前回のファイル(${item.name})を開く`; });
  requestAnimationFrame(frame);
}

function download(blob: Blob, name: string) {
  let link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

start();
