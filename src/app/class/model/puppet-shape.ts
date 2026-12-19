// 多視点の形状キー(KF1)。キャラクター固有の、決まった角度(左右3×上下3)での制御点の位置から、途中の角度の形を作る。
// renderer.study.shapes が true のときだけ、顔・耳・首の向きによる変形を、汎用の頭の立体の代わりにこれで行う。
// 本体では、.p2d の config.lab(試験ページで決めた設定)の shapes が true のときに使う。
// three.js もブラウザも使わない純粋な計算。
//
// ■ データ(JSON。schema は「〜-kf1/1」)
//   {
//     "schema": "kanna-kf1/1", "canvas": { "width": 2048, "height": 2048 },
//     "psd_sha256": "…", "manifest_sha256": "…",          元の PSD・manifest のファイルの SHA-256(照合に使う)
//     "axes": { "yaw": [-20, 0, 20], "pitch": [-10, 0, 10], "yawPositive": "screen_right", "pitchPositive": "up" },
//     "controlPoints": [ { "id": "chin", "source": [1080, 1004], "group": "face", "fixed": false } ],
//     "keyforms": [ { "yaw": -20, "pitch": -10, "targets": [[x, y], …] } ],   targets は controlPoints と同じ順の絶対座標
//     "featureFrames": { "eye_L": ["eye_L_outer", "eye_L_inner", "eye_L_center"], … }
//   }
// ■ 座標: PSD のキャンバスの画素。原点は左上、x は右、y は下。角度は度。yaw 正は向かって右(鼻が右へ)、pitch 正は上を向く。
//   エンジン(yaw 正は向かって右、pitch 正は下)との符号の違いは、入力の境目(pose)で直す。データは反転しない。
// ■ group: face(顔の面。eye_pivot も含む)、ear_L / ear_R(向かって左 / 右の耳)、neck(首。fixed の点は動かさない)。
//   group ごとに別の場で補間する(首の上端は顔の下に隠れていて、顎と違う動きをするため)。
// ■ 角度の間: 囲む 2×2 のキーの変位を双線形に混ぜる。範囲の外へは延ばさない(端の値のまま)。
// ■ 点と点の間(method):
//   0 区分線形(既定): 中立の点で作った三角形(ドロネー分割。点の数が3以下なら1次変換)の中で、頂点の変位を重心座標で混ぜる。
//     三角形の外は、いちばん近い外周の辺の値を延ばす。点の変位の範囲を越えないので、輪郭が膨らまない。
//   1 薄板スプライン(比較用): 1次変換＋r² log r。滑らかだが、近い点の変位が大きく違うと、点の外側へ膨らむ。
//   どちらも、三角形・係数は読み込んだときに1回だけ作る(補間中に作り直さない)。点の上では指定の変位に一致する。
// ■ 顔の面の場は、形の点(role が local_feature_anchor でない点)だけで作る。目尻などの基準点を入れると、輪郭の外へ出る角度で三角形が裏返るため。
// ■ 局所の枠: 目・眉・口は featureFrames の点、鼻は nose_tip で、1次変換を作る。部品の形を曲げずに、顔と一緒に向きを変える。
//   枠の点のうち、いちばん離れた2点を結ぶ向き(目尻〜目頭、口角〜口角、眉〜眉)の伸びと傾きは点から、それに直角な向きは顔の面の場から取る。
//   平行移動は、枠の点に最小二乗で合わせる(2点なら両方に一致)。目の中心の点は、視線の量には使わない。
// ■ 拒否: schema・canvas・PSD の SHA-256 の不一致、点の id の欠け・重なり、キーの欠け・重なり、数でない値、正面のキーが元の位置と違うとき。
//   拒否したら data は null(エンジンは従来の変形のまま)。provenance・validation などは、耳の付け根の参考値のほかは読まない。
// ■ 耳の付け根(E8.1。研究用): role が attachment の耳の点(上下の2点)は、耳の場に入れず、耳を顔につなぐ付け根として使う。
//   無ければ provenance の r4_ear_attachment_guides_psd_px(中立の位置の参考値。ear_body_L / ear_body_R に2点。制御点ではない)、
//   それも無ければ、描画器が PSD の顔と耳の重なりから推定する。いまの位置は、どれも顔の面の場で決める。耳の写し方は earMap(現行・付け根固定・形を保つ・奥の耳を顔の下へ)。

export type ShapeGroup = 'face' | 'ear_L' | 'ear_R' | 'neck';
// anchor: 目・眉・口の局所の枠のための点(role が local_feature_anchor)。顔の面の場には使わない
// root: 耳の付け根(role が attachment)。耳の場には使わない(省略できる。E8 までのデータには無い)
export interface ShapePoint { id: string; source: [number, number]; group: ShapeGroup; fixed: boolean; anchor: boolean; root?: boolean; }
export interface ShapeKey { yaw: number; pitch: number; targets: [number, number][]; }
export interface ShapeKeyData {
  format: 'p2d-shapes';
  version: 1;
  schema: string;
  canvas: [number, number];
  psd: string; // 元の PSD の SHA-256(無ければ '')
  manifest: string;
  yaws: number[]; // 昇順。データの向き(yaw 正 = 向かって右、pitch 正 = 上)
  pitches: number[];
  points: ShapePoint[];
  keys: ShapeKey[];
  frames: { [name: string]: string[] };
  guides?: { [side: string]: [number, number][] }; // 耳の付け根の参考値(L / R に上下の2点。省略できる。E8.2)
}
export interface ShapeCheck { width: number; height: number; psd?: string; manifest?: string; }

const GROUPS: ShapeGroup[] = ['face', 'ear_L', 'ear_R', 'neck'];
const MAX_POINTS = 256;

// 受け取った JSON を確かめる。.p2d に入れた形(format: p2d-shapes)も読める
export function parseShapeKeys(source: any, check: ShapeCheck): { data: ShapeKeyData, warnings: string[], error: string } {
  let warnings: string[] = [], fail = (error: string) => ({ data: null as ShapeKeyData, warnings: warnings, error: error });
  if (!source || typeof source !== 'object') return fail('形状キーのデータがありません');
  if (source.format === 'p2d-shapes') source = fromStored(source);
  if (typeof source.schema !== 'string' || !/(^|-)kf1\/1$/.test(source.schema)) return fail(`形状キーの schema が違います(${String(source.schema).slice(0, 40)})。「〜-kf1/1」だけ読めます`);
  let number = (value: any) => typeof value === 'number' && Number.isFinite(value);
  let pair = (value: any): [number, number] => Array.isArray(value) && value.length === 2 && number(value[0]) && number(value[1])
    && Math.abs(value[0]) < 1e5 && Math.abs(value[1]) < 1e5 ? [value[0], value[1]] : null;
  let width = source.canvas?.width, height = source.canvas?.height;
  if (!number(width) || !number(height)) return fail('canvas の大きさがありません');
  if (width !== check.width || height !== check.height) return fail(`キャンバスの大きさが違います(形状キー ${width}×${height}、絵 ${check.width}×${check.height})`);
  let hash = (value: any) => typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : '';
  let psd = hash(source.psd_sha256), manifest = hash(source.manifest_sha256);
  if (check.psd && psd && check.psd.toLowerCase() !== psd) return fail('別の PSD のための形状キーです(PSD の SHA-256 が一致しません)');
  if (check.psd && !psd) warnings.push('psd_sha256 が無いので、PSD との照合をしていません');
  if (!check.psd) warnings.push('PSD のファイルが無いので、SHA-256 の照合をしていません');
  if (check.manifest && manifest && check.manifest.toLowerCase() !== manifest) warnings.push('manifest の SHA-256 が一致しません(manifest を直した後なら問題ありません)');
  let axes = source.axes || {};
  let flipYaw = axes.yawPositive === 'screen_left', flipPitch = axes.pitchPositive === 'down';
  if (![undefined, 'screen_right', 'screen_left'].includes(axes.yawPositive) || ![undefined, 'up', 'down'].includes(axes.pitchPositive)) return fail('axes の向き(yawPositive / pitchPositive)が読めません');
  let axis = (list: any, name: string): number[] => {
    if (!Array.isArray(list) || list.length < 2 || list.length > 9 || !list.every(number) || !list.includes(0)) return null;
    let sorted = [...list].sort((a, b) => a - b);
    return sorted.every((value, i) => !i || sorted[i - 1] < value) && Math.abs(sorted[0]) <= 90 && Math.abs(sorted[sorted.length - 1]) <= 90 ? sorted : null;
  };
  let yaws = axis(axes.yaw, 'yaw'), pitches = axis(axes.pitch, 'pitch');
  if (!yaws || !pitches) return fail('axes の yaw / pitch は、0 を含む、重ならない角度の並びにしてください');
  if (flipYaw) yaws = yaws.map(value => -value).reverse();
  if (flipPitch) pitches = pitches.map(value => -value).reverse();
  let points: ShapePoint[] = [], ids = new Map<string, number>();
  let list = Array.isArray(source.controlPoints) ? source.controlPoints : [];
  if (!list.length || MAX_POINTS < list.length) return fail('controlPoints がありません(または多すぎます)');
  for (let item of list) {
    let at = pair(item?.source);
    if (typeof item?.id !== 'string' || !item.id || !at) return fail(`制御点「${item?.id}」の id か source が読めません`);
    if (ids.has(item.id)) return fail(`制御点「${item.id}」が重なっています`);
    let group: ShapeGroup = item.group === 'eye_pivot' ? 'face' : item.group;
    if (!GROUPS.includes(group)) return fail(`制御点「${item.id}」の group(${item.group})が読めません`);
    ids.set(item.id, points.length);
    points.push({ id: item.id, source: at, group: group, fixed: item.fixed === true, anchor: item.role === 'local_feature_anchor' || item.anchor === true,
      ...(item.role === 'attachment' || item.root === true ? { root: true } : {}) });
  }
  let keys: ShapeKey[] = [];
  for (let item of Array.isArray(source.keyforms) ? source.keyforms : []) {
    let yaw = flipYaw ? -item?.yaw : item?.yaw, pitch = flipPitch ? -item?.pitch : item?.pitch;
    if (!yaws.includes(yaw) || !pitches.includes(pitch)) return fail(`axes に無い角度のキーがあります(yaw ${item?.yaw}・pitch ${item?.pitch})`);
    if (keys.some(key => key.yaw === yaw && key.pitch === pitch)) return fail(`yaw ${item.yaw}・pitch ${item.pitch} のキーが重なっています`);
    let targets = Array.isArray(item.targets) && item.targets.length === points.length ? item.targets.map(pair) : [];
    if (targets.length !== points.length || targets.some((value: any) => !value)) return fail(`yaw ${item.yaw}・pitch ${item.pitch} のキーの targets が、制御点と同じ数の座標になっていません`);
    let far = targets.findIndex((value: [number, number], i: number) => Math.hypot(value[0] - points[i].source[0], value[1] - points[i].source[1]) > Math.max(width, height) / 4);
    if (0 <= far) return fail(`yaw ${item.yaw}・pitch ${item.pitch} の「${points[far].id}」が元の位置から離れすぎています`);
    keys.push({ yaw: yaw, pitch: pitch, targets: targets });
  }
  if (keys.length !== yaws.length * pitches.length) return fail(`キーが足りません(${keys.length} / ${yaws.length * pitches.length})。左右と上下のすべての組み合わせが要ります`);
  let neutral = keys.find(key => !key.yaw && !key.pitch);
  let moved = points.findIndex((point, i) => 1e-3 < Math.hypot(neutral.targets[i][0] - point.source[0], neutral.targets[i][1] - point.source[1]));
  if (0 <= moved) return fail(`正面のキーで「${points[moved].id}」が元の位置と違います(正面は原画のままにします)`);
  for (let key of keys) points.forEach((point, i) => {
    if (point.fixed && 1e-3 < Math.hypot(key.targets[i][0] - point.source[0], key.targets[i][1] - point.source[1])) {
      warnings.push(`固定の点「${point.id}」が yaw ${key.yaw}・pitch ${key.pitch} で動いているので、動かさないことにします`);
      key.targets[i] = [point.source[0], point.source[1]];
    }
  });
  for (let group of GROUPS) {
    let count = points.filter(point => point.group === group).length;
    if (count && count < 3) warnings.push(`${group} の点が ${count} 個しかないので、平行移動だけにします`);
  }
  let frames: { [name: string]: string[] } = {};
  for (let name of Object.keys(source.featureFrames && typeof source.featureFrames === 'object' ? source.featureFrames : {})) {
    let found = Array.isArray(source.featureFrames[name]) ? source.featureFrames[name].filter((id: any) => ids.has(id) && points[ids.get(id)].group === 'face') : [];
    if (found.length) frames[name] = found;
  }
  keys.sort((a, b) => a.pitch - b.pitch || a.yaw - b.yaw);
  // 耳の付け根の参考値(読めないものは使わない)
  let guides: { [side: string]: [number, number][] } = {}, given = source.guides ?? source.provenance?.r4_ear_attachment_guides_psd_px;
  for (let side of ['L', 'R']) {
    let list = given && typeof given === 'object' ? given[side] ?? given['ear_body_' + side] : null;
    let read = Array.isArray(list) && list.length === 2 ? list.map(pair) : [];
    if (read.length === 2 && read.every(value => value)) guides[side] = read;
  }
  return {
    data: { format: 'p2d-shapes', version: 1, schema: source.schema, canvas: [width, height], psd: psd, manifest: manifest, yaws: yaws, pitches: pitches, points: points, keys: keys, frames: frames,
      ...(Object.keys(guides).length ? { guides: guides } : {}) },
    warnings: warnings, error: null,
  };
}

// .p2d に入れた形を、元の JSON の形に戻す(同じ検査を通すため)
function fromStored(stored: any): any {
  if (stored.version !== 1) return { schema: '' };
  return {
    schema: stored.schema, canvas: { width: stored.canvas?.[0], height: stored.canvas?.[1] }, psd_sha256: stored.psd, manifest_sha256: stored.manifest,
    axes: { yaw: stored.yaws, pitch: stored.pitches, yawPositive: 'screen_right', pitchPositive: 'up' },
    controlPoints: Array.isArray(stored.points) ? stored.points : [], keyforms: Array.isArray(stored.keys) ? stored.keys : [], featureFrames: stored.frames, guides: stored.guides,
  };
}

// 角度(データの向き)での、キーごとの重み。囲む 2×2 のキーを双線形に混ぜ、範囲の外は端に止める
export function shapeWeights(data: ShapeKeyData, yaw: number, pitch: number): { key: number, weight: number }[] {
  let cell = (nodes: number[], value: number): [number, number, number] => {
    value = Math.min(nodes[nodes.length - 1], Math.max(nodes[0], value));
    let i = 0;
    while (i < nodes.length - 2 && nodes[i + 1] < value) i++;
    return [i, i + 1, (value - nodes[i]) / (nodes[i + 1] - nodes[i])];
  };
  let [y0, y1, ty] = cell(data.yaws, yaw), [p0, p1, tp] = cell(data.pitches, pitch);
  let width = data.yaws.length, out: { key: number, weight: number }[] = [];
  for (let [p, wp] of [[p0, 1 - tp], [p1, tp]]) for (let [y, wy] of [[y0, 1 - ty], [y1, ty]]) out.push({ key: p * width + y, weight: wp * wy });
  return out;
}

interface Field {
  index: number[]; // 点の番号
  triangles: number[][]; // 区分線形の三角形(field の中の番号)。空なら1次変換
  edges: number[][]; // 外周の辺
  moves: Float64Array; // いまの角度での、点の変位(x, y の並び)
  affine: number[]; // 点が3つ以下のときの1次変換 [x0, xx, xy, y0, yx, yy]
  xs: Float64Array; ys: Float64Array;
  coefficients: Float64Array[]; // キーごと: [w0x, w0y, … , a0x, axx, ayx, a0y, axy, ayy]
  now: Float64Array;
  length: number; // 距離の単位
}

// 形状キーの土台(E10。puppet-depth.ts)。土台があれば、点ごとのキーは「目標 − 土台で動かした位置」(残差)として混ぜ、土台の変形に足す。
// 顔の面は、どの点でもその場所の奥行きで土台を計算する。耳・首・局所の枠は、制御点の上だけで土台を計算し、間はこれまでどおり補う。
// 正面では土台も残差も 0 なので、絵は動かない
export interface ShapeBasis {
  pose(yaw: number, pitch: number): void; // 度(データの向き)
  depth(x: number, y: number): number;    // 顔の面の奥行き
  pointDepth(index: number): number;      // 制御点の奥行き
  move(x: number, y: number, z: number, out: number[]): void; // pose の角度での、土台の変位
}
export interface ShapeOptions {
  basis?: ShapeBasis;
  omit?: (yaw: number, pitch: number) => boolean; // 使わないキー(比較の試験用)。左右だけ・上下だけのキーの和で埋める
}

// 局所の枠を持つ部品と、使う featureFrames の名前・無いときの点
const FRAMES: { [kind: string]: [string, string[]] } = {
  eyeL: ['eye_L', ['eye_L_center']], eyeR: ['eye_R', ['eye_R_center']], browL: ['brow', ['brow_L_center']], browR: ['brow', ['brow_R_center']],
  mouth: ['mouth', ['mouth_center']], nose: ['', ['nose_tip']],
};

export class ShapeKeys {
  private fields = new Map<ShapeGroup, Field>();
  private frames = new Map<string, number[]>(); // [中心 x, y, 変位 x, y, 変位の微分 ∂dx/∂x, ∂dx/∂y, ∂dy/∂x, ∂dy/∂y](絵の座標)
  private frameIndex = new Map<string, number[]>(); // 部品ごとの、枠の点の番号
  private moves: Float64Array; // いまの角度での、全部の点の変位
  weights: { key: number, weight: number }[] = [];
  method = 0; // 0 区分線形、1 薄板スプライン
  readonly neckBase: number; // 首の固定の点のうち、いちばん下の高さ(canvas の座標)。ここより下は動かさない
  private table: Float64Array[] = []; // キーごとの、点の変位(土台があれば、土台との差)
  yaw = 0; pitch = 0; // いまの角度(データの向き。範囲の内に止めた値)

  // scale: 絵の実際の大きさ ÷ canvas
  constructor(readonly data: ShapeKeyData, readonly scale: number, readonly options: ShapeOptions = {}) {
    this.table = this.makeTable();
    let size = Math.max(...data.points.map(point => point.source[0])) - Math.min(...data.points.map(point => point.source[0]));
    for (let group of GROUPS) {
      let index = data.points.map((point, i) => point.group === group ? i : -1).filter(i => 0 <= i);
      // 顔の面は形の点だけ(足りなければ全部)
      let shape = index.filter(i => !data.points[i].anchor);
      if (group === 'face' && 3 <= shape.length) index = shape;
      index = index.filter(i => !data.points[i].root);
      if (!index.length) continue;
      let xs = Float64Array.from(index, i => data.points[i].source[0] * scale), ys = Float64Array.from(index, i => data.points[i].source[1] * scale);
      let triangles = 3 < index.length ? delaunay(xs, ys) : [];
      let field: Field = {
        index: index, xs: xs, ys: ys, coefficients: [], now: new Float64Array(index.length * 2 + 6), length: Math.max(1, size * scale),
        triangles: triangles, edges: hull(triangles), moves: new Float64Array(index.length * 2), affine: [0, 0, 0, 0, 0, 0],
      };
      for (let table of this.table) {
        let moves = index.map(i => [table[i * 2], table[i * 2 + 1]]);
        field.coefficients.push(solveSpline(xs, ys, field.length, moves));
      }
      this.fields.set(group, field);
    }
    for (let kind of Object.keys(FRAMES)) {
      let [name, fallback] = FRAMES[kind], ids = data.frames[name] || fallback;
      let index = ids.map(id => data.points.findIndex(point => point.id === id && point.group === 'face')).filter(i => 0 <= i);
      if (index.length) this.frameIndex.set(kind, index);
    }
    this.moves = new Float64Array(data.points.length * 2);
    let fixed = data.points.filter(point => point.group === 'neck' && point.fixed);
    this.neckBase = fixed.length ? Math.max(...fixed.map(point => point.source[1])) : Infinity;
    this.pose(0, 0);
  }

  // キーごとの、点の変位。固定の点は土台でも動かさない
  private makeTable(): Float64Array[] {
    let { data, scale } = this, { basis, omit } = this.options, at = [0, 0];
    let table = data.keys.map(key => {
      basis?.pose(key.yaw, key.pitch);
      let out = new Float64Array(data.points.length * 2);
      data.points.forEach((point, i) => {
        at[0] = at[1] = 0;
        if (basis && !point.fixed) basis.move(point.source[0] * scale, point.source[1] * scale, basis.pointDepth(i), at);
        out[i * 2] = (key.targets[i][0] - point.source[0]) * scale - at[0];
        out[i * 2 + 1] = (key.targets[i][1] - point.source[1]) * scale - at[1];
      });
      return out;
    });
    if (omit) data.keys.forEach((key, k) => {
      if (!key.yaw || !key.pitch || !omit(key.yaw, key.pitch)) return;
      let side = table[data.keys.findIndex(other => other.yaw === key.yaw && !other.pitch)], up = table[data.keys.findIndex(other => !other.yaw && other.pitch === key.pitch)];
      table[k] = side.map((value, i) => value + up[i]);
    });
    return table;
  }

  has(group: ShapeGroup): boolean { return this.fields.has(group); }

  // 場の点(絵の座標)。耳の外側の点を探すのに使う
  pointsOf(group: ShapeGroup): [number, number][] {
    let field = this.fields.get(group);
    return field ? Array.from(field.xs, (x, i) => [x, field.ys[i]] as [number, number]) : [];
  }

  // データにある耳の付け根(role が attachment の点、無ければ参考値。上から順に2点。無ければ null)
  rootsOf(group: ShapeGroup): [number, number][] {
    let list = this.data.points.filter(point => point.group === group && point.root).map(point => [point.source[0] * this.scale, point.source[1] * this.scale] as [number, number]);
    if (list.length < 2) list = (this.data.guides?.[group.slice(4)] ?? []).map(point => [point[0] * this.scale, point[1] * this.scale] as [number, number]);
    return 2 <= list.length ? list.sort((a, b) => a[1] - b[1]).filter((_, i, all) => i === 0 || i === all.length - 1) : null;
  }

  // いまの角度での、場の変位の1次変換 [x0, xx, xy, y0, yx, yy](点が4つ以上なら最小二乗)
  affineOf(group: ShapeGroup): number[] {
    let field = this.fields.get(group);
    if (!field) return [0, 0, 0, 0, 0, 0];
    if (!field.triangles.length) return field.affine;
    let n = field.xs.length, mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += field.xs[i] / n; my += field.ys[i] / n; }
    let sxx = 0, sxy = 0, syy = 0, out = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) { let dx = field.xs[i] - mx, dy = field.ys[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    let det = sxx * syy - sxy * sxy || 1e-9;
    for (let k = 0; k < 2; k++) {
      let mean = 0, bx = 0, by = 0;
      for (let i = 0; i < n; i++) mean += field.moves[i * 2 + k] / n;
      for (let i = 0; i < n; i++) { let d = field.moves[i * 2 + k] - mean; bx += (field.xs[i] - mx) * d; by += (field.ys[i] - my) * d; }
      let gx = (bx * syy - by * sxy) / det, gy = (by * sxx - bx * sxy) / det;
      out[k * 3] = mean - gx * mx - gy * my; out[k * 3 + 1] = gx; out[k * 3 + 2] = gy;
    }
    return out;
  }

  // いまの角度(データの向き: yaw 正 = 向かって右、pitch 正 = 上)。draw のはじめに1回呼ぶ
  pose(yaw: number, pitch: number) {
    let { yaws, pitches } = this.data;
    this.yaw = Math.min(yaws[yaws.length - 1], Math.max(yaws[0], yaw || 0));
    this.pitch = Math.min(pitches[pitches.length - 1], Math.max(pitches[0], pitch || 0));
    this.weights = shapeWeights(this.data, this.yaw, this.pitch);
    // 点ごとの変位。土台があれば、いまの角度での土台の変位に、混ぜた残差を足す
    let basis = this.options.basis, at = [0, 0];
    basis?.pose(this.yaw, this.pitch);
    this.moves.fill(0);
    this.data.points.forEach((point, i) => {
      for (let { key, weight } of this.weights) {
        this.moves[i * 2] += this.table[key][i * 2] * weight;
        this.moves[i * 2 + 1] += this.table[key][i * 2 + 1] * weight;
      }
    });
    for (let [group, field] of this.fields) {
      field.moves.fill(0);
      field.index.forEach((point, i) => {
        for (let { key, weight } of this.weights) {
          field.moves[i * 2] += this.table[key][point * 2] * weight;
          field.moves[i * 2 + 1] += this.table[key][point * 2 + 1] * weight;
        }
        // 耳・首は、点の上で土台を足してから補う(固定の点は動かない)。顔の面は、move で点ごとに足す
        if (basis && group !== 'face' && !this.data.points[point].fixed) {
          basis.move(field.xs[i], field.ys[i], basis.pointDepth(point), at);
          field.moves[i * 2] += at[0];
          field.moves[i * 2 + 1] += at[1];
        }
      });
      if (!field.triangles.length) field.affine = fitAffine(field);
      field.now.fill(0);
      for (let { key, weight } of this.weights) {
        if (!weight) continue;
        let source = field.coefficients[key];
        for (let i = 0; i < source.length; i++) field.now[i] += source[i] * weight;
      }
    }
    if (basis) this.data.points.forEach((point, i) => {
      if (point.fixed) return;
      basis.move(point.source[0] * this.scale, point.source[1] * this.scale, basis.pointDepth(i), at);
      this.moves[i * 2] += at[0];
      this.moves[i * 2 + 1] += at[1];
    });
    this.frames.clear();
    let face = this.fields.get('face');
    if (!face) return;
    for (let [kind, index] of this.frameIndex) {
      let xs = index.map(i => this.data.points[i].source[0] * this.scale), ys = index.map(i => this.data.points[i].source[1] * this.scale);
      let cx = xs.reduce((a, b) => a + b) / xs.length, cy = ys.reduce((a, b) => a + b) / ys.length;
      // 顔の面の場の、中心での微分
      let h = face.length * 0.02, a = [0, 0], b = [0, 0], c = [0, 0], d = [0, 0];
      this.move('face', cx + h, cy, a); this.move('face', cx - h, cy, b);
      this.move('face', cx, cy + h, c); this.move('face', cx, cy - h, d);
      let j = [(a[0] - b[0]) / (2 * h), (c[0] - d[0]) / (2 * h), (a[1] - b[1]) / (2 * h), (c[1] - d[1]) / (2 * h)];
      // いちばん離れた2点の向きは、点の変位から
      let far = [0, 0], size = 0;
      for (let p = 0; p < index.length; p++) for (let q = p + 1; q < index.length; q++) {
        let length = Math.hypot(xs[q] - xs[p], ys[q] - ys[p]);
        if (size < length) { size = length; far = [p, q]; }
      }
      if (0 < size) {
        let [p, q] = far, ux = (xs[q] - xs[p]) / size, uy = (ys[q] - ys[p]) / size, vx = -uy, vy = ux;
        let gx = (this.moves[index[q] * 2] - this.moves[index[p] * 2]) / size, gy = (this.moves[index[q] * 2 + 1] - this.moves[index[p] * 2 + 1]) / size;
        let wx = j[0] * vx + j[1] * vy, wy = j[2] * vx + j[3] * vy; // 直角な向きの微分は、顔の面から
        j = [gx * ux + wx * vx, gx * uy + wx * vy, gy * ux + wy * vx, gy * uy + wy * vy];
      }
      // 平行移動: 枠の点の変位に、最小二乗で合わせる
      let tx = 0, ty = 0;
      index.forEach((point, k) => {
        let dx = xs[k] - cx, dy = ys[k] - cy;
        tx += (this.moves[point * 2] - j[0] * dx - j[1] * dy) / index.length;
        ty += (this.moves[point * 2 + 1] - j[2] * dx - j[3] * dy) / index.length;
      });
      this.frames.set(kind, [cx, cy, tx, ty, ...j]);
    }
  }

  // group の場での、点 (x, y)(絵の座標)の変位を out に入れる
  move(group: ShapeGroup, x: number, y: number, out: number[]) {
    let field = this.fields.get(group);
    out[0] = out[1] = 0;
    if (!field) return;
    let basis = this.options.basis;
    if (basis) {
      linear(field, x, y, out);
      if (group !== 'face') return;
      let dx = out[0], dy = out[1];
      basis.move(x, y, basis.depth(x, y), out);
      out[0] += dx;
      out[1] += dy;
      return;
    }
    if (this.method === 0) { linear(field, x, y, out); return; }
    let w = field.now, n = field.xs.length, dx = 0, dy = 0;
    for (let i = 0; i < n; i++) {
      let value = kernel(Math.hypot(x - field.xs[i], y - field.ys[i]) / field.length);
      dx += w[i * 2] * value;
      dy += w[i * 2 + 1] * value;
    }
    let u = x / field.length, v = y / field.length, a = n * 2;
    out[0] = dx + w[a] + w[a + 1] * u + w[a + 2] * v;
    out[1] = dy + w[a + 3] + w[a + 4] * u + w[a + 5] * v;
  }

  // 局所の枠(目・眉・口・鼻)での変位。枠が無ければ顔の場のまま
  moveFeature(kind: string, x: number, y: number, out: number[]) {
    let frame = this.frames.get(kind);
    if (!frame) { this.move('face', x, y, out); return; }
    let dx = x - frame[0], dy = y - frame[1];
    out[0] = frame[2] + frame[4] * dx + frame[5] * dy;
    out[1] = frame[3] + frame[6] * dx + frame[7] * dy;
  }

  // いまの角度での、制御点の位置(絵の座標)
  targetsNow(): [number, number][] {
    return this.data.points.map((point, i) => [point.source[0] * this.scale + this.moves[i * 2], point.source[1] * this.scale + this.moves[i * 2 + 1]]);
  }
}

// ---- 耳の写し方(E8.1。研究用) ----
// mode 0 現行(耳の場の1次変換そのまま)、1 付け根を顔に合わせる、2 ＋耳の形を保つ(回転・ゆるい縮小)、3 ＋奥の耳は縮めずに顔の下へ滑らせる
// keep: 形を保つ強さ(0 で耳の場のまま、1 で縦横同じ比率)。least: 耳の面積比の下限(2・3 だけ)
// lock: 奥の耳の付け根を顔に留める率(3 だけ。0 で留めない = E8.1)。depth: 奥の耳を顔の下へ滑らせる量の倍率(3 だけ。1 = E8.1)
// far: 奥の耳の度合い(0〜1)。省くと、付け根固定で縮む度合いから決める(E8.1)。描画器は、向きの角度から左右対称に決めて渡せる(E8.2)
export interface EarTuning { mode: number; keep: number; least: number; lock?: number; depth?: number; far?: number; }
// l・t: 位置の1次変換(x' = l·x + t)。roots: 付け根の2点、fix: 付け根を顔に合わせる差、reach: その差を効かせる距離(耳の大きさ × 0.9)
// far: 奥の耳として、顔の下へ滑らせた割合(0〜1。研究用の表示)
export interface EarMap { l: number[]; t: number[]; roots: number[][]; fix: number[][]; reach: number; far?: number; }

// a: 耳の場の変位の1次変換。roots: 付け根(絵の座標)、rootMoves: 付け根の、顔の面の場での変位。
// outer: 耳のいちばん外の点、size: 耳の大きさ
export function earMap(a: number[], roots: number[][], rootMoves: number[][], outer: number[], size: number, tuning: EarTuning): EarMap {
  let l = [1 + a[1], a[2], a[4], 1 + a[5]], t = [a[0], a[3]], hidden = 0;
  let at = (m: number[], s: number[], p: number[]) => [m[0] * p[0] + m[1] * p[1] + s[0], m[2] * p[0] + m[3] * p[1] + s[1]];
  // 付け根固定: 付け根の2点は顔の場へ、いちばん外の点は耳の場へ送る1次変換(耳の3点から外挿すると、付け根で大きくずれるため)
  if (1 <= tuning.mode && roots) {
    let fitted = affine3([roots[0], roots[1], outer], [[roots[0][0] + rootMoves[0][0], roots[0][1] + rootMoves[0][1]],
      [roots[1][0] + rootMoves[1][0], roots[1][1] + rootMoves[1][1]], at(l, t, outer)]);
    if (fitted) [l, t] = fitted;
  }
  if (2 <= tuning.mode && roots) {
    // 形を保つ: 付け根の中点を動かさずに、回転・ゆるい縮小へ寄せる(付け根の残りの差は、下の fix で合わせる)
    let middle = [(roots[0][0] + roots[1][0]) / 2, (roots[0][1] + roots[1][1]) / 2];
    let kept = keepShape(l, tuning.keep, tuning.least), goal = at(l, t, middle);
    let s = [goal[0] - kept[0] * middle[0] - kept[1] * middle[1], goal[1] - kept[2] * middle[0] - kept[3] * middle[1]];
    // 奥の耳(付け根固定で縮む耳): いちばん外の点を、耳の場の位置に合わせる。縮めなかった分は顔の下へ入って隠れる。
    // 付け根は顔の下に隠れるので、縮む耳ほど付け根を合わせない(合わせると、付け根の近くが縮む)
    if (tuning.mode === 3) {
      hidden = tuning.far ?? Math.min(1, Math.max(0, (1 - (l[0] * l[3] - l[1] * l[2])) / 0.5));
      s[0] += (at(l, t, outer)[0] - at(kept, s, outer)[0]) * hidden * (tuning.depth ?? 1);
    }
    l = kept; t = s;
  }
  let fix = 1 <= tuning.mode && roots ? roots.map((root, i) => {
    let now = at(l, t, root);
    let keep = 1 - hidden * (1 - (tuning.lock ?? 0));
    return [(root[0] + rootMoves[i][0] - now[0]) * keep, (root[1] + rootMoves[i][1] - now[1]) * keep];
  }) : [];
  return { l: l, t: t, roots: roots, fix: fix, reach: size * 0.9, far: hidden };
}

// 3点 src を dst へ送る1次変換 [l(2×2), t]。一直線なら null
function affine3(src: number[][], dst: number[][]): [number[], number[]] {
  let ax = src[1][0] - src[0][0], ay = src[1][1] - src[0][1], bx = src[2][0] - src[0][0], by = src[2][1] - src[0][1];
  let det = ax * by - bx * ay;
  if (Math.abs(det) < 1e-6) return null;
  let l = [0, 0, 0, 0];
  for (let k = 0; k < 2; k++) {
    let d1 = dst[1][k] - dst[0][k], d2 = dst[2][k] - dst[0][k];
    l[k * 2] = (d1 * by - d2 * ay) / det;
    l[k * 2 + 1] = (ax * d2 - bx * d1) / det;
  }
  return [l, [dst[0][0] - l[0] * src[0][0] - l[1] * src[0][1], dst[0][1] - l[2] * src[0][0] - l[3] * src[0][1]]];
}

// 耳の点 (x, y) の変位。付け根の近くほど、付け根を顔に合わせる差を足す(付け根の線分で一致、reach で 0)
export function earMove(map: EarMap, x: number, y: number, out: number[]) {
  let { l, t } = map;
  out[0] = l[0] * x + l[1] * y + t[0] - x;
  out[1] = l[2] * x + l[3] * y + t[1] - y;
  if (!map.fix.length) return;
  let [a, b] = map.roots, dx = b[0] - a[0], dy = b[1] - a[1];
  let s = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
  let distance = Math.hypot(a[0] + dx * s - x, a[1] + dy * s - y);
  let r = Math.min(1, distance / map.reach), w = 1 - r * r * (3 - 2 * r);
  out[0] += w * (map.fix[0][0] * (1 - s) + map.fix[1][0] * s);
  out[1] += w * (map.fix[0][1] * (1 - s) + map.fix[1][1] * s);
}

// 1次変換 l(2×2)を、回転 × 伸び縮みに分け、伸び縮みを縦横同じ比率へ keep だけ寄せる。面積比が least より小さければ、同じ比率で広げる
export function keepShape(l: number[], keep: number, least: number): number[] {
  let det = l[0] * l[3] - l[1] * l[2];
  if (det <= 1e-9) return l.slice();
  let angle = Math.atan2(l[2] - l[1], l[0] + l[3]), c = Math.cos(angle), s = Math.sin(angle);
  // S = Rᵀ l(対称)
  let p = c * l[0] + s * l[2], q = c * l[1] + s * l[3], r = -s * l[1] + c * l[3];
  let mean = (p + r) / 2, half = Math.hypot((p - r) / 2, q), phi = Math.atan2(2 * q, p - r) / 2;
  let one = mean + half, two = Math.max(1e-6, mean - half), g = Math.sqrt(one * two);
  one = Math.pow(one, 1 - keep) * Math.pow(g, keep);
  two = Math.pow(two, 1 - keep) * Math.pow(g, keep);
  if (one * two < least) { let f = Math.sqrt(least / (one * two)); one *= f; two *= f; }
  let u = Math.cos(phi), v = Math.sin(phi);
  let sp = one * u * u + two * v * v, sq = (one - two) * u * v, sr = one * v * v + two * u * u;
  return [c * sp - s * sq, c * sq - s * sr, s * sp + c * sq, s * sq + c * sr];
}

// 区分線形: (x, y) を含む三角形の重心座標で、点の変位を混ぜる。外なら、いちばん近い外周の辺の上の値
function linear(field: Field, x: number, y: number, out: number[]) {
  let { xs, ys, moves } = field;
  if (!field.triangles.length) {
    let a = field.affine;
    out[0] = a[0] + a[1] * x + a[2] * y;
    out[1] = a[3] + a[4] * x + a[5] * y;
    return;
  }
  for (let [a, b, c] of field.triangles) {
    let det = (ys[b] - ys[c]) * (xs[a] - xs[c]) + (xs[c] - xs[b]) * (ys[a] - ys[c]);
    let u = ((ys[b] - ys[c]) * (x - xs[c]) + (xs[c] - xs[b]) * (y - ys[c])) / det;
    let v = ((ys[c] - ys[a]) * (x - xs[c]) + (xs[a] - xs[c]) * (y - ys[c])) / det;
    let w = 1 - u - v;
    if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
    out[0] = moves[a * 2] * u + moves[b * 2] * v + moves[c * 2] * w;
    out[1] = moves[a * 2 + 1] * u + moves[b * 2 + 1] * v + moves[c * 2 + 1] * w;
    return;
  }
  let best = Infinity;
  for (let [a, b] of field.edges) {
    let dx = xs[b] - xs[a], dy = ys[b] - ys[a];
    let t = Math.min(1, Math.max(0, ((x - xs[a]) * dx + (y - ys[a]) * dy) / (dx * dx + dy * dy)));
    let distance = Math.hypot(xs[a] + dx * t - x, ys[a] + dy * t - y);
    if (best <= distance) continue;
    best = distance;
    out[0] = moves[a * 2] * (1 - t) + moves[b * 2] * t;
    out[1] = moves[a * 2 + 1] * (1 - t) + moves[b * 2 + 1] * t;
  }
}

// 点が3つ以下の場の1次変換(3点なら全点に一致、2点以下は平行移動)
function fitAffine(field: Field): number[] {
  let { xs, ys, moves } = field, n = xs.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += moves[i * 2] / n; my += moves[i * 2 + 1] / n; }
  if (n < 3) return [mx, 0, 0, my, 0, 0];
  let det = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0]);
  if (Math.abs(det) < 1e-6) return [mx, 0, 0, my, 0, 0];
  let solve = (k: number) => {
    let d1 = moves[2 + k] - moves[k], d2 = moves[4 + k] - moves[k];
    let gx = (d1 * (ys[2] - ys[0]) - d2 * (ys[1] - ys[0])) / det, gy = ((xs[1] - xs[0]) * d2 - (xs[2] - xs[0]) * d1) / det;
    return [moves[k] - gx * xs[0] - gy * ys[0], gx, gy];
  };
  return [...solve(0), ...solve(1)];
}

// ドロネー分割(ボウヤー・ワトソン)。点は数十個までなので、素直に作る
export function delaunay(xs: Float64Array, ys: Float64Array): number[][] {
  let n = xs.length, minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  let size = Math.max(maxX - minX, maxY - minY) * 20 + 1, cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  let px = [...xs, cx - size, cx + size, cx], py = [...ys, cy - size, cy - size, cy + size];
  let triangles: number[][] = [[n, n + 1, n + 2]];
  let inside = ([a, b, c]: number[], x: number, y: number) => {
    let ax = px[a] - x, ay = py[a] - y, bx = px[b] - x, by = py[b] - y, qx = px[c] - x, qy = py[c] - y;
    let value = (ax * ax + ay * ay) * (bx * qy - qx * by) - (bx * bx + by * by) * (ax * qy - qx * ay) + (qx * qx + qy * qy) * (ax * by - bx * ay);
    let turn = (px[b] - px[a]) * (py[c] - py[a]) - (px[c] - px[a]) * (py[b] - py[a]);
    return 0 < turn ? 0 < value : value < 0;
  };
  for (let i = 0; i < n; i++) {
    let bad = triangles.filter(triangle => inside(triangle, xs[i], ys[i]));
    let count = new Map<string, number[]>();
    for (let [a, b, c] of bad) for (let edge of [[a, b], [b, c], [c, a]]) {
      let id = Math.min(...edge) + '/' + Math.max(...edge);
      if (count.has(id)) count.set(id, null); else count.set(id, edge);
    }
    triangles = triangles.filter(triangle => !bad.includes(triangle));
    for (let edge of count.values()) if (edge) triangles.push([edge[0], edge[1], i]);
  }
  return triangles.filter(triangle => triangle.every(index => index < n));
}

// 三角形の外周の辺
function hull(triangles: number[][]): number[][] {
  let count = new Map<string, number[]>();
  for (let [a, b, c] of triangles) for (let edge of [[a, b], [b, c], [c, a]]) {
    let id = Math.min(...edge) + '/' + Math.max(...edge);
    count.set(id, count.has(id) ? null : edge);
  }
  return [...count.values()].filter(edge => edge);
}

// 薄板スプラインの基底 r² log r(r は距離 ÷ 単位)
function kernel(r: number): number {
  return r < 1e-9 ? 0 : r * r * Math.log(r);
}

// 点の上で moves に一致する、薄板スプラインの係数。点が少ない(3つ以下)か一直線なら、1次変換に近いものになる
function solveSpline(xs: Float64Array, ys: Float64Array, length: number, moves: number[][]): Float64Array {
  let n = xs.length, size = n + 3, rows: number[][] = [];
  for (let i = 0; i < n; i++) {
    let row = new Array(size + 2).fill(0);
    for (let j = 0; j < n; j++) row[j] = kernel(Math.hypot(xs[i] - xs[j], ys[i] - ys[j]) / length) + (i === j ? 1e-9 : 0);
    row[n] = 1; row[n + 1] = xs[i] / length; row[n + 2] = ys[i] / length;
    row[size] = moves[i][0]; row[size + 1] = moves[i][1];
    rows.push(row);
  }
  for (let k = 0; k < 3; k++) {
    let row = new Array(size + 2).fill(0);
    for (let j = 0; j < n; j++) row[j] = k === 0 ? 1 : k === 1 ? xs[j] / length : ys[j] / length;
    // 点が足りず決まらない向きは、わずかに 0 へ寄せる
    row[n + k] = -1e-7;
    rows.push(row);
  }
  let solved = eliminate(rows, size);
  let out = new Float64Array(n * 2 + 6);
  for (let j = 0; j < n; j++) { out[j * 2] = solved[j][0]; out[j * 2 + 1] = solved[j][1]; }
  for (let k = 0; k < 3; k++) { out[n * 2 + k] = solved[n + k][0]; out[n * 2 + 3 + k] = solved[n + k][1]; }
  return out;
}

// 掃き出し法。rows は [係数 n 個, 右辺 2 個]
function eliminate(rows: number[][], n: number): number[][] {
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(rows[pivot][i]) < Math.abs(rows[j][i])) pivot = j;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    let top = rows[i][i] || 1e-12;
    for (let k = i; k < n + 2; k++) rows[i][k] /= top;
    for (let j = 0; j < n; j++) {
      if (j === i || !rows[j][i]) continue;
      let factor = rows[j][i];
      for (let k = i; k < n + 2; k++) rows[j][k] -= factor * rows[i][k];
    }
  }
  return rows.map(row => row.slice(n, n + 2));
}
