// 高可動2Dエンジン(E10)の比較試験。同じ絵・同じ向きで、頭の向きの動かし方 A(汎用の立体)・B(形状キー)・C(固有の奥行き＋残差)を数で比べる。
// 揺れ・呼吸・表情は止めて測る。試験ページの「A・B・C を測る」から使い、結果は JSON で保存できる。
import { FaceMotion } from '../../src/app/class/model/face-motion';
import { Puppet } from '../../src/app/class/model/puppet-format';
import { inspectMesh } from '../../src/app/class/model/puppet-mesh-check';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';

export type Mode = 'A' | 'B' | 'C';
export const MODES: Mode[] = ['A', 'B', 'C'];
export type Omit = (yaw: number, pitch: number) => boolean;
export const STILL = { hairSway: 0, hairCommon: 0, hairLocal: 0, headBreath: 0, bodyBreath: 0, breathDepth: 0, breathSwell: 0, chestSway: 0, shoulderFollow: 0, hopBeat: 0, hopReact: 0, hopSway: 0, bodyTurn: 0, bodyMood: 0 };

export function modeStudy(mode: Mode): Partial<PuppetRenderer['study']> {
  return mode === 'A' ? { shapes: false, hybrid: false, keyforms: false } : { shapes: true, hybrid: mode === 'C' };
}

export function motionOf(renderer: PuppetRenderer, yaw: number, pitch: number, more: Partial<FaceMotion> = {}): FaceMotion {
  // pitch は形状キーの向き(上が正)
  let pose = renderer.pose;
  return { blinkLeft: 0, blinkRight: 0, expressions: {}, eyeYaw: 0, eyePitch: 0, headRoll: 0, ...more,
    headYaw: yaw / pose.yawMax * 30, headPitch: -pitch / pose.pitchMax * 20 } as FaceMotion;
}

export function makeRenderer(puppet: Puppet, mode: Mode, study: Partial<PuppetRenderer['study']> = {}): PuppetRenderer {
  let renderer = new PuppetRenderer(puppet);
  if (mode === 'C' && renderer.shapeKeys && !renderer.depthProfile) renderer.setDepthProfile(renderer.estimateDepth().profile);
  Object.assign(renderer.study, study, STILL, modeStudy(mode), { limit: false });
  return renderer;
}

// 画素を何度も読む試験用の、読み出しの速い描画先
function readable(size: number): HTMLCanvasElement {
  let canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d', { willReadFrequently: true });
  return canvas;
}

const round = (value: number, digits = 3) => Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null;
const wait = () => new Promise(resolve => setTimeout(resolve));

// 制御点の誤差(PSD の画素)。omit を渡すと、その角度のキーを B・C とも使わずに作り、その角度だけで測る
export function pointErrors(puppet: Puppet, omit: Omit = null): any {
  let renderer = new PuppetRenderer(puppet), keys = renderer.shapeKeys;
  if (!keys) return null;
  let data = keys.data, Keys = keys.constructor as any, scale = keys.scale;
  renderer.setDepthProfile(renderer.estimateDepth(omit || undefined).profile, omit || undefined);
  Object.assign(renderer.study, STILL, modeStudy('C'), { limit: false });
  let hybrid = renderer.shapeKeys, plain = omit ? new Keys(data, scale, { omit: omit }) : keys;
  let groups: { [group: string]: string } = {};
  for (let point of data.points) groups[point.id] = point.fixed ? 'fixed' : point.group === 'face' ? (point.anchor ? 'feature' : 'surface') : point.group === 'neck' ? 'neck' : 'ear';
  let list: any = {}, add = (mode: string, group: string, value: number) => (((list[mode] ??= {})[group] ??= []) as number[]).push(value);
  for (let key of data.keys) {
    if (!key.yaw && !key.pitch || omit && !omit(key.yaw, key.pitch)) continue;
    for (let [mode, set] of [['B', plain], ['C', hybrid]] as [string, any][]) {
      set.pose(key.yaw, key.pitch);
      set.targetsNow().forEach((at: number[], i: number) => {
        let error = Math.hypot(at[0] - key.targets[i][0] * scale, at[1] - key.targets[i][1] * scale) / scale;
        add(mode, groups[data.points[i].id], error);
        if (!data.points[i].fixed) add(mode, 'all', error);
      });
    }
    // A は、顔の点を汎用の立体で動かした位置
    data.points.forEach((point, i) => {
      if (point.group !== 'face') return;
      let at = renderer.standard('face', point.source[0] * scale, point.source[1] * scale, key.yaw, -key.pitch);
      let error = Math.hypot(at[0] - key.targets[i][0] * scale, at[1] - key.targets[i][1] * scale) / scale;
      add('A', groups[point.id], error); add('A', 'all', error);
    });
  }
  let out: any = {};
  for (let mode of Object.keys(list)) for (let group of Object.keys(list[mode])) {
    let values = list[mode][group] as number[];
    (out[mode] ??= {})[group] = { rms: round(Math.sqrt(values.reduce((a, b) => a + b * b, 0) / values.length)), max: round(Math.max(...values)), count: values.length };
  }
  return out;
}

// 左右・上下を step 度ずつ動かして、網目の裏返り・潰れと、角度を1段進めたときの点の動きの大きさ・その変わり方(なめらかさ)を測る
export async function sweep(puppet: Puppet, mode: Mode, study: Partial<PuppetRenderer['study']> = {}, step = 1, yawRange = 20, pitchRange = 10): Promise<any> {
  let renderer = makeRenderer(puppet, mode, study), canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64; // 網目の計算だけを見るので、絵は小さくてよい
  let view = { zoom: 0, time: 0, delta: 0.033 };
  let info: { used: string, reason: string } = null, poses = 0, folded: any = {}, squeezed: any = {}, smallest = Infinity, where = '';
  let visible = new Map<any, Uint8Array>(), rows: Map<string, Float32Array>[] = [], jump = 0, bendMax = 0, bends = 0, bendCount = 0, jumpAt = '';
  let columns = Math.round(yawRange * 2 / step) + 1, base: Map<string, Float32Array> = null, neutral = 0;
  for (let p = -pitchRange; p <= pitchRange; p += step) {
    let row: Map<string, Float32Array>[] = [];
    for (let y = -yawRange; y <= yawRange; y += step) {
      renderer.draw(canvas, motionOf(renderer, y, p), view);
      if (!poses) renderer.draw(canvas, motionOf(renderer, y, p), view); // はじめの1回は角度の換算を確かめてから
      info = renderer.deformation;
      poses++;
      let moved = new Map<string, Float32Array>();
      for (let { layer, mesh, visible: seen } of renderer.meshes) {
        // 見えている三角形だけを調べる。見えるかどうかは角度で変わらないので、1回だけ求める
        let flags = visible.get(mesh);
        if (!flags) {
          flags = new Uint8Array(mesh.index.length / 3);
          for (let t = 0; t < flags.length; t++) {
            let [a, b, c] = [0, 1, 2].map(k => mesh.index[t * 3 + k] * 2);
            flags[t] = seen((mesh.base[a] + mesh.base[b] + mesh.base[c]) / 3, (mesh.base[a + 1] + mesh.base[b + 1] + mesh.base[c + 1]) / 3) ? 1 : 0;
          }
          visible.set(mesh, flags);
        }
        let t = 0, report = inspectMesh(mesh, () => !!flags[t++], 0.22);
        if (report.folded.length) folded[layer.name] = (folded[layer.name] || 0) + report.folded.length;
        if (report.squeezed.length) squeezed[layer.name] = (squeezed[layer.name] || 0) + report.squeezed.length;
        if (report.smallest < smallest) { smallest = report.smallest; where = `${layer.name}(左右 ${y}・上下 ${p})`; }
        moved.set(layer.name, mesh.moved.slice());
        if (!y && !p) for (let i = 0; i < mesh.base.length; i++) neutral = Math.max(neutral, Math.abs(mesh.moved[i] - mesh.base[i]));
      }
      let before = row[row.length - 1], two = row[row.length - 2];
      for (let [name, now] of moved) {
        for (let old of [before, rows[rows.length - columns]]) {
          let from = old?.get(name);
          if (from?.length === now.length) for (let i = 0; i < now.length; i += 2) {
            let d = Math.hypot(now[i] - from[i], now[i + 1] - from[i + 1]);
            if (jump < d) { jump = d; jumpAt = `${name}(左右 ${y}・上下 ${p})`; }
          }
        }
        let a = before?.get(name), b = two?.get(name);
        if (a?.length === now.length && b?.length === now.length) for (let i = 0; i < now.length; i += 2) {
          let d = Math.hypot(now[i] - 2 * a[i] + b[i], now[i + 1] - 2 * a[i + 1] + b[i + 1]);
          bendMax = Math.max(bendMax, d); bends += d; bendCount++;
        }
      }
      row.push(moved);
      rows.push(moved);
      if (columns < rows.length) rows[rows.length - columns - 1] = new Map(); // 使い終わったコマは捨てる
    }
    await wait();
  }
  renderer.release();
  let sum = (list: any) => Object.values(list).reduce((a: number, b: number) => a + b, 0);
  return { mode: mode, used: info.used, reason: info.reason, poses: poses, folded: sum(folded), foldedIn: folded, squeezed: sum(squeezed), squeezedIn: squeezed,
    smallest: round(smallest), smallestAt: where, neutralShift: round(neutral, 4), step: { max: round(jump), at: jumpAt }, bend: { max: round(bendMax, 4), mean: round(bends / Math.max(1, bendCount), 5) } };
}

// 体の輪郭の内側に開いた穴(透けた所)の画素の数。外側から塗りつぶして、届かない透明な所を数える。only に 'nohair' を渡すと、顎と首・耳の付け根が見える
function holesIn(canvas: HTMLCanvasElement): number {
  let { width: w, height: h } = canvas, data = canvas.getContext('2d').getImageData(0, 0, w, h).data, seen = new Uint8Array(w * h), list: number[] = [], count = 0;
  let visit = (i: number) => { if (!seen[i] && data[i * 4 + 3] < 128) { seen[i] = 1; list.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (list.length) {
    let i = list.pop(), x = i % w;
    if (0 < x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (w <= i) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  for (let i = 0; i < w * h; i++) if (!seen[i] && data[i * 4 + 3] < 128) count++;
  return count;
}

// 穴: 9方向で、正面より増えた穴の画素(1024 角)。nohair は髪を消した絵で、顎と首・耳の付け根の穴が出る。hairCore は、正面で髪の芯だった所が透けた点の数。
// gaps は髪も描いた絵で、はねた毛に囲まれた元からの隙間の広がりも入るので、参考の値
export async function holes(puppet: Puppet, mode: Mode, study: Partial<PuppetRenderer['study']> = {}): Promise<any> {
  let renderer = makeRenderer(puppet, mode, study), canvas = readable(1024), out: any = { mode: mode, gaps: {}, nohair: {}, hairCore: {} };
  for (let only of ['', 'nohair'] as const) {
    renderer.study.only = only;
    let draw = (y: number, p: number) => { renderer.draw(canvas, motionOf(renderer, y, p), { zoom: 0, time: 0, delta: 0.033 }); return holesIn(canvas); };
    let rest = draw(0, 0);
    for (let p of [-10, 0, 10]) for (let y of [-20, 0, 20]) {
      let found = draw(y, p) - rest;
      if (0 < found) out[only || 'gaps'][`${y},${p}`] = found;
      if (!only) { let { holes: open } = renderer.holeProbe(canvas, 6); if (open.length) out.hairCore[`${y},${p}`] = open.length; }
    }
    await wait();
  }
  renderer.release();
  return out;
}

// 目: 瞳の部品(虹彩・瞳孔・ハイライト)が、白目の絵の外に出ている画素の数(1024 角。2px のにじみは除く)。向き・視線・まばたきを組み合わせる
export async function eyeLeaks(puppet: Puppet, mode: Mode, study: Partial<PuppetRenderer['study']> = {}): Promise<any> {
  let inner = puppet.header.layers.filter(layer => !layer.hidden && ['iris', 'pupil', 'eyeHighlight'].includes(layer.role));
  let white = puppet.header.layers.filter(layer => !layer.hidden && layer.role === 'eyeWhite');
  let make = () => { return { renderer: makeRenderer(puppet, mode, study), canvas: readable(1024) }; };
  let full = make(), bare = make(), shape = make(), worst = 0, at = '', poses = 0, view = { zoom: 1, time: 0, delta: 0.033 };
  let kept = inner.map(layer => layer.opacity), pixels = (item: any) => item.canvas.getContext('2d').getImageData(0, 0, 1024, 1024).data;
  for (let [y, p] of [[0, 0], [20, 0], [-20, 0], [20, 10], [-20, -10], [10, 5]]) for (let [gx, gy] of [[0, 0], [25, 0], [-25, 12], [0, -18]]) for (let blink of [0, 0.5, 0.8]) {
    let pose = (renderer: PuppetRenderer) => motionOf(renderer, y, p, { eyeYaw: gx, eyePitch: gy, blinkLeft: blink, blinkRight: blink });
    full.renderer.draw(full.canvas, pose(full.renderer), view);
    inner.forEach(layer => layer.opacity = 0);
    bare.renderer.draw(bare.canvas, pose(bare.renderer), view);
    inner.forEach((layer, i) => layer.opacity = kept[i]);
    let a = pixels(full), b = pixels(bare), inside = new Uint8Array(1024 * 1024), count = 0;
    for (let layer of white) {
      shape.renderer.study.solo = layer.name;
      shape.renderer.draw(shape.canvas, pose(shape.renderer), view);
      let c = pixels(shape);
      for (let i = 0; i < inside.length; i++) if (8 < c[i * 4 + 3]) inside[i] = 1;
    }
    for (let i = 2050; i < inside.length - 2050; i++) {
      if (Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]) < 48) continue;
      if (!inside[i] && !inside[i - 2] && !inside[i + 2] && !inside[i - 2048] && !inside[i + 2048]) count++;
    }
    poses++;
    if (worst < count) { worst = count; at = `左右 ${y}・上下 ${p}・視線 ${gx},${gy}・まばたき ${blink}`; }
    if (poses % 12 === 0) await wait();
  }
  for (let item of [full, bare, shape]) item.renderer.release();
  return { mode: mode, poses: poses, worst: worst, at: at };
}

// 髪の節の数の比較。同じ毛束・同じ動き(正面→右→左→正面で止める、の決まった時系列)で、節の数だけを変える。
// tip: 毛先のずれの最大(PSD の px)、lag: 頭が止まってから毛先のずれが 5px 未満に収まるまでの秒、length: 骨の長さの誤差、root: 根元と頭(同じ所にある、揺れない点)のずれ
export function hairJoints(puppet: Puppet, name: string, counts = [4, 7], stiff = 0.5, contact = 0, fps = 60): any {
  let layer = puppet.header.layers.find(item => item.name === name), kept = layer.bone, out: any = { layer: name, fps: fps };
  for (let joints of counts) {
    layer.bone = { joints: joints, stiff: stiff, contact: contact };
    let renderer = new PuppetRenderer(puppet), canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    Object.assign(renderer.study, { limit: false, headBreath: 0 });
    let length = (points: number[][]) => points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    let bone = renderer.boneOf(layer), want = length(bone.points), tips: number[] = [], wrong = 0, worst = 0, least = Infinity, folded = 0, finite = true, curve = 0, flags: Uint8Array = null;
    for (let i = 0; i < 6 * fps; i++) {
      let t = i / fps, ease = (a: number) => Math.min(1, Math.max(0, (t - a) / 0.35)), yaw = 20 * ease(0.5) - 40 * ease(1.2) + 20 * ease(2.2);
      renderer.draw(canvas, motionOf(renderer, yaw, 0), { zoom: 0, time: 0, delta: 1 / fps });
      let now = renderer.boneOf(layer).now, n = now.length - 1;
      tips.push(Math.hypot(now[n][0] - bone.points[n][0], now[n][1] - bone.points[n][1]));
      length(now).forEach((value, k) => wrong = Math.max(wrong, Math.abs(value / want[k] - 1)));
      worst = Math.max(worst, Math.hypot(now[0][0] - bone.points[0][0], now[0][1] - bone.points[0][1]));
      for (let k = 1; k < n; k++) { // 隣り合う区間の向きの差(滑らかさ。自然な形との差)
        let angle = (p: number[][], j: number) => Math.atan2(p[j + 1][0] - p[j][0], p[j + 1][1] - p[j][1]);
        curve = Math.max(curve, Math.abs((angle(now, k) - angle(now, k - 1)) - (angle(bone.points, k) - angle(bone.points, k - 1))));
      }
      finite = finite && tips.every(Number.isFinite);
      if (i % 3 === 0) {
        let { mesh, visible } = renderer.meshes.find(item => item.layer === layer);
        if (!flags) {
          flags = new Uint8Array(mesh.index.length / 3);
          for (let q = 0; q < flags.length; q++) { let v = [0, 1, 2].map(k => mesh.index[q * 3 + k] * 2), mid = (o: number) => (mesh.base[v[0] + o] + mesh.base[v[1] + o] + mesh.base[v[2] + o]) / 3; flags[q] = visible(mid(0), mid(1)) ? 1 : 0; }
        }
        let q = 0, report = inspectMesh(mesh, () => !!flags[q++], 0.22);
        folded += report.folded.length; least = Math.min(least, report.smallest);
      }
    }
    let stop = Math.round(2.55 * fps), last = stop;
    for (let i = stop; i < tips.length; i++) if (5 <= tips[i]) last = i;
    out[joints] = { points: bone.points, tip: round(Math.max(...tips), 1), tipAt: round(tips.indexOf(Math.max(...tips)) / fps, 2), lag: round((last - stop) / fps, 2), end: round(tips[tips.length - 1], 2),
      lengthError: round(wrong, 5), rootShift: round(worst, 3), largestTurn: round(curve * 180 / Math.PI, 2), folded: folded, smallest: round(least), finite: finite, trace: tips.filter((_, i) => i % Math.round(fps / 10) === 0).map(value => round(value, 1)) };
    renderer.release();
  }
  if (kept) layer.bone = kept; else delete layer.bone;
  return out;
}

// 描く速さ(1コマの CPU の時間。ミリ秒)。順番の影響をならすため、少しずつ交代で測る
export async function speed(puppet: Puppet, study: Partial<PuppetRenderer['study']> = {}, frames = 240): Promise<any> {
  let list = MODES.map(mode => ({ mode: mode, renderer: makeRenderer(puppet, mode, study), times: [] as number[] }));
  let canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  for (let i = 0; i < frames + 30; i++) {
    for (let item of list) {
      let motion = motionOf(item.renderer, 20 * Math.sin(i * 0.13), 10 * Math.sin(i * 0.31)), start = performance.now();
      item.renderer.draw(canvas, motion, { zoom: 0, time: i / 60, delta: 1 / 60 });
      if (30 <= i) item.times.push(performance.now() - start);
    }
    if (i % 20 === 0) await wait();
  }
  let out: any = {};
  for (let { mode, renderer, times } of list) {
    times.sort((a, b) => a - b);
    out[mode] = { median: round(times[times.length >> 1]), p95: round(times[Math.floor(times.length * 0.95)]) };
    renderer.release();
  }
  return out;
}

// 未使用の角度での誤差。斜めの4方向を全部・2つずつ・1つずつ外し、外した角度だけで測る(外した分は、左右だけ・上下だけのキーの和で埋める。B・C とも同じ)
export function heldOut(puppet: Puppet): any {
  let folds = (list: Omit[]) => {
    let all = list.map(omit => pointErrors(puppet, omit)), out: any = {};
    for (let mode of Object.keys(all[0])) for (let group of Object.keys(all[0][mode])) {
      let items = all.map(item => item[mode][group]), count = items.reduce((a, item) => a + item.count, 0);
      (out[mode] ??= {})[group] = { rms: round(Math.sqrt(items.reduce((a, item) => a + item.rms ** 2 * item.count, 0) / count)), max: Math.max(...items.map(item => item.max)), count: count };
    }
    return out;
  };
  let one = (y: number, p: number): Omit => (yaw, pitch) => yaw * y > 0 && pitch * p > 0;
  return {
    four: folds([CORNERS]),
    two: folds([(yaw, pitch) => yaw * pitch > 0, (yaw, pitch) => yaw * pitch < 0]),
    one: folds([one(1, 1), one(1, -1), one(-1, 1), one(-1, -1)]),
  };
}

const CORNERS: Omit = (yaw, pitch) => !!yaw && !!pitch;

// まとめて測る。study は、いまの試験ページの設定(髪・耳など)。B・C に同じものを使う
export async function runE10(puppet: Puppet, study: Partial<PuppetRenderer['study']>, tell: (text: string) => void, step = 2): Promise<any> {
  let renderer = new PuppetRenderer(puppet), shapes = puppet.header.shapes, estimate = renderer.estimateDepth();
  let out: any = {
    format: 'e10-report', version: 1, name: puppet.header.name, canvas: [puppet.header.width, puppet.header.height], layers: puppet.header.layers.length,
    psd: shapes?.psd || null, manifest: shapes?.manifest || null, browser: navigator.userAgent, step: step, study: study,
    depth: estimate ? { rms: round(estimate.rms), profile: estimate.profile, notes: estimate.notes } : null, modes: {},
  };
  if (!shapes) out.note = '形状キーが無いので、B・C は評価していません(A だけ)';
  for (let mode of shapes ? MODES : ['A' as Mode]) {
    tell(`${mode} の向きを、${step} 度ずつ調べています…`);
    out.modes[mode] = await sweep(puppet, mode, study, step);
  }
  if (shapes) {
    tell('制御点の誤差を調べています…');
    out.keys = pointErrors(puppet);
    out.heldOut = heldOut(puppet);
    tell('穴と目の漏れを調べています…');
    for (let mode of MODES) { out.modes[mode].holes = await holes(puppet, mode, study); out.modes[mode].eyes = await eyeLeaks(puppet, mode, study); }
    tell('描く速さを測っています…');
    out.speed = await speed(puppet, study);
  }
  for (let layer of puppet.header.layers) if (layer.bone && !layer.hidden) {
    tell(`${layer.name} の節の数 4 と 7 を比べています…`);
    await wait();
    (out.hair ||= []).push(hairJoints(puppet, layer.name, [4, 7], layer.bone.stiff ?? 0.5, layer.bone.contact ?? 0));
  }
  renderer.release();
  return out;
}

// 結果の要点(試験ページに出す)
export function reportText(report: any): string {
  let lines: string[] = report.note ? [report.note] : [], names: any = { A: 'A 標準', B: 'B 形状キー', C: 'C 形状キー＋奥行き' };
  for (let [mode, item] of Object.entries<any>(report.modes)) {
    lines.push(`${names[mode]}${item.used === mode ? '' : `(使えないので ${item.used}: ${item.reason})`}: 裏返り ${item.folded}・つぶれ ${item.squeezed}(${item.poses} 角度)、正面のずれ ${item.neutralShift}px`
      + (item.eyes ? `、目のはみ出し 最大 ${item.eyes.worst} 画素` : '') + (report.speed ? `、1コマ ${report.speed[mode].median}ms(遅いとき ${report.speed[mode].p95}ms)` : ''));
  }
  for (let [name, label] of [['two', '斜めの角度を2つ隠したとき'], ['four', '斜めの角度を4つとも隠したとき']]) {
    let item = report.heldOut?.[name];
    if (item) lines.push(`${label}の、隠した角度でのずれ(顔の輪郭): ` + MODES.map(mode => `${mode} ${item[mode].surface.rms}px`).join('、'));
  }
  for (let item of report.hair || []) lines.push(`${item.layer}: 毛先の振れ 4節 ${item[4].tip}px・7節 ${item[7].tip}px、一番きつい曲がり 4節 ${item[4].largestTurn}°・7節 ${item[7].largestTurn}°`);
  return lines.join('\n');
}

// 結果を、項目と値の2列の CSV にする(項目は、入れ子を . でつないだ名前)
export function reportCsv(report: any): string {
  let rows: string[] = ['item,value'], cell = (text: any) => /[",\n]/.test(String(text)) ? `"${String(text).replace(/"/g, '""')}"` : String(text);
  let walk = (path: string, item: any) => {
    if (item && typeof item === 'object') for (let [key, value] of Object.entries(item)) walk(path ? `${path}.${key}` : key, value);
    else rows.push(`${cell(path)},${cell(item ?? '')}`);
  };
  walk('', { ...report, depth: report.depth && { ...report.depth, profile: undefined } });
  return rows.join('\r\n');
}
