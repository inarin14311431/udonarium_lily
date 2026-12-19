// 顔の特徴を持たない汎用の頭の立体。2Dの絵の各点に「奥行き」を与え、頭を回したときの移動先を求める。
// ・輪郭の幅は、顔の絵の左右の端を行ごとに測って使う(キャラクターごとの数値は持たない)
// ・輪郭の線は横が奥、顎の先は手前にある。だから横を向くと顎が輪郭より大きく動き、輪郭の形が変わる
// ・近いものほど大きく見える弱い遠近も掛ける
// three.js もブラウザも使わない純粋な計算。長さはすべて「顔の幅の半分」を 1 とする。

const ROWS = 48;

export interface HeadShape {
  x: number;       // 顔の中心線
  y: number;       // 回転の中心の高さ
  top: number;     // 顔の絵の上端と高さ
  height: number;
  half: number;    // 顔の幅の半分(これを 1 とする)
  left: Float32Array;  // 行ごとの、中心線から左右の輪郭までの幅
  right: Float32Array;
  face: DepthField;    // 顔の面の奥行き(立体の強さを掛け、傾きを抑えたもの)
  skull: DepthField;   // 頭蓋の面の奥行き
}

// 奥行きを格子で持つ。間は線形に補い、外側は端の値をそのまま使う
export interface DepthField { x: number; y: number; w: number; h: number; columns: number; rows: number; values: Float32Array; }

export interface HeadOptions {
  relief?: number; // 立体の強さ(1 が標準)
  yaw?: number;    // 回す最大の角度(ラジアン)。この角度まで面が裏返らないように傾きを抑える
  pitch?: number;
}

// いちばん大きく回したときに、面の面積が正面のこの割合より小さくならないようにする目安(遠近と格子の誤差で、実際は少し下回る)
export const MIN_AREA = 0.22;

// 面の傾きの上限。傾き g の面を角度 θ だけ回すと、見える面積は cosθ - g・sinθ 倍になる(0 以下で裏返る)
export function slopeLimit(yaw: number, pitch: number): number {
  let cos = Math.cos(yaw) * Math.cos(pitch);
  return Math.max(0.1, (cos - MIN_AREA) / Math.max(0.05, Math.sqrt(1 - cos * cos)));
}

// 行ごとの輪郭の端(絵の座標)から、頭の形を作る。端が測れなかった行は NaN。全部測れなければ楕円にする
export function makeHead(box: { x: number, y: number, w: number, h: number }, edges: { left: number[], right: number[] } = null,
  options: HeadOptions = {}): HeadShape {
  let half = Math.max(1, box.w / 2);
  let x = box.x + box.w / 2;
  let measure = (values: number[], sign: number) => {
    let widths = new Float32Array(ROWS + 1);
    for (let i = 0; i <= ROWS; i++) {
      let t = i / ROWS * 2 - 1;
      let edge = values?.length ? values[Math.min(values.length - 1, Math.round(i / ROWS * (values.length - 1)))] : NaN;
      widths[i] = Number.isFinite(edge) ? (edge - x) * sign / half : Math.sqrt(Math.max(0, 1 - t * t));
    }
    // 髪や耳の欠けによるでこぼこを均す。細すぎる行は、傾きが急になりすぎないよう下限を置く
    return widths.map((_, i) => {
      let total = 0, count = 0;
      for (let j = Math.max(0, i - 3); j <= Math.min(ROWS, i + 3); j++, count++) total += widths[j];
      return Math.max(0.3, total / count);
    });
  };
  let head: HeadShape = {
    x: x, y: box.y + box.h * 0.55, top: box.y, height: Math.max(1, box.h), half: half,
    left: measure(edges?.left, -1), right: measure(edges?.right, 1), face: null, skull: null,
  };
  let relief = options.relief ?? 1, limit = slopeLimit(options.yaw ?? 0.49, options.pitch ?? 0.245);
  head.face = makeField(head, box.x - half * 0.3, box.y - half * 0.3, box.w + half * 0.6, box.h + half * 0.6, 52, 72,
    (px, py) => rawFace(head, px, py) * relief, limit);
  head.skull = makeField(head, x - half * 2.6, head.y - half * 3.6, half * 5.2, half * 6.4, 52, 64,
    (px, py) => rawSkull(head, px, py) * relief, limit);
  return head;
}

// 面を格子に写し、傾きが limit を超える所だけ、高い側を削ってなだらかにする。なだらかな所の高さは変わらない
function makeField(head: HeadShape, x: number, y: number, w: number, h: number, columns: number, rows: number,
  depth: (x: number, y: number) => number, limit: number): DepthField {
  let stride = columns + 1, values = new Float32Array(stride * (rows + 1));
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) values[row * stride + column] = depth(x + w * column / columns, y + h * row / rows);
  }
  let dx = w / columns / head.half * limit, dy = h / rows / head.half * limit, diagonal = Math.hypot(dx, dy);
  let lower = (i: number, column: number, row: number, step: number) => {
    let reach = (c: number, r: number, cost: number) => {
      if (0 <= c && c <= columns && 0 <= r && r <= rows) values[i] = Math.min(values[i], values[r * stride + c] + cost);
    };
    reach(column - step, row, dx); reach(column, row - step, dy);
    reach(column - step, row - step, diagonal); reach(column + step, row - step, diagonal);
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) lower(row * stride + column, column, row, 1);
    for (let row = rows; 0 <= row; row--) for (let column = columns; 0 <= column; column--) lower(row * stride + column, column, row, -1);
  }
  // 削った境目の角を丸める(なだらかさの上限は保たれる)
  for (let pass = 0; pass < 2; pass++) {
    let from = values.slice();
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        let total = 0;
        for (let r = -1; r <= 1; r++) {
          for (let c = -1; c <= 1; c++) {
            let yy = Math.min(rows, Math.max(0, row + r)), xx = Math.min(columns, Math.max(0, column + c));
            total += from[yy * stride + xx] * (r ? 1 : 2) * (c ? 1 : 2);
          }
        }
        values[row * stride + column] = total / 16;
      }
    }
  }
  return { x: x, y: y, w: w, h: h, columns: columns, rows: rows, values: values };
}

// 既にある格子 like と同じ範囲・細かさで、別の面を作る(傾きの上限も同じ決め方)。キャラクター固有の面(puppet-depth.ts)に使う
export function limitField(head: HeadShape, like: DepthField, depth: (x: number, y: number) => number, yaw: number, pitch: number): DepthField {
  return makeField(head, like.x, like.y, like.w, like.h, like.columns, like.rows, depth, slopeLimit(yaw, pitch));
}

export function sampleField(field: DepthField, x: number, y: number): number { return sample(field, x, y); }

function sample(field: DepthField, x: number, y: number): number {
  let column = Math.min(field.columns, Math.max(0, (x - field.x) / field.w * field.columns));
  let row = Math.min(field.rows, Math.max(0, (y - field.y) / field.h * field.rows));
  let c = Math.min(field.columns - 1, Math.floor(column)), r = Math.min(field.rows - 1, Math.floor(row));
  let s = column - c, t = row - r, i = r * (field.columns + 1) + c, v = field.values, below = i + field.columns + 1;
  return (v[i] * (1 - s) + v[i + 1] * s) * (1 - t) + (v[below] * (1 - s) + v[below + 1] * s) * t;
}

// 顔の面・頭蓋の面の奥行き(立体の強さを掛けた値)。x, y は絵の座標
export function faceDepth(head: HeadShape, x: number, y: number): number { return sample(head.face, x, y); }
export function skullDepth(head: HeadShape, x: number, y: number): number { return sample(head.skull, x, y); }

// 顔の上端 0 〜 顎 1 の高さごとの、中心線の奥行きと、輪郭の線の奥行き
const CENTER: [number, number][] = [[0, 0.38], [0.3, 0.54], [0.5, 0.52], [0.68, 0.58], [0.82, 0.6], [1, 0.52]];
const EDGE: [number, number][] = [[0, 0], [0.4, 0.02], [0.55, 0], [0.7, 0.07], [0.82, 0.14], [0.92, 0.32], [1, 0.48]];
const ROUND = 2.2; // 面の丸み。大きいほど正面が平らで、端で急に回り込む

function rawFace(head: HeadShape, x: number, y: number): number {
  let v = Math.min(1, Math.max(0, (y - head.top) / head.height));
  let row = v * ROWS, i = Math.min(ROWS - 1, Math.floor(row));
  let side = x < head.x ? head.left : head.right;
  let width = side[i] + (side[i + 1] - side[i]) * (row - i);
  let u = Math.min(1, Math.abs(x - head.x) / head.half / width);
  let edge = curve(EDGE, v);
  let rise = curve(CENTER, v) - edge;
  return edge + rise * (1 - Math.pow(u, ROUND));
}

// 髪がのる頭蓋の面の奥行き。顔より一回り大きい、なめらかな丸み
function rawSkull(head: HeadShape, x: number, y: number): number {
  let nx = Math.min(1, Math.abs(x - head.x) / head.half / 1.3);
  let ny = Math.min(1, Math.abs((y - head.y) / head.half + 0.6) / 2.4);
  return 0.6 * (1 - Math.pow(nx, ROUND)) * (1 - Math.pow(ny, ROUND));
}

export const DISTANCE = 11; // 見る人までの距離。小さいほど遠近が強い

// 頭を yaw(正は向かって右)・pitch(正は下)だけ回したときの、点の移動先。回さなければ元の位置のまま
export function turn(head: HeadShape, x: number, y: number, z: number, yaw: number, pitch: number, out: number[]) {
  let px = (x - head.x) / head.half, py = (y - head.y) / head.half;
  let x1 = px * Math.cos(yaw) + z * Math.sin(yaw);
  let z1 = z * Math.cos(yaw) - px * Math.sin(yaw);
  let y1 = py * Math.cos(pitch) + z1 * Math.sin(pitch);
  let z2 = z1 * Math.cos(pitch) - py * Math.sin(pitch);
  let scale = (DISTANCE - z) / (DISTANCE - z2);
  out[0] = head.x + x1 * scale * head.half;
  out[1] = head.y + y1 * scale * head.half;
}

function curve(points: [number, number][], t: number): number {
  for (let i = 1; i < points.length; i++) {
    if (points[i][0] < t) continue;
    let [a, from] = points[i - 1], [b, to] = points[i];
    let s = (t - a) / (b - a);
    return from + (to - from) * s * s * (3 - 2 * s);
  }
  return points[points.length - 1][1];
}

// 動かす範囲の制限。範囲の from(既定は6割)までは元のまま動かし、そこから先は少しずつ動きを小さくして、limit で急に止まらないようにする。
// limit が max(立体を作った最大の角度)以上なら、制限なし
export function softLimit(angle: number, limit: number, max: number, from = 0.6): number {
  let size = Math.abs(angle);
  if (max <= limit) return Math.sign(angle) * Math.min(size, max);
  let knee = limit * Math.min(0.95, Math.max(0, from));
  if (size <= knee || limit <= 0) return limit <= 0 ? 0 : angle;
  return Math.sign(angle) * (knee + (limit - knee) * Math.tanh((size - knee) / (limit - knee)));
}
