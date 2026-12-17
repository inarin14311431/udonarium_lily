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
}

// 行ごとの輪郭の端(絵の座標)から、頭の形を作る。端が測れなかった行は NaN。全部測れなければ楕円にする
export function makeHead(box: { x: number, y: number, w: number, h: number }, edges: { left: number[], right: number[] } = null): HeadShape {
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
  return { x: x, y: box.y + box.h * 0.55, top: box.y, height: Math.max(1, box.h), half: half, left: measure(edges?.left, -1), right: measure(edges?.right, 1) };
}

// 顔の上端 0 〜 顎 1 の高さごとの、中心線の奥行きと、輪郭の線の奥行き
const CENTER: [number, number][] = [[0, 0.38], [0.3, 0.54], [0.5, 0.52], [0.68, 0.58], [0.82, 0.6], [1, 0.52]];
const EDGE: [number, number][] = [[0, 0], [0.4, 0.02], [0.55, 0], [0.7, 0.07], [0.82, 0.14], [0.92, 0.32], [1, 0.48]];
const ROUND = 2.2; // 面の丸み。大きいほど正面が平らで、端で急に回り込む

// 顔の面の奥行き。x, y は絵の座標
export function faceDepth(head: HeadShape, x: number, y: number): number {
  let v = Math.min(1, Math.max(0, (y - head.top) / head.height));
  let row = v * ROWS, i = Math.min(ROWS - 1, Math.floor(row));
  let side = x < head.x ? head.left : head.right;
  let width = side[i] + (side[i + 1] - side[i]) * (row - i);
  let u = Math.min(1, Math.abs(x - head.x) / head.half / width);
  let edge = curve(EDGE, v);
  // 高低差を幅に合わせて抑え、回したときに面が裏返らないようにする
  let rise = Math.min(curve(CENTER, v) - edge, 0.65 * width);
  return edge + rise * (1 - Math.pow(u, ROUND));
}

// 髪がのる頭蓋の面の奥行き。顔より一回り大きい、なめらかな丸み
export function skullDepth(head: HeadShape, x: number, y: number): number {
  let nx = Math.min(1, Math.abs(x - head.x) / head.half / 1.3);
  let ny = Math.min(1, Math.abs((y - head.y) / head.half + 0.6) / 2.4);
  return 0.6 * (1 - Math.pow(nx, ROUND)) * (1 - Math.pow(ny, ROUND));
}

const DISTANCE = 11; // 見る人までの距離。小さいほど遠近が強い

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
