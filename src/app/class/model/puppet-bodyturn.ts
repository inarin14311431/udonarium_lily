// 体を回した絵と、正面の絵をつなぐ対応点(E30)。three.js もブラウザも使わない純粋な計算。
//
// ■ データ(JSON。manifest のいちばん外側の "body_turn"、または単独のファイル。format は "p2d-body-turn")
//   {
//     "format": "p2d-body-turn", "version": 1, "canvas": [2048, 2048], "turn_degrees": 12,
//     "points": [ { "id": "rose", "at": [1037, 1010], "turn_R": [1062, 1012], "turn_L": [1012, 1012] }, … ]
//   }
//   at: 正面の絵での位置 / turn_R・turn_L: 右回し・左回し(体の前面が向かって右・左へ回る)の絵での、同じ場所の位置。
//   座標は PSD の画素(左上が原点、x は右、y は下)。turn_R と turn_L は、片方だけでもよい。
// ■ 使い方: 正面の絵を、点に合わせて回した形へ動かす(順の場)と、回した絵を、点に合わせて正面の形へ動かす(逆の場)。
//   回した量 a(0〜1)で、正面の絵は a の分だけ、回した絵は 1 − a の分だけ動かし、重ねて混ぜる。
// ■ 点と点の間: 逆距離の重み付き平均(シェパード法)。点の上では、指定の位置に合う。点から離れるほど弱まり、遠くでは 0 になる。

export type TurnDirection = 'R' | 'L';

export interface BodyTurnPoint { id: string; at: [number, number]; turn_R?: [number, number]; turn_L?: [number, number]; }
export interface BodyTurnData {
  format: 'p2d-body-turn';
  version: 1;
  canvas: [number, number];
  degrees: number; // 回した絵の角度(度)
  points: BodyTurnPoint[];
}

const MAX_SHIFT = 400; // 1 点の動きの上限(PSD の画素)
const NEAR = 80, SPAN = 350; // 点から NEAR まではそのまま、NEAR + SPAN で 0
const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const pair = (value: any): [number, number] | null => Array.isArray(value) && value.length === 2 && value.every(item => typeof item === 'number' && Number.isFinite(item)) ? [value[0], value[1]] : null;

export function parseBodyTurn(source: any): { data: BodyTurnData | null, warnings: string[] } {
  let warnings: string[] = [];
  if (!source || typeof source !== 'object' || source.format !== 'p2d-body-turn') return { data: null, warnings: ['体の回転の対応点は、format が p2d-body-turn のものだけ使えます'] };
  if (source.version !== 1) return { data: null, warnings: [`体の回転の対応点の version ${source.version} は、使えません`] };
  let canvas = pair(source.canvas);
  if (!canvas || canvas[0] <= 0 || canvas[1] <= 0) return { data: null, warnings: ['体の回転の対応点の canvas が正しくありません'] };
  let degrees = Number(source.turn_degrees);
  if (!(0 < degrees && degrees <= 30)) { warnings.push('turn_degrees が正しくないので、12 度とみなします'); degrees = 12; }
  let points: BodyTurnPoint[] = [], seen = new Set<string>();
  for (let item of Array.isArray(source.points) ? source.points : []) {
    let id = typeof item?.id === 'string' ? item.id : '', at = pair(item?.at), right = pair(item?.turn_R), left = pair(item?.turn_L);
    if (!id || !at || seen.has(id)) { warnings.push(`対応点 ${id || '(名前なし)'} は、名前か位置が正しくない(または重なっている)ので使いません`); continue; }
    if (!right && !left) { warnings.push(`対応点 ${id} は、turn_R も turn_L も無いので使いません`); continue; }
    let far = [right, left].some(to => to && Math.hypot(to[0] - at[0], to[1] - at[1]) > MAX_SHIFT);
    if (far) { warnings.push(`対応点 ${id} は、動きが ${MAX_SHIFT}px を超えるので使いません`); continue; }
    seen.add(id);
    points.push({ id: id, at: at, ...(right ? { turn_R: right } : {}), ...(left ? { turn_L: left } : {}) });
  }
  if (points.length < 3) return { data: null, warnings: [...warnings, '使える対応点が 3 つ未満なので、体の回転の絵は使いません'] };
  return { data: { format: 'p2d-body-turn', version: 1, canvas: canvas, degrees: degrees, points: points }, warnings };
}

export class BodyTurnField {
  readonly degrees: number;
  // 順: at → turn、逆: turn → at。点ごとに [出発の位置, 動き]
  private sets: { [key: string]: { from: [number, number], move: [number, number] }[] } = {};

  // scale: 描く絵の大きさ / data.canvas
  constructor(data: BodyTurnData, private scale = 1) {
    this.degrees = data.degrees;
    for (let direction of ['R', 'L'] as TurnDirection[]) {
      let key = 'turn_' + direction as 'turn_R' | 'turn_L';
      let list = data.points.filter(point => point[key]);
      if (list.length < 3) continue;
      this.sets[direction + '+'] = list.map(point => ({ from: [point.at[0] * scale, point.at[1] * scale], move: [(point[key][0] - point.at[0]) * scale, (point[key][1] - point.at[1]) * scale] }));
      this.sets[direction + '-'] = list.map(point => ({ from: [point[key][0] * scale, point[key][1] * scale], move: [(point.at[0] - point[key][0]) * scale, (point.at[1] - point[key][1]) * scale] }));
    }
  }

  has(direction: TurnDirection): boolean { return !!this.sets[direction + '+']; }

  // (x, y) の動き(絵の座標)を out へ足す。forward: 正面の絵を回した形へ(true)、回した絵を正面の形へ(false)。amount は動かす割合(0〜1)
  add(direction: TurnDirection, forward: boolean, x: number, y: number, amount: number, out: number[]) {
    let set = this.sets[direction + (forward ? '+' : '-')];
    if (!set || !(0 < amount)) return;
    let weight = 0, dx = 0, dy = 0, near = Infinity;
    for (let point of set) {
      let distance = Math.hypot(x - point.from[0], y - point.from[1]) / this.scale;
      near = Math.min(near, distance);
      let w = 1 / (distance * distance + 1);
      weight += w;
      dx += w * point.move[0];
      dy += w * point.move[1];
    }
    let fade = 1 - smooth((near - NEAR) / SPAN);
    if (!(0 < weight) || !(0 < fade)) return;
    out[0] += amount * fade * dx / weight;
    out[1] += amount * fade * dy / weight;
  }
}

// 体のひねり(度。正は向かって右)から、回した絵を使う向きと量(0〜1)
export function turnAmount(twist: number, degrees: number): { direction: TurnDirection, amount: number } {
  if (!Number.isFinite(twist) || !(0 < degrees)) return { direction: 'R', amount: 0 };
  return { direction: 0 < twist ? 'R' : 'L', amount: Math.min(1, Math.abs(twist) / degrees) };
}

// 回した絵を混ぜる濃さ。ひねりが小さい間は、正面の絵だけ(約 1/3 から混ざり始め、2/3 で全部)
export function turnStrength(amount: number): number { return smooth((amount - 1 / 3) / (1 / 3)); }
