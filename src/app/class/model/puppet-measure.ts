// 動きの測定(E25)の計算。体の目印の点の軌跡(元絵の座標)から、動いた範囲・小刻みな震え・「ひねり」か「横揺れ」かを数字にする。
// 単位は、顔の幅に対する百分率(%)。描画やブラウザには触れない純粋な計算(試験ページの測定と、テストで使う)。

export interface Tracks { unit: number; x: { [name: string]: number[] }; y: { [name: string]: number[] }; }
export interface PointStat { name: string; rangeX: number; rangeY: number; tremorX: number; tremorY: number; }
export interface MoveStat { points: PointStat[]; shoulder: number; shoulderTremor: number; center: number; outline: number; sway: number; }

export const TREMOR_SPAN = 7; // 震えを測るときの、ならす幅(コマ数。1/60 秒で約 0.12 秒)

export function rangeOf(values: number[]): number {
  if (!values.length) return 0;
  return Math.max(...values) - Math.min(...values);
}

// 小刻みな震え: 各コマの値と、前後 span コマの平均との差の二乗平均の平方根。なだらかな動きでは 0 に近く、コマごとの細かい出入りで大きくなる
export function tremorOf(values: number[], span = TREMOR_SPAN): number {
  let half = Math.floor(span / 2), sum = 0, count = 0;
  for (let i = half; i < values.length - half; i++) {
    let mean = 0;
    for (let k = -half; k <= half; k++) mean += values[i + k];
    mean /= span;
    sum += (values[i] - mean) ** 2;
    count++;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

// 基準の位置(止まっているときの平均)からの差を、顔の幅に対する % にする
export function relative(values: number[], base: number, unit: number): number[] {
  return values.map(value => (value - base) / Math.max(1e-6, unit) * 100);
}

export function summarize(tracks: Tracks, from = 0, to = Infinity): MoveStat {
  let cut = (values: number[]) => values.slice(from, to);
  let points = Object.keys(tracks.x).map(name => ({
    name: name,
    rangeX: rangeOf(cut(tracks.x[name])), rangeY: rangeOf(cut(tracks.y[name])),
    tremorX: tremorOf(cut(tracks.x[name])), tremorY: tremorOf(cut(tracks.y[name])),
  }));
  let get = (name: string) => points.find(point => point.name === name);
  let shoulders = ['shoulderL', 'shoulderR'].map(get).filter(Boolean);
  let shoulder = Math.max(0, ...shoulders.map(point => Math.max(point.rangeX, point.rangeY)));
  let shoulderTremor = Math.max(0, ...shoulders.map(point => Math.max(point.tremorX, point.tremorY)));
  let center = get('chestC')?.rangeX || 0;
  let edges = ['chestL', 'chestR'].map(get).filter(Boolean); // 輪郭: 胸の高さの、体の左右の端
  let outline = edges.length ? edges.reduce((sum, point) => sum + point.rangeX, 0) / edges.length : 0;
  // ひねりは中心の線だけが動き(輪郭はあまり動かない)、横揺れは輪郭ごと動く。輪郭 ÷ 中心: 0 に近いほどひねり、1 に近いほど横揺れ
  return { points: points, shoulder: shoulder, shoulderTremor: shoulderTremor, center: center, outline: outline, sway: center > 0.05 ? outline / center : 0 };
}
