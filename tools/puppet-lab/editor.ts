// 試験ページの「レイヤー」タブと「角度の格子」。
// レイヤーごとの動き方(頭への付いていき方・奥行き・揺れ方・揺れの強さ)を、開いている絵のレイヤーの設定へ直接書く。
// 書いた値は .p2d を書き出すとそのまま入り、ユドナリウム本体の描画も同じになる(puppet-format.ts の PuppetLayer)。
import { FaceMotion } from '../../src/app/class/model/face-motion';
import { inspectMesh } from '../../src/app/class/model/puppet-mesh-check';
import { Puppet, PuppetLayer, PuppetSway } from '../../src/app/class/model/puppet-format';
import { KeyformData } from '../../src/app/class/model/puppet-keyform';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { updateOverlayPointer } from './pointer';
import { checkPaint, WeightPainter } from './paint';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $(id) as HTMLInputElement;

// 毛束として揺れる役割(puppet-renderer.ts の SWAY と同じ)
const SWAYING = new Set(['hairBack', 'hairSide', 'hairFront', 'hairHighlight', 'hairShadow']);

// 書き換える項目
type Movement = Pick<PuppetLayer, 'follow' | 'depth' | 'sway' | 'swing' | 'bone' | 'paint'>;
const KEYS: (keyof Movement)[] = ['follow', 'depth', 'sway', 'swing', 'bone', 'paint'];
const BONE_COLOR = '#ff4fd8';

export function isLayerTuning(source: any): boolean { return source?.format === 'p2d-layer-tuning'; }

export interface EditorHost {
  message(text: string): void;
  download(blob: Blob, name: string): void;
  fileName(): string;
  roleLabel(role: string): string;
  solo(name: string): void; // '' で解除
  soloNow(): string;
  front(): void; // 絵を正面で止める
}

export class LayerEditor {
  private renderer: PuppetRenderer = null;
  private puppet: Puppet = null;
  private original = new Map<string, Movement>(); // 開いたときの値
  private picked: PuppetLayer = null;
  private joint = -1; // つかんでいる骨の節
  private painter: WeightPainter;

  constructor(private host: EditorHost) {
    this.painter = new WeightPainter({ picked: () => this.picked, renderer: () => this.renderer, changed: () => this.show(), front: () => this.host.front() });
    $('layersel').onchange = () => this.pick(($('layersel') as HTMLSelectElement).value);
    $('layers').onclick = event => {
      let row = (event.target as HTMLElement).closest('tr[data-name]') as HTMLElement;
      if (row) this.pick(row.dataset.name);
    };
    input('lfollow').oninput = () => this.write(layer => layer.follow = Number(input('lfollow').value));
    input('ldepthon').onchange = input('lz').oninput = input('lbulge').oninput = () => this.write(layer => {
      if (input('ldepthon').checked) layer.depth = { z: Number(input('lz').value), bulge: Number(input('lbulge').value) };
      else delete layer.depth;
    });
    $('lsway').onchange = () => this.write(layer => layer.sway = ($('lsway') as HTMLSelectElement).value as PuppetSway);
    input('lswing').oninput = () => this.write(layer => layer.swing = Number(input('lswing').value));
    $('lsolo').onclick = () => {
      if (!this.picked) return;
      this.host.solo(this.host.soloNow() === this.picked.name ? '' : this.picked.name);
      this.show();
    };
    $('lreset').onclick = () => { if (this.picked) { this.restore(this.picked); this.show(); } };
    $('lbone').onchange = () => this.write(layer => {
      if (($('lbone') as HTMLSelectElement).value) layer.bone = { stiff: Number(input('lstiff').value) };
      else delete layer.bone;
    });
    input('lstiff').oninput = () => this.write(layer => { if (layer.bone) layer.bone = { ...layer.bone, stiff: Number(input('lstiff').value) }; });
    input('lcontact').oninput = () => this.write(layer => {
      if (!layer.bone) return;
      layer.bone = { ...layer.bone, contact: Number(input('lcontact').value) };
      if (!layer.bone.contact) delete layer.bone.contact;
    });
    $('ljoints').onchange = () => this.write(layer => {
      if (!layer.bone) return;
      let joints = Number(($('ljoints') as HTMLSelectElement).value);
      layer.bone = { ...layer.bone, joints: joints };
      if (!joints) delete layer.bone.joints;
    });
    $('lboneauto').onclick = () => this.write(layer => { if (layer.bone) { layer.bone = { ...layer.bone }; delete layer.bone.points; } });
    input('lframe').addEventListener('change', () => this.show());
    // 骨の節をつかむ(補正の制御点の編集より先に受け取る)
    let overlay = $('overlay') as HTMLCanvasElement;
    overlay.addEventListener('pointerdown', event => this.grab(event), { capture: true });
    overlay.addEventListener('pointermove', event => { if (0 <= this.joint) { event.stopImmediatePropagation(); this.dragJoint(event); } }, { capture: true });
    let up = (event: PointerEvent) => { if (0 <= this.joint) { event.stopImmediatePropagation(); this.joint = -1; this.show(); } };
    overlay.addEventListener('pointerup', up, { capture: true });
    overlay.addEventListener('pointercancel', up, { capture: true });
    $('lresetall').onclick = () => {
      for (let layer of this.puppet?.header.layers || []) this.restore(layer);
      this.show();
      this.host.message('レイヤーの調整を、すべて開いたときに戻しました');
    };
    $('lsave').onclick = () => this.save();
    $('lload').onclick = () => $('lloadfile').click();
    input('lloadfile').onchange = async () => {
      let file = input('lloadfile').files[0];
      if (!file) return;
      try { this.load(JSON.parse(await file.text())); } catch (e) { this.host.message(`${file.name} を読めませんでした: ${(e as Error).message}`); }
      input('lloadfile').value = '';
    };
  }

  // 新しいファイルを開いた
  open(renderer: PuppetRenderer, puppet: Puppet) {
    this.renderer = renderer;
    this.puppet = puppet;
    this.original = new Map(puppet.header.layers.map(layer => [layer.name, copy(layer)]));
    let select = $('layersel') as HTMLSelectElement, kept = this.picked?.name;
    select.replaceChildren(new Option('(選んでいません)', ''));
    // 手前のものを上に(PSD のレイヤーパネルと同じ向き)
    for (let layer of [...puppet.header.layers].reverse()) {
      if (layer.hidden) continue;
      select.append(new Option(`${layer.name}(${this.host.roleLabel(layer.role)}${layer.side ? '・' + (layer.side === 'L' ? '左' : '右') : ''})`, layer.name));
    }
    this.picked = null;
    this.pick(puppet.header.layers.some(layer => layer.name === kept) ? kept : '');
  }

  private pick(name: string) {
    this.picked = this.puppet?.header.layers.find(layer => layer.name === name) || null;
    ($('layersel') as HTMLSelectElement).value = this.picked ? name : '';
    document.querySelectorAll('#layers tr[data-name]').forEach(row => row.classList.toggle('picked', (row as HTMLElement).dataset.name === name));
    this.show();
  }

  // 選んだレイヤーの値を、つまみに出す
  private show() {
    let layer = this.picked;
    $('layerbox').style.display = layer ? '' : 'none';
    document.body.classList.toggle('boneedit', !!layer?.bone && input('lframe').checked);
    updateOverlayPointer();
    if (!layer) { this.painter.update(); return; }
    let depth = layer.depth || (this.renderer as any)?.depthTable?.[layer.role] || { z: 0, bulge: 1 };
    let changed = KEYS.some(key => JSON.stringify(layer[key]) !== JSON.stringify(this.original.get(layer.name)?.[key]));
    $('layerabout').textContent = `${this.host.roleLabel(layer.role)}${layer.side ? '(' + (layer.side === 'L' ? '向かって左' : '向かって右') + ')' : ''}・${layer.w}×${layer.h}${changed ? '・変更あり' : ''}`;
    set('lfollow', layer.follow ?? 1);
    input('ldepthon').checked = !!layer.depth;
    set('lz', depth.z);
    set('lbulge', depth.bulge);
    input('lz').disabled = input('lbulge').disabled = !layer.depth;
    let swaying = SWAYING.has(layer.role);
    $('lswaybox').style.display = swaying ? '' : 'none';
    ($('lsway') as HTMLSelectElement).value = layer.sway || 'strand';
    set('lswing', layer.swing ?? 1);
    let bone = swaying && (layer.sway || 'strand') === 'strand';
    ($('lbone') as HTMLSelectElement).value = layer.bone ? 'chain' : '';
    ($('lbone') as HTMLSelectElement).disabled = !bone;
    $('lbonebox').style.display = layer.bone && bone ? '' : 'none';
    set('lstiff', layer.bone?.stiff ?? 0.5);
    set('lcontact', layer.bone?.contact ?? 0);
    let joints = $('ljoints') as HTMLSelectElement, count = String(layer.bone?.joints || '');
    if (![...joints.options].some(option => option.value === count)) joints.append(new Option(count, count));
    joints.value = count;
    let head = this.renderer?.landmarks.head;
    $('lbonehint').textContent = !bone ? '骨は「毛束として揺れる」ときだけ使います'
      : layer.bone ? (layer.bone.points ? '節の位置: 動かした' + (layer.bone.points.length === (layer.bone.joints || 4) + 1 ? '' : `(節の数は ${layer.bone.points.length - 1} のままです。変えるときは「節を自動の位置に戻す」を押してください)`) : '節の位置: 自動(髪の真ん中)')
      : head && head.h * 1.6 < layer.h ? '長い髪です。「節のある骨」にすると、毛先が遅れてしなるように動きます' : '';
    this.painter.update();
    $('lsolo').textContent = this.host.soloNow() === layer.name ? '全部のレイヤーを表示に戻す' : 'このレイヤーだけ表示';
  }

  private write(change: (layer: PuppetLayer) => void) {
    if (!this.picked) return;
    change(this.picked);
    if (SWAYING.has(this.picked.role)) this.renderer?.refreshStrand(this.picked);
    this.show();
  }

  // 骨の節をつかんで動かせるとき(枠の表示が入っていて、選んだ毛束に骨がある)
  get editingBone(): boolean {
    return !!this.picked?.bone && !!this.renderer && input('lframe').checked && !!this.renderer.boneOf(this.picked)
      && !!document.querySelector('.pane.on[data-pane="layer"]');
  }

  private pixel(event: PointerEvent): [number, number] {
    let overlay = $('overlay') as HTMLCanvasElement, box = overlay.getBoundingClientRect();
    return [(event.clientX - box.left) * overlay.width / box.width, (event.clientY - box.top) * overlay.height / box.height];
  }

  private grab(event: PointerEvent) {
    if (!this.editingBone) return;
    let bone = this.renderer.boneOf(this.picked), pose = this.renderer.pose, [px, py] = this.pixel(event);
    let reach = 12 * (window.devicePixelRatio || 1), best = -1;
    bone.points.forEach(([x, y], i) => {
      let distance = Math.hypot(pose.x + x * pose.scale - px, pose.y + y * pose.scale - py);
      if (distance < reach) { reach = distance; best = i; }
    });
    if (best < 0) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    this.joint = best;
  }

  // 節は上から下への順を保つ(上下の節を越えない)
  private dragJoint(event: PointerEvent) {
    let layer = this.picked, bone = layer && this.renderer.boneOf(layer);
    if (!bone) return;
    let pose = this.renderer.pose, [px, py] = this.pixel(event), i = this.joint;
    let points = bone.points.map(([x, y]) => [x, y] as [number, number]);
    let x = (px - pose.x) / pose.scale, y = (py - pose.y) / pose.scale;
    let above = i ? points[i - 1][1] + 4 : -Infinity, below = i < points.length - 1 ? points[i + 1][1] - 4 : Infinity;
    points[i] = [Math.round(x), Math.round(Math.min(below, Math.max(above, y)))];
    layer.bone = { ...layer.bone, points: points };
    this.renderer.refreshStrand(layer);
  }

  private restore(layer: PuppetLayer) {
    let before = this.original.get(layer.name);
    if (!before) return;
    for (let key of KEYS) {
      if (before[key] === undefined) delete layer[key];
      else (layer as any)[key] = JSON.parse(JSON.stringify(before[key]));
    }
    if (SWAYING.has(layer.role)) this.renderer?.refreshStrand(layer);
  }

  // 開いたときから変えたレイヤーだけを保存する
  private changes(): { [name: string]: Movement } {
    let out: { [name: string]: Movement } = {};
    for (let layer of this.puppet?.header.layers || []) {
      let before = this.original.get(layer.name);
      if (KEYS.some(key => JSON.stringify(layer[key]) !== JSON.stringify(before?.[key]))) out[layer.name] = copy(layer);
    }
    return out;
  }

  private save() {
    let layers = this.changes();
    if (!Object.keys(layers).length) { this.host.message('開いたときから変えたレイヤーがありません'); return; }
    this.host.download(new Blob([JSON.stringify({ format: 'p2d-layer-tuning', version: 1, layers: layers }, null, 2)], { type: 'application/json' }), this.host.fileName() + '-layers.json');
  }

  // 保存したレイヤーの調整を、名前で当てる
  load(source: any) {
    if (!isLayerTuning(source) || source.version !== 1 || typeof source.layers !== 'object') { this.host.message('レイヤーの調整の JSON ではありません(format: p2d-layer-tuning、version 1)'); return; }
    if (!this.puppet) { this.host.message('レイヤーの調整は、先に PSD か .p2d を開いてから読み込んでください'); return; }
    let used = 0, missing: string[] = [];
    for (let [name, item] of Object.entries<any>(source.layers)) {
      let layer = this.puppet.header.layers.find(entry => entry.name === name);
      if (!layer) { missing.push(name); continue; }
      if (typeof item.follow === 'number' && Number.isFinite(item.follow)) layer.follow = clamp(item.follow, 0, 1);
      if (item.depth && Number.isFinite(item.depth.z) && Number.isFinite(item.depth.bulge)) layer.depth = { z: clamp(item.depth.z, -1, 1), bulge: clamp(item.depth.bulge, 0, 1.5) };
      if (['strand', 'common', 'none'].includes(item.sway)) layer.sway = item.sway;
      if (typeof item.swing === 'number' && Number.isFinite(item.swing)) layer.swing = clamp(item.swing, 0, 2);
      if (item.bone && typeof item.bone === 'object') {
        let bone: PuppetLayer['bone'] = { stiff: clamp(Number.isFinite(item.bone.stiff) ? item.bone.stiff : 0.5, 0, 1) };
        if (Number.isFinite(item.bone.contact) && 0 < item.bone.contact) bone.contact = clamp(item.bone.contact, 0, 1);
        if (Number.isFinite(item.bone.joints) && item.bone.joints) bone.joints = clamp(Math.round(item.bone.joints), 3, 12);
        if (Array.isArray(item.bone.points)) bone.points = item.bone.points.filter((p: any) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
        layer.bone = bone;
      } else if (item.bone === null) delete layer.bone;
      if (item.paint === null) delete layer.paint;
      else if (item.paint) { let paint = checkPaint(item.paint); if (paint && paint.cols && layer.w) layer.paint = paint; }
      if (SWAYING.has(layer.role)) this.renderer?.refreshStrand(layer);
      used++;
    }
    this.show();
    this.host.message(`レイヤーの調整を ${used} 枚に当てました${missing.length ? `(この絵に無いレイヤー: ${missing.join('、')})` : ''}`);
  }

  // 選んだレイヤーの、いまの網目の外周を水色の線で示す
  draw(context: CanvasRenderingContext2D) {
    this.painter.draw(context);
    if (!this.picked || !this.renderer || !input('lframe').checked) return;
    let found = this.renderer.meshes.find(item => item.layer === this.picked);
    if (!found?.mesh) return;
    let { mesh } = found, pose = this.renderer.pose, ratio = window.devicePixelRatio || 1;
    let columns = mesh.columns, rows = mesh.rows, at = (column: number, row: number): [number, number] => {
      let i = (row * (columns + 1) + column) * 2;
      return [pose.x + mesh.moved[i] * pose.scale, pose.y + mesh.moved[i + 1] * pose.scale];
    };
    let ring: [number, number][] = [];
    for (let c = 0; c <= columns; c++) ring.push(at(c, 0));
    for (let r = 1; r <= rows; r++) ring.push(at(columns, r));
    for (let c = columns - 1; 0 <= c; c--) ring.push(at(c, rows));
    for (let r = rows - 1; 0 < r; r--) ring.push(at(0, r));
    context.strokeStyle = '#00c8ff'; context.lineWidth = 2 * ratio; context.setLineDash([6 * ratio, 4 * ratio]);
    context.beginPath();
    ring.forEach((point, i) => i ? context.lineTo(...point) : context.moveTo(...point));
    context.closePath(); context.stroke();
    context.setLineDash([]);
    // 骨(節のある骨のとき): 自動の位置は点線、いまの節は ●
    let bone = this.picked.bone && this.renderer.boneOf(this.picked);
    if (!bone) return;
    let to = ([x, y]: number[]): [number, number] => [pose.x + x * pose.scale, pose.y + y * pose.scale];
    if (this.picked.bone.contact) {
      // 肩に乗る高さ(効きが 1 の所を濃く)
      let [c, d] = this.renderer.shoulderBand, x0 = pose.x + this.picked.x * pose.scale, w = this.picked.w * pose.scale;
      let y = (v: number) => pose.y + v * pose.scale, a = this.picked.y, alpha = 0.22 * this.picked.bone.contact;
      let fill = context.createLinearGradient(0, y(a), 0, y(d));
      let stop = (v: number) => Math.min(1, Math.max(0, (v - a) / Math.max(1, d - a)));
      fill.addColorStop(0, `rgba(255,220,60,${alpha})`); fill.addColorStop(stop(c), `rgba(255,220,60,${alpha})`); fill.addColorStop(1, 'rgba(255,220,60,0)');
      context.fillStyle = fill; context.fillRect(x0, y(a), w, y(d) - y(a));
    }
    let path = (points: number[][], dashed: boolean) => {
      context.strokeStyle = BONE_COLOR; context.lineWidth = (dashed ? 1.5 : 3) * ratio;
      context.setLineDash(dashed ? [5 * ratio, 4 * ratio] : []);
      context.beginPath(); points.forEach((point, i) => i ? context.lineTo(...to(point)) : context.moveTo(...to(point))); context.stroke();
      context.setLineDash([]);
    };
    if (this.picked.bone.points) path(bone.auto, true);
    path(bone.points, false);
    bone.points.forEach((point, i) => {
      context.fillStyle = i ? BONE_COLOR : '#ffffff'; context.strokeStyle = '#000'; context.lineWidth = 1.5 * ratio;
      context.beginPath(); context.arc(...to(point), (i === this.joint ? 8 : 6) * ratio, 0, Math.PI * 2); context.fill(); context.stroke();
    });
  }
}

// ---- 角度の格子 ----

// 9 つの角度(左右 ±20°・上下 ±10°。形状キーと同じ、上が正)で描いて並べ、網目の裏返りを数える
export function makeGrid(puppet: Puppet, main: PuppetRenderer, keyforms: KeyformData, manual: { [name: string]: number }, zoom: number, background: string):
  { canvas: HTMLCanvasElement, total: number, bad: string[] } {
  let renderer = new PuppetRenderer(puppet);
  renderer.setRelief(main.pose.relief);
  if (keyforms) renderer.setKeyforms(keyforms);
  Object.assign(renderer.study, main.study, { limit: false });
  let cell = { w: 360, h: 400, label: 24 };
  let out = document.createElement('canvas');
  out.width = cell.w * 3; out.height = (cell.h + cell.label) * 3;
  let context = out.getContext('2d');
  context.fillStyle = '#1e2227'; context.fillRect(0, 0, out.width, out.height);
  let scratch = document.createElement('canvas');
  scratch.width = cell.w; scratch.height = cell.h;
  let total = 0, bad: string[] = [];
  // 1 回描いて、最大角を知る
  renderer.draw(scratch, still(0, 0), { zoom: zoom, time: 0, delta: 0.05 }, manual);
  let { yawMax, pitchMax } = renderer.pose;
  [10, 0, -10].forEach((pitch, row) => [-20, 0, 20].forEach((yaw, column) => {
    let motion = still(yaw / yawMax * 30, -pitch / pitchMax * 20);
    // 表情や揺れが落ち着くまで、何回か描く
    for (let i = 0; i < 30; i++) renderer.draw(scratch, motion, { zoom: zoom, time: 0, delta: 0.05 }, manual);
    let folds = 0, where: string[] = [];
    for (let { layer, mesh, visible } of renderer.meshes) {
      if (!mesh || layer.role === 'mouthShape') continue;
      let count = inspectMesh(mesh, visible).folded.length;
      if (count) { folds += count; where.push(layer.name); }
    }
    total += folds;
    let name = `${pitch ? (0 < pitch ? '上' : '下') : ''}${yaw ? (0 < yaw ? '右' : '左') : ''}` || '正面';
    if (folds) bad.push(`${name} ${folds} か所(${where.join('・')})`);
    let x = column * cell.w, y = row * (cell.h + cell.label);
    context.fillStyle = background === 'checker' || !background ? '#ffffff' : background;
    context.fillRect(x + 1, y + cell.label, cell.w - 2, cell.h - 1);
    context.drawImage(scratch, x + 1, y + cell.label, cell.w - 2, cell.h - 1);
    context.fillStyle = folds ? '#ff7070' : '#e6e6e6';
    context.font = '15px system-ui, sans-serif';
    context.fillText(`${name}  左右 ${yaw}°・上下 ${pitch}°  ${folds ? `折れ ${folds} か所` : '折れなし'}`, x + 8, y + 17);
    if (folds) { context.strokeStyle = '#ff4040'; context.lineWidth = 3; context.strokeRect(x + 2, y + cell.label + 1, cell.w - 4, cell.h - 3); }
  }));
  renderer.release();
  return { canvas: out, total: total, bad: bad };
}

function still(headYaw: number, headPitch: number): FaceMotion {
  return { blinkLeft: 0, blinkRight: 0, expressions: {}, eyeYaw: 0, eyePitch: 0, headYaw: headYaw, headPitch: headPitch, headRoll: 0 };
}

function copy(layer: PuppetLayer): Movement {
  let out: any = {};
  for (let key of KEYS) if (layer[key] !== undefined) out[key] = JSON.parse(JSON.stringify(layer[key]));
  return out;
}

function set(id: string, value: number) {
  input(id).value = String(value);
  let output = $(id + 'value');
  if (output) output.textContent = String(Math.round(value * 100) / 100);
}

function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }
