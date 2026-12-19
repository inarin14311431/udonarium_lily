// キャラクター固有の奥行き(E10)。多視点の形状キー(puppet-shape.ts)の、角度ごとの制御点の位置から、点ごとの奥行きを推定し、
// 汎用の頭の立体(puppet-head.ts)の顔の面を、そのキャラクターの面に置き換える。
// renderer.study.hybrid が true のとき、顔の向きを「固有の面を回した位置(土台)＋形状キーとの差(残差)」で動かす。
// three.js もブラウザも使わない純粋な計算。
//
// ■ 座標と単位: 点の位置 at は PSD のキャンバスの画素(左上が原点、右・下が正)。奥行き z は、顔の幅の半分を 1 とする絶対値(手前が正)。
//   汎用の奥行きとの差ではない。layer.depth の z・bulge や config.relief を、さらに掛けたり足したりしない。
// ■ 角度: この中では形状キーと同じ(度。yaw 正 = 向かって右、pitch 正 = 上)。エンジン(pitch 正 = 下)との符号の違いは、projectPoint の中だけで直す。
// ■ 土台(BASIS): puppet-head.ts の turn(弱い遠近つき)と、頭全体のずれ(最大の角度で 8 × unit)。推定・残差・描画のどれも projectPoint と同じ式を使う。
//   斜めを向いたとき、立体をそのまま回すと左右の頬の高さに差が出る(横の位置 × sin 左右 × sin 上下)。絵では顔を水平に保って描くことが多いので、
//   その分を打ち消す割合 level(0 立体のまま 〜 1 水平)を、斜めのキーから 1 つだけ求める(斜めのキーが無ければ 0)。
//   式を変えたら BASIS の版を上げる(古い推定は拒否して、従来の変形に戻る)。
// ■ 推定の考え方: 2D の資料には、カメラの角度の校正が無い。求めているのは実物の立体ではなく、「この土台で回したときに、資料の位置にいちばん近くなる面」。
//   絶対の奥行きは資料だけでは決まりきらないので、汎用の面へ弱く寄せて決める(LAMBDA_PRIOR)。
import { DISTANCE, DepthField, HeadShape, limitField, sampleField, faceDepth, turn } from './puppet-head';
import { delaunay, ShapeBasis, ShapeKeyData, ShapePoint } from './puppet-shape';

export const BASIS = 'lily-turn/1';
const MAX_POINTS = 256, MAX_DEPTH = 4;
const LAMBDA_SMOOTH = 0.03; // 隣どうしの、汎用の面との差をそろえる強さ
const LAMBDA_PRIOR = 0.02;  // 汎用の面へ寄せる強さ(資料の項は、9方向そろった点で約 0.9)
const HUBER = 0.06;         // これより大きいずれ(顔の幅の半分が 1)は、効きを弱める

export interface DepthPoint { id: string; at: [number, number]; z: number; confidence?: number; }
export interface PuppetDepthProfile {
  format: 'p2d-depth';
  version: 1;
  canvas: [number, number];
  provenance: { psdSha256?: string; manifestSha256?: string; source?: string };
  coordinates: 'psd-px';
  units: 'head-half';
  basis: 'absolute-z';
  // 推定に使った土台。描画器の立体と違えば使わない。turn は立体を作った最大の角度(度)、drift はそのときの頭全体のずれ(絵の画素)
  reference: { projection: string; center: [number, number]; half: number; relief: number; turn: [number, number]; drift: number; level: number };
  points: DepthPoint[];
  algorithm: string;
}

// 土台を決めるもの。長さは絵の画素
export interface DepthSpace { head: HeadShape; relief: number; yawMax: number; pitchMax: number; drift: number; scale: number; level?: number; }

export interface DepthEstimate {
  profile: PuppetDepthProfile;
  // 点ごとの記録。zYaw・zPitch は左右・上下の対称な角度だけから求めた初期値、prior は汎用の面、rms は推定後に残るずれ(PSD の画素)
  notes: { id: string, zYaw: number, zPitch: number, prior: number, z: number, rms: number }[];
  rms: number; // 全体
}

// 土台の変形。x・y は絵の座標、角度は度(pitch 正 = 上)。out に移動先を入れる
export function projectPoint(space: DepthSpace, x: number, y: number, z: number, yaw: number, pitch: number, out: number[]) {
  turn(space.head, x, y, z, yaw * Math.PI / 180, -pitch * Math.PI / 180, out);
  out[0] += yaw / space.yawMax * space.drift;
  out[1] += -pitch / space.pitchMax * space.drift + (space.level || 0) * tilt(space.head, x, yaw, pitch);
}

// 斜めで出る、左右の高さの差を打ち消す量(絵の画素)
function tilt(head: HeadShape, x: number, yaw: number, pitch: number): number {
  return (x - head.x) * Math.sin(yaw * Math.PI / 180) * Math.sin(-pitch * Math.PI / 180);
}

// 汎用の立体での、点の奥行き。耳・首は、その役割の既定の奥行き(puppet-renderer.ts の DEPTH と同じ)
function genericDepth(space: DepthSpace, point: ShapePoint, x: number, y: number): number {
  if (point.group === 'neck') return -0.1;
  let surface = faceDepth(space.head, x, y);
  return point.group === 'face' ? surface : -0.1 + 0.3 * surface;
}

// 顔の面を作る点(目尻などの局所の基準点・耳・首は入れない)
const onSurface = (point: ShapePoint) => point.group === 'face' && !point.anchor && !point.root;

// 奥行きの推定。skip: 使わない角度のキー(未使用の角度で比べる試験用)。座標が null の観測は、欠けているものとして飛ばす
export function estimateDepth(data: ShapeKeyData, space: DepthSpace, skip: (yaw: number, pitch: number) => boolean = () => false): DepthEstimate {
  space = { ...space, level: 0 };
  let { scale, head } = space, half = head.half;
  let index = data.points.map((point, i) => point.fixed ? -1 : i).filter(i => 0 <= i), n = index.length;
  let at = index.map(i => [data.points[i].source[0] * scale, data.points[i].source[1] * scale]);
  let prior = index.map((i, k) => genericDepth(space, data.points[i], at[k][0], at[k][1]));
  let keys = data.keys.filter(key => (key.yaw || key.pitch) && !skip(key.yaw, key.pitch));
  let find = (yaw: number, pitch: number) => keys.find(key => key.yaw === yaw && key.pitch === pitch);

  // 左右・上下の対称な角度の差から求める初期値(正射影・同じ中心とみなす。頭全体のずれは引いておく)
  let pairOf = (i: number, axis: 0 | 1): number => {
    let sum = 0, weight = 0;
    for (let angle of (axis ? data.pitches : data.yaws).filter(value => 0 < value)) {
      let plus = find(axis ? 0 : angle, axis ? angle : 0)?.targets[i], minus = find(axis ? 0 : -angle, axis ? -angle : 0)?.targets[i];
      if (!plus || !minus) continue;
      let sin = Math.sin(angle * Math.PI / 180), drift = angle / (axis ? space.pitchMax : space.yawMax) * space.drift;
      // 上を向く(pitch 正)と、手前の点は上(y が小さい方)へ動く
      let moved = axis ? (minus[1] - plus[1]) * scale : (plus[0] - minus[0]) * scale;
      sum += (moved / 2 - drift) / half * sin;
      weight += sin * sin;
    }
    return weight ? sum / weight : NaN;
  };
  let zYaw = index.map(i => pairOf(i, 0)), zPitch = index.map(i => pairOf(i, 1));
  let z = prior.map((base, k) => Number.isFinite(zYaw[k]) ? zYaw[k] : Number.isFinite(zPitch[k]) ? zPitch[k] : base);

  // 隣: 顔の面の点どうし(三角形の辺)
  let surface = index.map((i, k) => onSurface(data.points[i]) ? k : -1).filter(k => 0 <= k), edges: [number, number][] = [];
  if (3 < surface.length) {
    let seen = new Set<string>();
    for (let triangle of delaunay(Float64Array.from(surface, k => at[k][0]), Float64Array.from(surface, k => at[k][1]))) {
      for (let [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        let p = surface[triangle[a]], q = surface[triangle[b]], id = Math.min(p, q) + '/' + Math.max(p, q);
        if (!seen.has(id)) { seen.add(id); edges.push([p, q]); }
      }
    }
  }
  // ガウス・ニュートン法。ずれの大きい観測は、効きを弱める(フーバー)
  let now = [0, 0], next = [0, 0], step = 1e-3;
  for (let round = 0; round < 16; round++) {
    // 顔の面の点の、斜めのキーでの縦のずれから level を求める
    let up = 0, down = 0;
    for (let key of keys) if (key.yaw && key.pitch) for (let k of surface) {
      let target = key.targets[index[k]], lean = tilt(head, at[k][0], key.yaw, key.pitch);
      if (!target) continue;
      projectPoint(space, at[k][0], at[k][1], z[k], key.yaw, key.pitch, now);
      up += lean * (target[1] * scale - now[1] + space.level * lean); down += lean * lean;
    }
    space.level = down ? Math.min(1, Math.max(0, up / down)) : 0;
    let rows = index.map(() => new Array(n + 1).fill(0));
    index.forEach((i, k) => {
      for (let key of keys) {
        let target = key.targets[i];
        if (!target) continue;
        projectPoint(space, at[k][0], at[k][1], z[k], key.yaw, key.pitch, now);
        projectPoint(space, at[k][0], at[k][1], z[k] + step, key.yaw, key.pitch, next);
        let jx = (next[0] - now[0]) / step / half, jy = (next[1] - now[1]) / step / half;
        let ex = (target[0] * scale - now[0]) / half, ey = (target[1] * scale - now[1]) / half, size = Math.hypot(ex, ey);
        let weight = size <= HUBER ? 1 : HUBER / size;
        rows[k][k] += weight * (jx * jx + jy * jy);
        rows[k][n] += weight * (jx * ex + jy * ey);
      }
      rows[k][k] += LAMBDA_PRIOR;
      rows[k][n] += LAMBDA_PRIOR * (prior[k] - z[k]);
    });
    for (let [p, q] of edges) {
      let gap = (z[p] - prior[p]) - (z[q] - prior[q]);
      rows[p][p] += LAMBDA_SMOOTH; rows[q][q] += LAMBDA_SMOOTH; rows[p][q] -= LAMBDA_SMOOTH; rows[q][p] -= LAMBDA_SMOOTH;
      rows[p][n] -= LAMBDA_SMOOTH * gap; rows[q][n] += LAMBDA_SMOOTH * gap;
    }
    let change = solve(rows), largest = 0;
    change.forEach((value, k) => { z[k] = Math.min(MAX_DEPTH, Math.max(-MAX_DEPTH, z[k] + value)); largest = Math.max(largest, Math.abs(value)); });
    if (largest < 1e-6) break;
  }
  let total = 0, count = 0;
  let notes = index.map((i, k) => {
    let sum = 0, used = 0;
    for (let key of keys) {
      let target = key.targets[i];
      if (!target) continue;
      projectPoint(space, at[k][0], at[k][1], z[k], key.yaw, key.pitch, now);
      sum += ((target[0] * scale - now[0]) ** 2 + (target[1] * scale - now[1]) ** 2) / scale / scale;
      used++;
    }
    total += sum; count += used;
    return { id: data.points[i].id, zYaw: zYaw[k], zPitch: zPitch[k], prior: prior[k], z: z[k], rms: Math.sqrt(sum / Math.max(1, used)) };
  });
  let round = (value: number) => Math.round(value * 1e5) / 1e5;
  return {
    profile: {
      format: 'p2d-depth', version: 1, canvas: [data.canvas[0], data.canvas[1]],
      provenance: { ...(data.psd ? { psdSha256: data.psd } : {}), ...(data.manifest ? { manifestSha256: data.manifest } : {}), source: data.schema },
      coordinates: 'psd-px', units: 'head-half', basis: 'absolute-z', reference: referenceOf(space),
      points: index.map((i, k) => ({ id: data.points[i].id, at: [data.points[i].source[0], data.points[i].source[1]], z: round(z[k]), confidence: round(1 / (1 + notes[k].rms / 10)) })),
      algorithm: `gauss-newton+huber ${HUBER}, smooth ${LAMBDA_SMOOTH}, prior ${LAMBDA_PRIOR}`,
    },
    notes: notes, rms: Math.sqrt(total / Math.max(1, count)),
  };
}

function referenceOf(space: DepthSpace): PuppetDepthProfile['reference'] {
  return {
    projection: BASIS, center: [space.head.x / space.scale, space.head.y / space.scale], half: space.head.half / space.scale,
    relief: space.relief, turn: [space.yawMax, space.pitchMax], drift: space.drift / space.scale, level: space.level || 0,
  };
}

// 受け取った奥行きのデータを確かめる。他人の .p2d にも入るので、合わないものは理由を付けて拒否する(描画器は従来の変形に戻る)
export function parseDepthProfile(source: any, shapes: ShapeKeyData, space: DepthSpace): { data: PuppetDepthProfile, error: string } {
  let fail = (error: string) => ({ data: null as PuppetDepthProfile, error: error });
  if (!source || typeof source !== 'object' || source.format !== 'p2d-depth') return fail('固有の奥行きのデータではありません');
  if (source.version !== 1) return fail(`固有の奥行きの版(${String(source.version).slice(0, 10)})が読めません`);
  if (source.coordinates !== 'psd-px' || source.units !== 'head-half' || source.basis !== 'absolute-z') return fail('固有の奥行きの座標・単位・基準が違います');
  let number = (value: any, limit: number) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
  if (!shapes) return fail('固有の奥行きは、形状キーと一緒に使います(形状キーがありません)');
  if (!Array.isArray(source.canvas) || source.canvas[0] !== shapes.canvas[0] || source.canvas[1] !== shapes.canvas[1]) return fail('固有の奥行きと形状キーの、キャンバスの大きさが違います');
  let psd = source.provenance?.psdSha256;
  if (typeof psd === 'string' && shapes.psd && psd.toLowerCase() !== shapes.psd) return fail('固有の奥行きは、別の PSD のためのものです(SHA-256 が一致しません)');
  let given = source.reference, now = referenceOf(space);
  if (given?.projection !== BASIS) return fail('固有の奥行きを推定したときと、回し方の式の版が違います');
  let near = (a: any, b: number, tolerance: number) => number(a, 1e6) && Math.abs(a - b) <= tolerance;
  if (!near(given.relief, now.relief, 1e-6)) return fail(`立体の強さが、推定したとき(${given.relief})と違います(いま ${now.relief})`);
  if (!near(given.center?.[0], now.center[0], 0.5) || !near(given.center?.[1], now.center[1], 0.5) || !near(given.half, now.half, 0.5)
    || !near(given.turn?.[0], now.turn[0], 1e-6) || !near(given.turn?.[1], now.turn[1], 1e-6) || !near(given.drift, now.drift, 0.1)) return fail('頭の立体の位置・大きさが、推定したときと違います');
  if (!number(given.level, 1) || given.level < 0) return fail('固有の奥行きの level が読めません');
  if (!Array.isArray(source.points) || !source.points.length || MAX_POINTS < source.points.length) return fail('固有の奥行きの点がありません(または多すぎます)');
  let points: DepthPoint[] = [], ids = new Set<string>(), known = new Map(shapes.points.map(point => [point.id, point]));
  for (let item of source.points) {
    let name = String(item?.id).slice(0, 40), point = known.get(item?.id);
    if (!point) return fail(`形状キーに無い点「${name}」があります`);
    if (ids.has(item.id)) return fail(`点「${name}」が重なっています`);
    if (!number(item.z, MAX_DEPTH)) return fail(`点「${name}」の奥行きが読めません`);
    if (!Array.isArray(item.at) || !near(item.at[0], point.source[0], 1) || !near(item.at[1], point.source[1], 1)) return fail(`点「${name}」の位置が、形状キーと違います`);
    ids.add(item.id);
    points.push({ id: item.id, at: [point.source[0], point.source[1]], z: item.z, ...(number(item.confidence, 1) ? { confidence: item.confidence } : {}) });
  }
  let missing = shapes.points.find(point => !point.fixed && !ids.has(point.id));
  if (missing) return fail(`点「${missing.id}」の奥行きがありません`);
  return {
    data: {
      format: 'p2d-depth', version: 1, canvas: [source.canvas[0], source.canvas[1]],
      provenance: { ...(typeof psd === 'string' ? { psdSha256: psd } : {}), ...(typeof source.provenance?.manifestSha256 === 'string' ? { manifestSha256: source.provenance.manifestSha256 } : {}), source: String(source.provenance?.source ?? '').slice(0, 200) },
      coordinates: 'psd-px', units: 'head-half', basis: 'absolute-z',
      reference: { projection: BASIS, center: [given.center[0], given.center[1]], half: given.half, relief: given.relief, turn: [given.turn[0], given.turn[1]], drift: given.drift, level: given.level },
      points: points, algorithm: String(source.algorithm ?? '').slice(0, 200),
    }, error: null,
  };
}

// 形状キーの土台。固有の顔の面を、連続した格子で持つ。点から離れた所は、汎用の面へ滑らかに戻す
export class DepthBasis implements ShapeBasis {
  readonly field: DepthField;
  private z: number[]; // 形状キーの点の順。固定の点は NaN
  private cosYaw = 1; private sinYaw = 0; private cosPitch = 1; private sinPitch = 0; private driftX = 0; private driftY = 0; private lean = 0;

  constructor(readonly profile: PuppetDepthProfile, readonly shapes: ShapeKeyData, readonly space: DepthSpace) {
    this.space = space = { ...space, level: profile.reference.level };
    let found = new Map(profile.points.map(point => [point.id, point.z])), { head, scale } = space;
    this.z = shapes.points.map(point => found.get(point.id) ?? NaN);
    let list = shapes.points.map((point, i) => onSurface(point) && Number.isFinite(this.z[i]) ? i : -1).filter(i => 0 <= i);
    let xs = list.map(i => shapes.points[i].source[0] * scale), ys = list.map(i => shapes.points[i].source[1] * scale);
    // 外周の点は広く、内側の点(鼻など)は狭く効かせる。鼻の高さが頬まで広がらないようにするため
    let outside = new Set(hullOf(xs, ys)), reach = list.map((_, k) => (outside.has(k) ? 1.3 : 0.5) * head.half);
    let rows = xs.map((x, i) => [...xs.map((other, j) => bump(Math.hypot(x - other, ys[i] - ys[j]) / reach[j]) + (i === j ? 1e-3 : 0)), this.z[list[i]] - faceDepth(head, x, ys[i])]);
    let weights = list.length ? solve(rows) : [];
    this.field = limitField(head, head.face, (x, y) => {
      let value = faceDepth(head, x, y);
      for (let i = 0; i < weights.length; i++) value += weights[i] * bump(Math.hypot(x - xs[i], y - ys[i]) / reach[i]);
      return value;
    }, space.yawMax * Math.PI / 180, space.pitchMax * Math.PI / 180);
    // 顔の面の点は、傾きを抑えた後の面の値を使う(点と面で土台がずれないように)
    for (let i of list) this.z[i] = this.depth(shapes.points[i].source[0] * scale, shapes.points[i].source[1] * scale);
  }

  depth(x: number, y: number): number { return sampleField(this.field, x, y); }
  pointDepth(index: number): number { return this.z[index]; }

  pose(yaw: number, pitch: number) {
    let { space } = this, a = yaw * Math.PI / 180, b = -pitch * Math.PI / 180;
    this.cosYaw = Math.cos(a); this.sinYaw = Math.sin(a); this.cosPitch = Math.cos(b); this.sinPitch = Math.sin(b);
    this.driftX = yaw / space.yawMax * space.drift;
    this.driftY = -pitch / space.pitchMax * space.drift;
    this.lean = (space.level || 0) * this.sinYaw * this.sinPitch;
  }

  // pose の角度での変位。projectPoint(puppet-head.ts の turn)と同じ式を、三角関数を使い回して計算する(同じ値になることを spec で確かめている)
  move(x: number, y: number, z: number, out: number[]) {
    let { head } = this.space, px = (x - head.x) / head.half, py = (y - head.y) / head.half;
    let z1 = z * this.cosYaw - px * this.sinYaw, z2 = z1 * this.cosPitch - py * this.sinPitch, scale = (DISTANCE - z) / (DISTANCE - z2);
    out[0] = head.x + (px * this.cosYaw + z * this.sinYaw) * scale * head.half + this.driftX - x;
    out[1] = head.y + (py * this.cosPitch + z1 * this.sinPitch) * scale * head.half + this.driftY + (x - head.x) * this.lean - y;
  }
}

// 外周の点の番号
function hullOf(xs: number[], ys: number[]): number[] {
  if (xs.length < 4) return xs.map((_, i) => i);
  let order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b] || ys[a] - ys[b]);
  let half = (list: number[]) => {
    let out: number[] = [];
    for (let i of list) {
      while (2 <= out.length) {
        let a = out[out.length - 2], b = out[out.length - 1];
        if (0 < (xs[b] - xs[a]) * (ys[i] - ys[a]) - (ys[b] - ys[a]) * (xs[i] - xs[a])) break;
        out.pop();
      }
      out.push(i);
    }
    return out;
  };
  return [...new Set([...half(order), ...half(order.slice().reverse())])];
}

// ウェンドランド関数(2階まで連続、1 以上で 0)
function bump(r: number): number {
  if (1 <= r) return 0;
  let s = 1 - r;
  return s * s * s * s * (4 * r + 1);
}

// 掃き出し法。rows は [係数 n 個, 右辺]
function solve(rows: number[][]): number[] {
  let n = rows.length;
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(rows[pivot][i]) < Math.abs(rows[j][i])) pivot = j;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    let top = rows[i][i] || 1e-12;
    for (let k = i; k <= n; k++) rows[i][k] /= top;
    for (let j = 0; j < n; j++) {
      if (j === i || !rows[j][i]) continue;
      let factor = rows[j][i];
      for (let k = i; k <= n; k++) rows[j][k] -= factor * rows[i][k];
    }
  }
  return rows.map(row => row[n]);
}
