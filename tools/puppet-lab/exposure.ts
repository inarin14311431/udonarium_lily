// 露出の自動点検。頭を 9 方向へ向け(腕が分かれた絵では、腕も振って)、正面では隠れていた絵が出てくる所と、後ろが透ける穴を探す。
// 絵をその角度に置き直し、画素ごとに「いちばん手前のレイヤーと、その絵のどこか」を求めて、正面と比べる。
//   hole: 正面では絵に覆われていたのに、透けて見える所(髪と体の間のような、もとからある隙間は除く)
//   speck: 隠れていた絵が、小さい点や細い線で見え、まわりと色が違う所(直す候補)
//   odd: 隠れていた絵のうち、すぐまわりの平均の色から離れた、まとまった帯や面(消し忘れの影や、色違いの帯など)
//   wide: 隠れていた絵が、広く見えて、まわりと色が違う所(耳が見えるなど、正しいことも多い)
// 色と大きさで並べるだけで、良し悪しは絵を見て決める。目・眉・口などの部品は調べない。
import { BodyPose } from '../../src/app/class/model/puppet-body';
import { Puppet, PuppetLayer } from '../../src/app/class/model/puppet-format';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { motionOf, STILL } from './e10';

export type ExposureKind = 'hole' | 'speck' | 'odd' | 'wide';
export interface Exposure {
  kind: ExposureKind;
  layer: string;      // 見えてしまった絵のレイヤー。穴では、まわりのレイヤー
  yaw: number; pitch: number; // いちばん目立つ向き(度。右・上が正)
  pose: string;       // 腕の姿勢(頭だけを動かしたときは空)
  angles: string[];   // 見える向き
  area: number;       // 画素
  contrast: number;   // まわりとの色の差(0〜441)
  at: [number, number];     // 画面の位置(絵の座標)
  source: [number, number]; // レイヤーの絵の中の位置(絵の座標)。穴では at と同じ
  crop: ImageData;
}

const DIRECTIONS: [number, number][] = [-10, 0, 10].flatMap(pitch => [-20, 0, 20].map(yaw => [yaw, pitch] as [number, number]));
// 腕の姿勢。表情・しぐさ・揺れで実際に使う範囲の端
const ARMS: [string, Partial<BodyPose>][] = [['腕を外へ', { armOut: 12, elbowIn: -12 }], ['腕を内へ', { armOut: -4, elbowIn: 12 }], ['腕を開いてひじを内へ', { armOut: 9, elbowIn: 12 }]];
const WATCH = new Set(['hairBack', 'hairSide', 'hairFront', 'face', 'ear', 'neck', 'body', 'hat']);
const SKIN = new Set(['face', 'ear', 'neck']); // 髪の間から見える肌は自然なので、帯としては数えない
export const CROP = 160;
const CONTRAST = 45, SMALL = 600, LEAST = 8, NEAR = 45, ODD = 300, ODD_COLOR = 32, ODD_REACH = 45;

interface Picture { layer: PuppetLayer; data: ImageData; seen: Uint8Array; }
interface Frame { top: Int16Array; source: Int32Array; } // 手前のレイヤーの番号(-1 は透明)と、その絵の中の画素の番号

function readPixels(image: ImageBitmap): ImageData {
  let canvas = document.createElement('canvas');
  canvas.width = image.width; canvas.height = image.height;
  let context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function rasterize(renderer: PuppetRenderer, pictures: Map<string, number>, list: Picture[], w: number, h: number): Frame {
  let top = new Int16Array(w * h).fill(-1), source = new Int32Array(w * h);
  for (let { layer, mesh } of renderer.meshes) {
    let id = pictures.get(layer.name);
    if (id === undefined) continue;
    let { data } = list[id], { base, moved, index } = mesh, pixels = data.data;
    for (let t = 0; t < index.length; t += 3) {
      let [a, b, c] = [index[t] * 2, index[t + 1] * 2, index[t + 2] * 2];
      let ax = moved[a], ay = moved[a + 1], bx = moved[b] - ax, by = moved[b + 1] - ay, cx = moved[c] - ax, cy = moved[c + 1] - ay, det = bx * cy - by * cx;
      if (!det) continue;
      let x1 = Math.min(w - 1, Math.floor(ax + Math.max(0, bx, cx))), y1 = Math.min(h - 1, Math.floor(ay + Math.max(0, by, cy)));
      for (let y = Math.max(0, Math.floor(ay + Math.min(0, by, cy))); y <= y1; y++) for (let x = Math.max(0, Math.floor(ax + Math.min(0, bx, cx))); x <= x1; x++) {
        let px = x + 0.5 - ax, py = y + 0.5 - ay, u = (px * cy - py * cx) / det, v = (bx * py - by * px) / det;
        if (u < -1e-6 || v < -1e-6 || 1 + 1e-6 < u + v) continue;
        let sx = Math.floor(base[a] + (base[b] - base[a]) * u + (base[c] - base[a]) * v - layer.x), sy = Math.floor(base[a + 1] + (base[b + 1] - base[a + 1]) * u + (base[c + 1] - base[a + 1]) * v - layer.y);
        if (sx < 0 || sy < 0 || data.width <= sx || data.height <= sy) continue;
        let at = sy * data.width + sx;
        if (pixels[at * 4 + 3] < 128) continue;
        top[y * w + x] = id; source[y * w + x] = at;
      }
    }
  }
  return { top: top, source: source };
}

// 同じ値が隣り合う画素のかたまり。keep が false の画素は飛ばす
function* components(w: number, h: number, value: (i: number) => number): Generator<number[]> {
  let done = new Uint8Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (done[start]) continue;
    let mark = value(start);
    if (mark < 0) continue;
    let list = [start];
    done[start] = 1;
    for (let k = 0; k < list.length; k++) {
      let i = list[k], x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx < 0 || y + dy < 0 || w <= x + dx || h <= y + dy) continue;
        let j = i + dy * w + dx;
        if (!done[j] && value(j) === mark) { done[j] = 1; list.push(j); }
      }
    }
    yield list;
  }
}

function crop(frame: Frame, list: Picture[], w: number, h: number, cx: number, cy: number): ImageData {
  let out = new ImageData(CROP, CROP), x0 = Math.round(cx - CROP / 2), y0 = Math.round(cy - CROP / 2);
  for (let y = 0; y < CROP; y++) for (let x = 0; x < CROP; x++) {
    let sx = x + x0, sy = y + y0, i = sy * w + sx, at = (y * CROP + x) * 4, inside = 0 <= sx && 0 <= sy && sx < w && sy < h, id = inside ? frame.top[i] : -1;
    let from = id < 0 ? null : list[id].data.data, s = id < 0 ? 0 : frame.source[i] * 4;
    out.data.set(from ? [from[s], from[s + 1], from[s + 2], 255] : [255, 0, 255, 255], at);
  }
  return out;
}

// 画素の色と、まわり(ODD_REACH 画素以内)の平均の色との差
function localMean(frame: Frame, list: Picture[], w: number, h: number): (i: number) => number {
  let total = new Float64Array((w + 1) * (h + 1) * 4); // 左上からの合計(赤・緑・青・数)
  for (let y = 0; y < h; y++) {
    let row = [0, 0, 0, 0];
    for (let x = 0; x < w; x++) {
      let i = y * w + x, id = frame.top[i], at = ((y + 1) * (w + 1) + x + 1) * 4;
      if (0 <= id) { let from = list[id].data.data, s = frame.source[i] * 4; row[0] += from[s]; row[1] += from[s + 1]; row[2] += from[s + 2]; row[3]++; }
      for (let k = 0; k < 4; k++) total[at + k] = total[at - (w + 1) * 4 + k] + row[k];
    }
  }
  return i => {
    let x = i % w, y = (i - x) / w, x0 = Math.max(0, x - ODD_REACH), y0 = Math.max(0, y - ODD_REACH), x1 = Math.min(w, x + ODD_REACH + 1), y1 = Math.min(h, y + ODD_REACH + 1);
    let sum = (k: number) => total[(y1 * (w + 1) + x1) * 4 + k] - total[(y0 * (w + 1) + x1) * 4 + k] - total[(y1 * (w + 1) + x0) * 4 + k] + total[(y0 * (w + 1) + x0) * 4 + k];
    let count = Math.max(1, sum(3)), from = list[frame.top[i]].data.data, s = frame.source[i] * 4;
    return Math.hypot(from[s] - sum(0) / count, from[s + 1] - sum(1) / count, from[s + 2] - sum(2) / count);
  };
}

// まわり(3 画素の幅)の平均の色と、触れているレイヤー
function around(cells: number[], frame: Frame, list: Picture[], w: number, h: number, own = -1): { color: number[], ownColor: number[], layers: Map<number, number>, edge: boolean } {
  let inside = new Set(cells), seen = new Set<number>(), sum = [0, 0, 0], mine = [0, 0, 0], count = 0, layers = new Map<number, number>(), edge = false;
  for (let i of cells) {
    let x = i % w, y = (i - x) / w;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      if (x + dx < 0 || y + dy < 0 || w <= x + dx || h <= y + dy) { edge = true; continue; }
      let j = i + dy * w + dx;
      if (inside.has(j) || seen.has(j)) continue;
      seen.add(j);
      let id = frame.top[j];
      if (id < 0) continue;
      let from = list[id].data.data, s = frame.source[j] * 4;
      for (let k = 0; k < 3; k++) { sum[k] += from[s + k]; if (id === own) mine[k] += from[s + k]; }
      count++;
      layers.set(id, (layers.get(id) || 0) + 1);
    }
  }
  let mean = (total: number[], n: number) => total.map(v => v / Math.max(1, n));
  return { color: mean(sum, count), ownColor: 0.1 * count < layers.get(own) ? mean(mine, layers.get(own)) : null, layers: layers, edge: edge };
}

const center = (cells: number[], w: number): [number, number] => {
  let x = 0, y = 0;
  for (let i of cells) { x += i % w; y += Math.floor(i / w); }
  return [x / cells.length, y / cells.length];
};

interface Hole { at: [number, number]; area: number; layers: string[]; }

// 正面の透明な所から REACH 画素以内。向きを変えると、もとからある隙間もこのくらいはずれる
const REACH = 40;
function openNear(front: Frame, w: number, h: number): Uint8Array {
  let spread = (from: (i: number) => boolean, stride: number, count: number, lines: number, jump: number) => {
    let out = new Uint8Array(w * h);
    for (let line = 0; line < lines; line++) for (let way of [1, -1]) {
      let left = 0;
      for (let k = 0; k < count; k++) {
        let i = line * jump + (way < 0 ? count - 1 - k : k) * stride;
        if (from(i)) left = REACH + 1;
        if (0 < left) { out[i] = 1; left--; }
      }
    }
    return out;
  };
  let across = spread(i => front.top[i] < 0, 1, w, h, w);
  return spread(i => !!across[i], w, h, w, 1);
}

// 絵に囲まれた透明な所のうち、正面では絵に覆われていた所
function holes(frame: Frame, open: Uint8Array, list: Picture[], w: number, h: number): Hole[] {
  let out: Hole[] = [];
  for (let cells of components(w, h, i => frame.top[i] < 0 ? 1 : -1)) {
    if (cells.length < LEAST || w * h * 0.05 < cells.length || cells.length * 0.3 < cells.filter(i => open[i]).length) continue;
    let { layers, edge } = around(cells, frame, list, w, h);
    if (edge || layers.size < 2) continue; // 1 枚の絵の中の隙間(巻き髪の輪など)は、もとからの形
    out.push({ at: center(cells, w), area: cells.length, layers: [...layers].sort((a, b) => b[1] - a[1]).map(([id]) => list[id].layer.name) });
  }
  return out;
}

export async function findExposures(puppet: Puppet, study: Partial<PuppetRenderer['study']> = {}, tell: (text: string) => void = () => { }): Promise<Exposure[]> {
  let renderer = new PuppetRenderer(puppet), { width: w, height: h } = puppet.header, canvas = document.createElement('canvas');
  Object.assign(renderer.study, study, STILL, { limit: false });
  canvas.width = canvas.height = 64; // 絵は使わず、網目の位置だけを使う
  let names = new Map<string, number>(), list: Picture[] = [];
  puppet.header.layers.forEach((layer, i) => {
    if (layer.hidden || !WATCH.has(layer.role) || layer.blend !== 'normal' || layer.opacity < 0.5 || layer.clip !== undefined || !layer.w || !layer.h) return;
    let data = readPixels(puppet.images[i]);
    names.set(layer.name, list.push({ layer: layer, data: data, seen: new Uint8Array(data.width * data.height) }) - 1);
  });
  let at = (yaw: number, pitch: number, body: Partial<BodyPose> = null): Frame => {
    renderer.heldBody = body;
    for (let i = 0; i < 2; i++) renderer.draw(canvas, motionOf(renderer, yaw, pitch), { zoom: 0, time: 0, delta: 0, reference: false }); // はじめの1回は角度の換算を確かめてから
    return rasterize(renderer, names, list, w, h);
  };

  // 正面で見えている画素(線のにじみを数えないよう、2 画素広げる)
  let front = at(0, 0), open = openNear(front, w, h);
  front.top.forEach((id, i) => {
    if (id < 0) return;
    let { seen, data } = list[id], s = front.source[i], x = s % data.width, y = (s - x) / data.width;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (0 <= x + dx && x + dx < data.width && 0 <= y + dy && y + dy < data.height) seen[s + dy * data.width + dx] = 1;
  });

  let found: Exposure[] = [], done = 0;
  let add = (item: Exposure) => {
    let angle = `左右${item.yaw}・上下${item.pitch}${item.pose}`;
    let same = found.find(other => other.kind === item.kind && other.layer === item.layer && Math.hypot(other.source[0] - item.source[0], other.source[1] - item.source[1]) < NEAR);
    if (!same) { found.push({ ...item, angles: [angle] }); return; }
    let angles = same.angles.includes(angle) ? same.angles : [...same.angles, angle];
    if (score(same) < score(item)) Object.assign(same, item);
    same.angles = angles;
  };
  let views: [number, number, string, Partial<BodyPose>][] = DIRECTIONS.map(([yaw, pitch]) => [yaw, pitch, '', null]);
  if (renderer.hasArms) for (let [pose, body] of ARMS) views.push([0, 0, pose, body]);
  for (let [yaw, pitch, pose, body] of views) {
    tell(`調べています… ${++done} / ${views.length}`);
    await new Promise(resolve => setTimeout(resolve));
    if (!yaw && !pitch && !body) continue;
    let frame = at(yaw, pitch, body), { top, source } = frame;
    for (let hole of holes(frame, open, list, w, h)) {
      add({ kind: 'hole', layer: hole.layers.slice(0, 3).join('・'), yaw: yaw, pitch: pitch, pose: pose, angles: [], area: hole.area, contrast: 441, at: hole.at, source: hole.at, crop: crop(frame, list, w, h, ...hole.at) });
    }
    let hidden = (i: number) => 0 <= top[i] && !list[top[i]].seen[source[i]];
    let mean = localMean(frame, list, w, h), strange = (i: number) => hidden(i) && !SKIN.has(list[top[i]].layer.role) && ODD_COLOR < mean(i);
    for (let odd of [false, true]) for (let cells of components(w, h, i => (odd ? strange(i) : hidden(i)) ? top[i] : -1)) {
      if (cells.length < (odd ? ODD : LEAST)) continue;
      let { layer, data } = list[top[cells[0]]], sum = [0, 0, 0], x = 0, y = 0, rim = 0;
      for (let i of cells) {
        for (let k = 0; k < 3; k++) sum[k] += data.data[source[i] * 4 + k];
        x += source[i] % data.width; y += Math.floor(source[i] / data.width);
        if (top[i - 1] !== top[i] || top[i + 1] !== top[i] || top[i - w] !== top[i] || top[i + w] !== top[i]) rim++;
      }
      let ring = around(cells, frame, list, w, h, top[cells[0]]), spot = center(cells, w);
      let differ = (color: number[]) => Math.hypot(...sum.map((v, k) => v / cells.length - color[k])), contrast = differ(ring.color);
      // 同じ絵の、もともと見えている所に色が続いているなら、自然な見え方
      if (contrast < CONTRAST * (odd ? 0.6 : 1) || !odd && ring.ownColor && differ(ring.ownColor) < CONTRAST) continue;
      let thin = 0.4 < rim / cells.length;
      add({ kind: odd ? 'odd' : cells.length < SMALL || thin ? 'speck' : 'wide', layer: layer.name, yaw: yaw, pitch: pitch, pose: pose, angles: [], area: cells.length, contrast: contrast, at: spot,
        source: [layer.x + x / cells.length, layer.y + y / cells.length], crop: crop(frame, list, w, h, ...spot) });
    }
  }
  let order = { hole: 0, odd: 1, speck: 2, wide: 3 };
  return found.sort((a, b) => order[a.kind] - order[b.kind] || score(b) - score(a));
}

const score = (item: Exposure) => item.contrast * Math.sqrt(item.area);
const KINDS: { [kind in ExposureKind]: string } = { hole: '穴', speck: '点・細い線', odd: '色の違う帯・面', wide: '広い露出' };

const viewText = (item: Exposure) => item.pose || `左右${item.yaw}°・上下${item.pitch}°`;

export function exposureText(item: Exposure): string {
  return `${KINDS[item.kind]}: ${item.layer}(${item.source.map(Math.round).join(', ')}) ${viewText(item)} ${item.area}画素 色の差${Math.round(item.contrast)}`;
}

// 見つけた所を、番号と説明を付けて 1 枚の絵に並べる
export function exposureSheet(list: Exposure[], columns = 4): HTMLCanvasElement {
  let size = CROP * 2, label = 62, canvas = document.createElement('canvas'), rows = Math.max(1, Math.ceil(list.length / columns));
  canvas.width = columns * (size + 8); canvas.height = rows * (size + label);
  let context = canvas.getContext('2d'), small = document.createElement('canvas');
  small.width = small.height = CROP;
  context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = false;
  list.forEach((item, i) => {
    let x = i % columns * (size + 8), y = Math.floor(i / columns) * (size + label), r = Math.min(CROP, Math.max(16, Math.sqrt(item.area) * 2));
    small.getContext('2d').putImageData(item.crop, 0, 0);
    context.drawImage(small, x, y + label - 4, size, size);
    context.strokeStyle = '#0af'; context.lineWidth = 2;
    context.beginPath(); context.arc(x + size / 2, y + label - 4 + size / 2, r, 0, Math.PI * 2); context.stroke();
    context.fillStyle = '#000'; context.font = '13px sans-serif';
    context.fillText(`${i + 1}. ${KINDS[item.kind]}  ${item.layer}`, x + 4, y + 16, size - 8);
    context.fillText(`絵の(${item.source.map(Math.round).join(', ')})  ${viewText(item)}`, x + 4, y + 34, size - 8);
    context.fillText(`${item.area}画素  色の差${Math.round(item.contrast)}  見える向き ${item.angles.length}`, x + 4, y + 51, size - 8);
  });
  return canvas;
}
