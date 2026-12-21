// 体を回した絵と、正面の絵をつなぐ対応点(E30、E31 で複数の段階に拡げた)。three.js もブラウザも使わない純粋な計算。
//
// ■ データ(JSON。manifest のいちばん外側の "body_turn"、または単独のファイル。format は "p2d-body-turn")
//   version 2(段階つき):
//   {
//     "format": "p2d-body-turn", "version": 2, "canvas": [2048, 2048], "stages": [12, 24, 36, 48],
//     "points": [ { "id": "rose", "at": [1037, 1010],
//                   "turn_R": { "12": [1062, 1012], "24": [1080, 1015], "36": [1095, 1018], "48": null },
//                   "turn_L": { "12": [1012, 1012], ... } }, … ]
//   }
//   version 1(12°の1段階だけ): "turn_degrees": 12、点は "turn_R": [x, y]、"turn_L": [x, y]。1 段階の version 2 と同じに読む。
//   at: 正面の絵での位置 / turn_R・turn_L: 右回し・左回し(体の前面が向かって右・左へ回る)の各段階の絵での、同じ場所の位置。
//   null: その段階では隠れて見えない(それ以降の段階も見えない)。turn_R と turn_L は、片方だけでもよい。
//   座標は PSD の画素(左上が原点、x は右、y は下)。
// ■ 使い方: 段階 a の絵を、点に合わせて段階 b の形へ動かす(a → b の場)。正面は 0 度の段階。
//   a と b の間の量(0〜1)で、a の絵は量の分、b の絵は 1 − 量の分だけ動かし、重ねて混ぜる。
// ■ 点と点の間: 逆距離の重み付き平均(シェパード法)。点の上では、指定の位置に合う。点から離れるほど弱まり、遠くでは 0 になる。
//   a と b の両方で見えている点だけを使う(使える点が 3 つ未満の組は、動かさない)。

export type TurnDirection = 'R' | 'L';

export type StagePositions = { [stage: string]: [number, number] | null };
export interface BodyTurnPoint { id: string; at: [number, number]; turn_R?: StagePositions; turn_L?: StagePositions; }
export interface BodyTurnData {
  format: 'p2d-body-turn';
  version: 2;
  canvas: [number, number];
  stages: number[]; // 回した絵の角度(度)。小さい順。正面(0)は含まない
  points: BodyTurnPoint[];
}

const MAX_SHIFT = 400; // 隣り合う段階の間の、1 点の動きの上限(PSD の画素)
const MAX_STAGES = 8, MAX_DEGREES = 120;
const NEAR = 80, SPAN = 350; // 点から NEAR まではそのまま、NEAR + SPAN で 0
const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const pair = (value: any): [number, number] | null => Array.isArray(value) && value.length === 2 && value.every(item => typeof item === 'number' && Number.isFinite(item)) ? [value[0], value[1]] : null;

export function parseBodyTurn(source: any): { data: BodyTurnData | null, warnings: string[] } {
  let warnings: string[] = [];
  if (!source || typeof source !== 'object' || source.format !== 'p2d-body-turn') return { data: null, warnings: ['体の回転の対応点は、format が p2d-body-turn のものだけ使えます'] };
  if (source.version !== 1 && source.version !== 2) return { data: null, warnings: [`体の回転の対応点の version ${source.version} は、使えません`] };
  let canvas = pair(source.canvas);
  if (!canvas || canvas[0] <= 0 || canvas[1] <= 0) return { data: null, warnings: ['体の回転の対応点の canvas が正しくありません'] };
  let stages: number[];
  if (source.version === 1) {
    let degrees = Number(source.turn_degrees);
    if (!(0 < degrees && degrees <= 30)) { warnings.push('turn_degrees が正しくないので、12 度とみなします'); degrees = 12; }
    stages = [degrees];
  } else {
    stages = Array.isArray(source.stages) ? source.stages.map(Number) : [];
    if (!stages.length || stages.length > MAX_STAGES || stages.some((value, index) => !(0 < value && value <= MAX_DEGREES) || (0 < index && value <= stages[index - 1]))) {
      return { data: null, warnings: [`stages は、0 より大きく ${MAX_DEGREES} 以下の、小さい順の数を ${MAX_STAGES} 個までで書いてください`] };
    }
  }
  // 1 方向の各段階の位置を読む。無い・壊れた段階は null。いったん隠れたら、それ以降も隠れる
  let read = (value: any, id: string): StagePositions | null => {
    if (value === undefined || value === null) return null;
    let result: StagePositions = {}, hidden = false, any = false;
    if (source.version === 1) {
      let one = pair(value);
      if (!one) return null;
      result[String(stages[0])] = one;
      return result;
    }
    if (typeof value !== 'object' || Array.isArray(value)) { warnings.push(`対応点 ${id} の向きの書き方が正しくないので、その向きは使いません`); return null; }
    for (let stage of stages) {
      let position = hidden ? null : pair(value[String(stage)]);
      if (!position) hidden = true;
      result[String(stage)] = position;
      any = any || !!position;
    }
    return any ? result : null;
  };
  let points: BodyTurnPoint[] = [], seen = new Set<string>();
  for (let item of Array.isArray(source.points) ? source.points : []) {
    let id = typeof item?.id === 'string' ? item.id : '', at = pair(item?.at);
    if (!id || !at || seen.has(id)) { warnings.push(`対応点 ${id || '(名前なし)'} は、名前か位置が正しくない(または重なっている)ので使いません`); continue; }
    let right = read(item.turn_R, id), left = read(item.turn_L, id);
    if (!right && !left) { warnings.push(`対応点 ${id} は、turn_R も turn_L も無いので使いません`); continue; }
    let far = [right, left].some(positions => {
      if (!positions) return false;
      let last = at;
      for (let stage of stages) {
        let position = positions[String(stage)];
        if (!position) break;
        if (Math.hypot(position[0] - last[0], position[1] - last[1]) > MAX_SHIFT) return true;
        last = position;
      }
      return false;
    });
    if (far) { warnings.push(`対応点 ${id} は、段階の間の動きが ${MAX_SHIFT}px を超えるので使いません`); continue; }
    seen.add(id);
    points.push({ id: id, at: at, ...(right ? { turn_R: right } : {}), ...(left ? { turn_L: left } : {}) });
  }
  if (points.length < 3) return { data: null, warnings: [...warnings, '使える対応点が 3 つ未満なので、体の回転の絵は使いません'] };
  return { data: { format: 'p2d-body-turn', version: 2, canvas: canvas, stages: stages, points: points }, warnings };
}

export class BodyTurnField {
  readonly stages: number[];
  private sets: { [key: string]: { from: [number, number], move: [number, number] }[] } = {};
  private usable: { [direction: string]: number[] } = {};

  // scale: 描く絵の大きさ / data.canvas
  constructor(private data: BodyTurnData, private scale = 1) {
    this.stages = data.stages;
    for (let direction of ['R', 'L'] as TurnDirection[]) {
      // 正面との間で、見えている点が 3 つ以上ある段階だけ使える
      this.usable[direction] = data.stages.filter(stage => this.points(direction, 0, stage).length >= 3);
    }
  }

  // その向きで使える段階(小さい順。正面は含まない)
  stagesOf(direction: TurnDirection): number[] { return this.usable[direction] || []; }
  has(direction: TurnDirection): boolean { return 0 < this.stagesOf(direction).length; }
  highest(direction: TurnDirection): number { let list = this.stagesOf(direction); return list.length ? list[list.length - 1] : 0; }

  private position(point: BodyTurnPoint, direction: TurnDirection, stage: number): [number, number] | null {
    if (stage === 0) return point.at;
    return point[direction === 'R' ? 'turn_R' : 'turn_L']?.[String(stage)] ?? null;
  }

  private points(direction: TurnDirection, from: number, to: number) {
    let key = `${direction}:${from}:${to}`;
    if (this.sets[key]) return this.sets[key];
    let list: { from: [number, number], move: [number, number] }[] = [];
    for (let point of this.data.points) {
      let a = this.position(point, direction, from), b = this.position(point, direction, to);
      if (a && b) list.push({ from: [a[0] * this.scale, a[1] * this.scale], move: [(b[0] - a[0]) * this.scale, (b[1] - a[1]) * this.scale] });
    }
    return this.sets[key] = list;
  }

  // 段階 from の絵の (x, y) を、段階 to の形へ動かす分(絵の座標)を、amount(0〜1)の割合で out へ足す。from・to は 0(正面)か、データの段階
  add(direction: TurnDirection, from: number, to: number, x: number, y: number, amount: number, out: number[]) {
    if (from === to || !(0 < amount)) return;
    let set = this.points(direction, from, to);
    if (set.length < 3) return;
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

// 回した絵を混ぜる濃さ。量が小さい間は、元の絵だけ(中間 0.5 を中心に、幅 width の間だけ混ざる。標準は 1/3 で、約 1/3 から混ざり始め、2/3 で全部)。
// 幅を狭くすると、二つの絵が重なって見える(二重像)時間が短くなり、そのかわり切り替わりが急になる(E33)
export function turnStrength(amount: number, width = 1 / 3): number { let w = Math.min(0.9, Math.max(0.02, width)); return smooth((amount - (0.5 - w / 2)) / w); }

// ひねり(度、絶対値)に対して、使う絵の組を決める。arts は、絵の角度の小さい順(正面の 0 を含む)。
// from: いま下に描く絵の角度、to: その次の角度(無ければ undefined)、amount: from から to への進み具合(0〜1)
export function turnBracket(twist: number, arts: number[]): { from: number, to: number | undefined, amount: number } {
  let s = Math.abs(twist);
  let index = 0;
  while (index + 1 < arts.length && arts[index + 1] <= s) index++;
  let from = arts[index], to = arts[index + 1];
  return { from: from, to: to, amount: to === undefined ? 0 : Math.min(1, Math.max(0, (s - from) / (to - from))) };
}
