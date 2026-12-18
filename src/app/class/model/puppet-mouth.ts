// 描き込み済みの口の差分(mouth__closed、mouth__a など)を、切り替えずに連続してつなぐための計算。
// three.js もブラウザも使わない純粋な計算だけを置く。描画は puppet-renderer.ts(drawMouthMix)。
//
// ■ 考え方
//   差分の1枚ずつを「形の見本(キーフォーム)」とみなす。口の端から端までを COLUMNS 個の列に分け、列ごとに次の高さを絵から読み取る。
//     top(上の輪郭線の外側) / rimTop(その線の太さ) / teeth(上の歯の下端まで) / tongue(舌の上端まで) / lower(下の歯の厚み) / rimBottom / bottom
//   見本どうしの中間の形は、この高さを混ぜて作る。絵は、それぞれの見本の絵を中間の形に合わせて変形してから混ぜるので、輪郭・歯・舌が重なり、二重にならない。
// ■ 遮蔽
//   奥(口内・舌・下の歯)と手前(上の歯)の2枚の網目に分ける。奥のものは下の輪郭線に付いて動き、上へ出た分は上唇に隠れる。
//   上の歯は上の輪郭線に付いたまま長さを変えず、はみ出した分は下唇に隠れる。だから口を閉じても、歯が縮んだり透けたりしない。
// ■ 自動で読めない絵は、manifest の mouth(MouthHint)で補う。

export const COLUMNS = 72;
const ROWS = 10; // 奥の網目の、列ごとの点の数
const FANG = 16;  // 牙を置く列(左右対称)
export const MAX_BLEND = 4; // 同時に混ぜる絵の数

type Points = [number, number][];
// 差分ごとの指定(どれも省略でき、省略した項目は絵から読み取る)。座標は PSD の座標
export interface MouthHint {
  open?: number;             // 口の開き(0〜1)のどこに当たる絵か。closed / slight_open / half_open / a / wide_open のような、開きの順に並ぶ差分で使う
  form?: number;             // 口角の向き(-1: への字 〜 1: 笑顔)。閉じた口の、表情用の差分で使う
  corners?: Points;          // 左右の口角 [[x, y], [x, y]]
  upper?: Points;            // 上の輪郭線の外側
  lower?: Points;            // 下の輪郭線の外側
  teeth_upper?: Points | false; // 上の歯の下端。false は、歯として扱わない
  teeth_lower?: Points | false; // 下の歯の上端
  tongue?: Points | false;      // 舌の上端
}

export interface MouthKey {
  name: string;
  x: number; y: number; w: number; h: number; // 絵の置き場所
  open: number;    // 口の開きの順に並ぶ差分なら、その位置(0〜1)。それ以外は null
  form: number;
  xs: Float32Array; // 列ごとの x(両端が口角)。牙のある絵では、牙が決まった列に来るように割り振る
  top: Float32Array; bottom: Float32Array;
  rimTop: Float32Array; rimBottom: Float32Array;
  teeth: Float32Array;  // top から、上の歯の下端までの長さ(0 は歯なし)
  lower: Float32Array;  // 下の歯の厚み
  tongue: Float32Array; // 舌の高さ
  hollow: boolean;      // 口の中が見えている絵か
  gap: number;          // いちばん開いた所の高さ
}

export interface Picture { width: number; height: number; data: ArrayLike<number>; }

// 開きの順に並ぶ差分の名前と、母音の差分の名前
export const PATH_NAMES = ['closed', 'slight_open', 'half_open', 'a', 'wide_open'];
export const VOWEL_NAMES: { [variant: string]: string } = { i: 'ih', u: 'ou', e: 'ee', o: 'oh' };
const FORM_NAMES: { [variant: string]: number } = { smile: 1, sad: -1, frown: -1 };

// ---- 絵から形を読み取る ----

export function inspectMouth(name: string, picture: Picture, at: { x: number, y: number }, unit: number, hint: MouthHint = {}): MouthKey {
  let { width, height, data } = picture;
  let light = (i: number) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  // 輪郭線とみなす明るさ。線の外側に残った薄い肌色は、輪郭に含めない
  let bright: number[] = [];
  for (let i = 0; i < width * height * 4; i += 16) if (200 <= data[i + 3]) bright.push(light(i));
  if (!bright.length) return null;
  bright.sort((a, b) => a - b);
  let low = bright[Math.floor(bright.length * 0.05)], high = bright[Math.floor(bright.length * 0.95)];
  let ink = Math.max(150, low + (high - low) * 0.55), reach = 5 * unit;

  let first = new Float32Array(width).fill(NaN), last = new Float32Array(width).fill(NaN);
  for (let x = 0; x < width; x++) {
    let edge = (from: number, step: number) => {
      let opaque = -1;
      for (let y = from; 0 <= y && y < height; y += step) {
        let i = (y * width + x) * 4;
        if (data[i + 3] < 128) continue;
        if (opaque < 0) opaque = y;
        if (reach < Math.abs(y - opaque)) break;
        if (light(i) < ink) return y;
      }
      return opaque < 0 ? NaN : high < 150 || light((opaque * width + x) * 4) < ink ? opaque : -1 - opaque;
    };
    let a = edge(0, 1), b = edge(height - 1, -1);
    // 線が見つからず肌色だけの列は、形の外(負の値で返る)
    if (0 <= a) first[x] = a;
    if (0 <= b) last[x] = b + 1;
  }
  let solid = (x: number) => !isNaN(first[x]) && !isNaN(last[x]);
  let left = 0, right = width - 1;
  while (left < width && !solid(left)) left++;
  while (left < right && !solid(right)) right--;
  if (hint.corners?.length === 2) {
    left = Math.max(0, Math.round(hint.corners[0][0] - at.x));
    right = Math.min(width - 1, Math.round(hint.corners[1][0] - at.x));
  }
  if (right - left < 4) return null;
  fill(first); fill(last);

  // 白い歯・暗い口内・明るい舌を見分ける
  let white = (i: number) => {
    let max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
    return 128 <= data[i + 3] && 165 < min && max - min < 60;
  };
  let columns = width, teeth = new Float32Array(columns), lower = new Float32Array(columns), tongue = new Float32Array(columns);
  let rimTop = new Float32Array(columns), rimBottom = new Float32Array(columns), cap = 2.2 * unit;
  let hollow = 0;
  for (let x = left; x <= right; x++) {
    let a = first[x], b = last[x], gap = Math.max(0, b - a);
    let pixel = (y: number) => (Math.min(height - 1, Math.max(0, Math.round(y))) * width + x) * 4;
    let rim = (from: number, step: number) => {
      let n = 0;
      while (n < gap && light(pixel(from + step * n)) < ink) n++;
      return n;
    };
    let t = rim(a, 1), r = rim(b - 1, -1);
    if (cap * 2 < gap) hollow++; // それ以外は、線だけの列(口角や、閉じた口)
    rimTop[x] = Math.min(t, cap, gap / 2);
    rimBottom[x] = Math.min(r, cap, gap / 2);
    if (gap <= cap * 2) continue;
    // 線のすぐ内側から続く白を、歯とみなす
    let run = (from: number, step: number) => {
      let end = 0, miss = 0;
      for (let n = 0; n < gap; n++) {
        if (white(pixel(from + step * n))) { end = n + 1; miss = 0; }
        else if (end ? 2 < ++miss : reach < n) break;
      }
      return end;
    };
    let up = run(a, 1), down = run(b - 1, -1);
    if (gap * 0.8 < up || gap * 0.8 < down) up = down = gap / 2; // 上下の歯がつながって見える絵
    else if (up && gap - down < up + 1) down = 0; // 下から見つけた白は、牙の先だった
    teeth[x] = up ? Math.min(gap, up + 1.2 * unit) : 0;
    lower[x] = down ? Math.max(0, down - rimBottom[x]) : 0;
  }
  let open = (right - left) * 0.25 < hollow;
  if (hint.teeth_upper === false) teeth.fill(0);
  if (hint.teeth_lower === false) lower.fill(0);

  // 舌: 口の中の明るさが2つに分かれていれば、明るい方を舌とする
  if (open && hint.tongue !== false) {
    let values: number[] = [];
    let inner = (x: number) => [first[x] + Math.max(rimTop[x], teeth[x]) + 1, last[x] - rimBottom[x] - lower[x] - 1];
    for (let x = left; x <= right; x += 2) {
      let [from, to] = inner(x);
      for (let y = Math.ceil(from); y < to; y += 2) { let i = (y * width + x) * 4; if (!white(i)) values.push(light(i)); }
    }
    let split = threshold(values);
    if (split) for (let x = left; x <= right; x++) {
      let [from, to] = inner(x), n = 0, miss = 0, end = 0;
      for (let y = Math.floor(to); from <= y; y--, n++) {
        if (split <= light((y * width + x) * 4)) { end = n + 1; miss = 0; } else if (3 * unit < ++miss) break;
      }
      // 歯まで届いていれば、上端は歯に隠れている。隣の列から補う
      tongue[x] = end && to - from - end < 2 ? NaN : end;
    }
    let known = Float32Array.from(tongue);
    fill(tongue);
    for (let x = left; x <= right; x++) if (isNaN(known[x])) { let [from, to] = inner(x); tongue[x] = Math.max(tongue[x], to - from); }
  }

  // 左右の牙(上の歯の、いちばん長い所)が、どの絵でも同じ列に来るようにする。混ぜたときに牙が二重にならない
  let spots = Float32Array.from({ length: COLUMNS + 1 }, (_, c) => left + (right - left) * c / COLUMNS);
  let peaks = [[left, 1], [right, -1]].map(([from, step]) => {
    let best = 0, sum = 0, weight = 0, middle = teeth[Math.round((left + right) / 2)];
    let reachable = Math.round((right - left) * 0.42), length = (n: number) => teeth[from + step * n];
    for (let n = 0; n <= reachable; n++) best = Math.max(best, length(n));
    // ぎざぎざの歯では同じくらいの山が並ぶので、いちばん外側の山を使う
    let n = 0;
    while (n <= reachable && length(n) < best * 0.8) n++;
    for (; n <= reachable && best * 0.8 <= length(n); n++) { let value = length(n) - best * 0.75; sum += n * value; weight += value; }
    return 4 * unit < best && middle * 1.15 < best && weight ? from + step * sum / weight : NaN;
  });
  if (peaks.every(Number.isFinite)) {
    let marks = [[0, left], [FANG, peaks[0]], [COLUMNS - FANG, peaks[1]], [COLUMNS, right]];
    spots = spots.map((_, c) => {
      let i = marks.findIndex(mark => c <= mark[0]) || 1, [a, from] = marks[i - 1], [b, to] = marks[i];
      return from + (to - from) * (c - a) / (b - a);
    });
  }
  let line = (values: Float32Array, radius: number) => sample(values, left, right, radius, spots);
  let key: MouthKey = {
    name: name, x: at.x, y: at.y, w: width, h: height, open: null, form: hint.form ?? FORM_NAMES[name] ?? 0,
    xs: spots.map(x => at.x + x + (x - left) / (right - left)), // 右端は画素の右の縁
    top: line(first, 2).map(value => value + at.y), bottom: line(last, 2).map(value => value + at.y),
    rimTop: line(rimTop, 2), rimBottom: line(rimBottom, 2), teeth: line(teeth, 0), lower: line(lower, 1), tongue: line(tongue, 2),
    hollow: open, gap: 0,
  };
  let u = (column: number) => key.xs[column];
  if (hint.upper?.length) key.top = key.top.map((_, c) => onLine(hint.upper as Points, u(c)));
  if (hint.lower?.length) key.bottom = key.bottom.map((_, c) => onLine(hint.lower as Points, u(c)));
  if (hint.teeth_upper && hint.teeth_upper.length) key.teeth = key.teeth.map((_, c) => Math.max(0, onLine(hint.teeth_upper as Points, u(c)) - key.top[c]));
  if (hint.teeth_lower && hint.teeth_lower.length) key.lower = key.lower.map((_, c) => Math.max(0, key.bottom[c] - key.rimBottom[c] - onLine(hint.teeth_lower as Points, u(c))));
  if (hint.tongue && hint.tongue.length) key.tongue = key.tongue.map((_, c) => Math.max(0, key.bottom[c] - key.rimBottom[c] - key.lower[c] - onLine(hint.tongue as Points, u(c))));
  for (let c = 0; c <= COLUMNS; c++) {
    if (key.bottom[c] < key.top[c]) key.bottom[c] = key.top[c];
    let gap = key.bottom[c] - key.top[c], sum = key.rimTop[c] + key.rimBottom[c];
    if (gap < sum) { key.rimTop[c] *= gap / sum; key.rimBottom[c] *= gap / sum; }
    key.teeth[c] = Math.min(key.teeth[c], gap - key.rimBottom[c]);
    key.gap = Math.max(key.gap, gap);
  }
  return key;
}

// 開きの順に並ぶ差分に、口の開き(0〜1)の位置を割り当てる。書いてなければ、絵の開きの高さから決める
export function placeKeys(keys: MouthKey[], hints: { [name: string]: MouthHint } = {}) {
  let path = keys.filter(key => PATH_NAMES.includes(key.name) || Number.isFinite(hints[key.name]?.open) && !(key.name in VOWEL_NAMES));
  let largest = Math.max(1, ...path.map(key => key.gap)), rest = path.find(key => key.name === 'closed')?.gap || 0;
  path.sort((a, b) => (hints[a.name]?.open ?? PATH_NAMES.indexOf(a.name) / 4) - (hints[b.name]?.open ?? PATH_NAMES.indexOf(b.name) / 4));
  path.forEach((key, index) => {
    let ratio = (key.gap - rest) / Math.max(1, largest - rest);
    let floor = index ? path[index - 1].open + 0.05 : 0;
    // 同じくらい開いた絵が続くとき(「あ」と大きく開いた口)は、後の絵を 1 に残し、前の絵を手前に置く
    let ceiling = 1 - (path.length - 1 - index) * 0.2;
    key.open = key.name === 'closed' ? 0 : index === path.length - 1 ? 1 : Math.min(ceiling, Math.max(floor, ratio));
    if (Number.isFinite(hints[key.name]?.open)) key.open = Math.max(index ? path[index - 1].open + 0.01 : 0, hints[key.name].open);
  });
}

// ---- 見本の重み ----

export interface MouthInput { aa: number; ih: number; ou: number; ee: number; oh: number; open: number; smile: number; form: number; }

// open: 表情から足す口の開き。smile: 原画の口(笑顔)の割合。form: 口角(-1〜1)
export function mouthWeights(keys: MouthKey[], input: MouthInput): Map<MouthKey, number> {
  let weights = new Map<MouthKey, number>();
  let add = (key: MouthKey, value: number) => { if (key && 0 < value) weights.set(key, (weights.get(key) || 0) + value); };
  let amount = (value: number) => Math.min(1, Math.max(0, value || 0));
  let path = keys.filter(key => key.open !== null).sort((a, b) => a.open - b.open);
  let opening = amount(input.aa) + amount(input.open);
  let vowels: [MouthKey, number][] = [];
  for (let name of Object.keys(VOWEL_NAMES)) {
    let value = amount(input[VOWEL_NAMES[name] as 'ih']), key = keys.find(item => item.name === name);
    if (key) vowels.push([key, value]);
    else opening += value * { i: 0.25, u: 0.35, e: 0.5, o: 0.8 }[name as 'i']; // その母音の絵が無ければ、開きだけを使う
  }
  let original = smileKey(keys), smile = original ? amount(input.smile) : 0;
  add(original, smile);
  let spoken = vowels.reduce((total, item) => total + item[1], 0), scale = 1 / Math.max(1, spoken);
  for (let [key, value] of vowels) add(key, value * scale * (1 - smile));
  let rest = 1 - spoken * scale; // 残りを、開きの順に並ぶ見本に割り当てる
  let place = rest < 0.001 ? 0 : amount(opening / rest);
  let index = path.findIndex(key => place <= key.open), upper = path[index < 0 ? path.length - 1 : index], below = path[Math.max(0, (index < 0 ? path.length : index) - 1)];
  let t = upper && below && upper !== below ? (Math.min(place, upper.open) - below.open) / (upper.open - below.open) : 1;
  add(upper, rest * t * (1 - smile));
  add(below, rest * (1 - t) * (1 - smile));
  // 閉じた口の、表情用の差分(mouth__sad など)があれば、口角の分だけ入れ替える
  let shut = keys.find(key => key.name === 'closed'), shaped = keys.find(key => key.open === null && 0 < key.form * input.form);
  if (shut && shaped && weights.has(shut)) {
    let part = Math.min(1, Math.abs(input.form / shaped.form)), all = weights.get(shut);
    weights.delete(shut);
    add(shut, all * (1 - part));
    add(shaped, all * part);
  }
  return weights;
}

export const ORIGINAL_KEY = 'original';

// 黙って笑っているときの口。専用の差分(mouth__smile_open)があればそれ、無ければ原画の口
export function smileKey(keys: MouthKey[]): MouthKey {
  return keys.find(key => key.name === 'smile_open') || keys.find(key => key.name === ORIGINAL_KEY) || null;
}

// ---- 中間の形 ----

export interface MouthShape {
  room: Float32Array; // 口の中が見えている見本だけの、線と線の間の高さ
  xs: Float32Array;
  top: Float32Array; bottom: Float32Array; rimTop: Float32Array; rimBottom: Float32Array;
  teeth: Float32Array; lower: Float32Array; tongue: Float32Array;
  gap: number;
}

export function blendShape(weights: Map<MouthKey, number>): MouthShape {
  let zero = () => new Float32Array(COLUMNS + 1);
  let shape: MouthShape = { xs: zero(), top: zero(), bottom: zero(), rimTop: zero(), rimBottom: zero(), teeth: zero(), lower: zero(), tongue: zero(), room: zero(), gap: 0 };
  let total = 0, inside = 0;
  for (let [key, weight] of weights) { total += weight; if (key.hollow) inside += weight; }
  for (let [key, weight] of weights) {
    let w = weight / total, v = key.hollow && inside ? weight / inside : 0;
    for (let c = 0; c <= COLUMNS; c++) {
      shape.xs[c] += key.xs[c] * w;
      shape.top[c] += key.top[c] * w; shape.bottom[c] += key.bottom[c] * w;
      shape.rimTop[c] += key.rimTop[c] * w; shape.rimBottom[c] += key.rimBottom[c] * w;
      // 歯と舌の大きさは、口の中が見えている見本だけから決める
      shape.teeth[c] += key.teeth[c] * v; shape.lower[c] += key.lower[c] * v; shape.tongue[c] += key.tongue[c] * v;
      shape.room[c] += (key.bottom[c] - key.top[c] - key.rimTop[c] - key.rimBottom[c]) * v;
    }
  }
  // 舌や下の歯の端の位置は絵ごとに違うので、中間では段差ができる。混ざっているときだけ、ならす
  let mixed = inside ? Math.min(1, 3 * (1 - Math.max(...[...weights].map(([key, weight]) => key.hollow ? weight / inside : 0)))) : 0;
  if (0.01 < mixed) for (let name of ['tongue', 'lower'] as const) {
    let before = Float32Array.from(shape[name]);
    for (let c = 0; c <= COLUMNS; c++) {
      let total = 0, count = 0;
      for (let j = Math.max(0, c - 6); j <= Math.min(COLUMNS, c + 6); j++) { let near = 7 - Math.abs(j - c); total += before[j] * near; count += near; }
      shape[name][c] += (total / count - before[c]) * mixed;
    }
  }
  for (let c = 0; c <= COLUMNS; c++) {
    let gap = shape.bottom[c] - shape.top[c], room = gap - shape.rimTop[c] - shape.rimBottom[c];
    shape.gap = Math.max(shape.gap, gap);
    // 閉じていく途中では、舌と下の歯は、下唇の奥へ沈む。上の歯はそのまま(下唇に隠れる)
    let sink = shape.room[c] < 0.01 ? 0 : Math.min(1, Math.max(0, room / shape.room[c]));
    shape.lower[c] *= sink;
    shape.tongue[c] *= sink;
  }
  return shape;
}

// 口角の上げ下げと幅。線の太さと歯の大きさは変えない
export function bendShape(shape: MouthShape, corner: number, wide: number, unit: number): MouthShape {
  let { xs } = shape, center = (xs[0] + xs[COLUMNS]) / 2, half = (xs[COLUMNS] - xs[0]) / 2;
  // 閉じた口は笑った弧で描かれることが多いので、下げる方は、への字になるまで大きく動かす。開いた口では控えめにする
  let height = corner < 0 ? (19 - 8 * Math.min(1, shape.gap / (40 * unit))) * unit : 4 * unit;
  let bend = (c: number) => { let t = (xs[c] - center) / Math.max(1, half); return -corner * (t * t - 0.25) * height; };
  return { ...shape, xs: xs.map(x => center + (x - center) * wide), top: shape.top.map((y, c) => y + bend(c)), bottom: shape.bottom.map((y, c) => y + bend(c)) };
}

// への字(peak: 真ん中がとがって上がる)と、困り口(wave: 片側が上がり片側が下がる波)。閉じた口ほど大きく、開いた口では控えめにする。端の位置は変えない
// side は片側の口角だけ上げる(正で向かって右)。上げる側の端は、少し外へも引く
export function curveShape(shape: MouthShape, peak: number, wave: number, unit: number, side = 0): MouthShape {
  if (!peak && !wave && !side) return shape;
  let { xs } = shape, center = (xs[0] + xs[COLUMNS]) / 2, half = Math.max(1, (xs[COLUMNS] - xs[0]) / 2);
  let closed = 1 - 0.6 * Math.min(1, shape.gap / (40 * unit));
  let lift = (c: number) => sideOf((xs[c] - center) / half * Math.sign(side)) * Math.abs(side);
  let move = (c: number) => (peak * ridge((xs[c] - center) / half) * 5 + wave * waveOf((xs[c] - center) / half) * 14 - sideMove((xs[c] - center) / half, side)) * closed * unit;
  return {
    ...shape, xs: side ? xs.map((x, c) => x + Math.sign(side) * lift(c) * SIDE_PULL * closed * unit) : xs,
    top: shape.top.map((y, c) => y + move(c)), bottom: shape.bottom.map((y, c) => y + move(c)),
  };
}

// 片側の口角の上がり方(t は上げる側の端が 1、反対の端が -1)。上げる側の端へ向かって急に上がる
export const SIDE_LIFT = 12, SIDE_PULL = 3, SIDE_DROP = 3;
export function sideOf(t: number): number {
  let s = Math.min(1, Math.max(0, (t + 1) / 2));
  return s * s * s;
}

// 片側の口角の上げ量(上が正、口の大きさの単位)。t は口の真ん中 0 から向かって右の端 1。反対の端は少しだけ下げて、元の絵が笑った弧でも差が見えるようにする
export function sideMove(t: number, side: number): number {
  let k = Math.sign(side) * t;
  return (sideOf(k) * SIDE_LIFT - sideOf(-k) * SIDE_DROP) * Math.abs(side);
}

// への字の山(t は口の真ん中 0 から端 ±1)。真ん中から端まで、ほぼ直線で下がる。真ん中は少しだけ丸める
export function ridge(t: number): number {
  let a = Math.abs(t);
  return (a < 0.15 ? a * a / 0.3 + 0.075 : a) - 0.5;
}

// 困り口の波。端と真ん中は動かさず、片側を上げ片側を下げる
export function waveOf(t: number): number {
  return t * t * t - t;
}

// ---- 絵の混ぜ方 ----

// 形の重みから、絵の濃さを決める。形はそろっているので、近い見本の絵に寄せて、混ざってぼやける時間を短くする。
// 閉じた口の絵には中身が無いので、ほとんど閉じるまで使わない
export function textureWeights(weights: Map<MouthKey, number>, sharp = 2.5): { key: MouthKey, base: number, teeth: number }[] {
  let list = [...weights].filter(([, weight]) => 0.001 < weight).map(([key, weight]) => {
    let late = Math.min(1, Math.max(0, (weight - 0.55) / 0.45));
    return { key: key, base: key.hollow ? Math.pow(weight, sharp) : late * late * (3 - 2 * late), teeth: key.hollow ? Math.pow(weight, sharp) : 0 };
  });
  if (!list.some(item => 0 < item.base)) for (let item of list) item.base = weights.get(item.key);
  // 中身のある絵と閉じた口の絵の配分は、閉じた口の濃さをそのまま使う
  let shut = Math.min(1, list.reduce((sum, item) => sum + (item.key.hollow ? 0 : item.base), 0));
  let open = list.reduce((sum, item) => sum + item.teeth, 0);
  if (open) for (let item of list) if (item.key.hollow) { item.base = item.base / open * (1 - shut); item.teeth /= open; }
  list.sort((a, b) => b.base + b.teeth - a.base - a.teeth);
  list = list.slice(0, MAX_BLEND);
  let sum = (name: 'base' | 'teeth') => list.reduce((total, item) => total + item[name], 0) || 1;
  let base = sum('base'), teeth = sum('teeth');
  return list.map(item => ({ key: item.key, base: item.base / base, teeth: item.teeth / teeth }));
}

// ---- 網目 ----

export const BASE_GRID = { columns: COLUMNS + 2, rows: ROWS - 1 }; // 左右に1列ずつ、輪郭の外の余白を足す
export const TEETH_GRID = { columns: COLUMNS, rows: 1 };

export interface BlendMesh { at: Float32Array; from: Float32Array[]; amount: Float32Array[]; }

// 見本の絵に、その部品(舌・歯)がどれだけ描いてあるか。無い列の絵を引き伸ばして混ぜると、縦の筋になるので、ほかの絵に任せる
const drawn = (size: number, wanted: number) => wanted < 1 ? 1 : 0.003 + 0.997 * Math.min(1, Math.max(0, (size / wanted - 0.5) / 0.3));

// 点ごとの濃さを、合計が 1 になるように直す
function normalize(amount: Float32Array[]) {
  for (let i = 0; i < (amount[0]?.length || 0); i++) {
    let sum = 0;
    for (let list of amount) sum += list[i];
    for (let list of amount) list[i] = sum ? list[i] / sum : list === amount[0] ? 1 : 0;
  }
}

// 奥(口内・舌・下の歯・輪郭線)の網目。at: 点の位置、from: 見本ごとの、絵の中の位置(どちらも x, y の並び。行ごと)、amount: 見本ごとの濃さ
export function baseMesh(shape: MouthShape, keys: MouthKey[], strength: number[], unit: number): BlendMesh {
  let width = BASE_GRID.columns + 1, pad = 4 * unit;
  let at = new Float32Array(width * ROWS * 2), from = keys.map(() => new Float32Array(width * ROWS * 2)), amount = keys.map(() => new Float32Array(width * ROWS));
  let rows = new Float32Array(ROWS), source = new Float32Array(ROWS);
  for (let column = 0; column < width; column++) {
    let c = Math.min(COLUMNS, Math.max(0, column - 1)), side = column === 0 ? -pad : column === width - 1 ? pad : 0;
    let T = shape.top[c], B = Math.max(T, shape.bottom[c]);
    let squeeze = Math.min(1, (B - T) / Math.max(0.001, shape.rimTop[c] + shape.rimBottom[c]));
    let roof = T + shape.rimTop[c] * squeeze, floor = B - shape.rimBottom[c] * squeeze;
    let gum = Math.max(roof, floor - shape.lower[c]);      // 下の歯の上端
    let tip = Math.max(roof, gum - shape.tongue[c]);       // 舌の上端
    let fang = Math.max(roof, T + shape.teeth[c]);         // 上の歯の下端(手前の網目で隠れる所)
    rows.set([T - pad, T, roof, Math.min(fang, tip), tip, Math.min(gum, Math.max(tip, fang)), gum, floor, B, B + pad]);
    let x = shape.xs[c] + side;
    for (let r = 0; r < ROWS; r++) {
      at[(r * width + column) * 2] = x;
      at[(r * width + column) * 2 + 1] = rows[r];
    }
    keys.forEach((key, index) => {
      let top = key.top[c], bottom = key.bottom[c], kroof = top + key.rimTop[c], kfloor = bottom - key.rimBottom[c];
      let kgum = Math.max(kroof, kfloor - key.lower[c]), ktip = Math.max(kroof, kgum - key.tongue[c]);
      let hidden = Math.min(kgum, Math.max(kroof, top + key.teeth[c])); // ここより上には、上の歯が描いてある
      // 中間の形の高さ y は、見本の舌のどこか。隠れた分は、縮めずに切る
      let inTongue = (y: number) => Math.max(hidden, kgum - (shape.tongue[c] < 0.01 ? 0 : (gum - y) / shape.tongue[c] * key.tongue[c]));
      let inGum = shape.lower[c] < 0.01 ? kgum : kfloor - (floor - gum) / shape.lower[c] * key.lower[c];
      // 牙が舌の上端を隠している絵では、その列の舌の上端が分からない。牙が舌に届かない形では、ほかの絵に任せる
      let blocked = 1 < hidden - ktip && fang - 1 <= tip ? 0.01 : 1;
      source.set([top - pad, top, kroof, hidden, inTongue(tip), inTongue(rows[5]), inGum, kfloor, bottom, bottom + pad]);
      if (gum <= roof) source[3] = source[4] = source[5] = inGum;
      source[2] = kroof;
      let sx = (key.xs[c] + side - key.x) / key.w;
      let tongue = drawn(key.tongue[c], shape.tongue[c]), lower = drawn(key.lower[c], shape.lower[c]);
      let cavity = drawn(Math.max(0, ktip - hidden), tip - fang < 2 ? 0 : tip - fang); // 牙が舌に重なる絵には、牙の下の口内が描かれていない
      for (let r = 0; r < ROWS; r++) {
        from[index][(r * width + column) * 2] = sx;
        from[index][(r * width + column) * 2 + 1] = (source[r] - key.y) / key.h;
        amount[index][r * width + column] = strength[index] * (r === 3 ? cavity : r === 4 ? Math.min(tongue, cavity) * blocked : r === 5 ? tongue * blocked : r === 6 ? Math.min(tongue, lower) : 1);
      }
    });
  }
  // 描かれていない列のすぐ隣も、牙の縁などを引き伸ばしやすいので、薄い方に合わせる
  for (let list of amount) for (let r = 3; r <= 6; r++) {
    let row = list.slice(r * width, (r + 1) * width);
    for (let column = 1; column < width - 1; column++) list[r * width + column] = Math.min(row[column - 1], row[column], row[column + 1]);
  }
  normalize(amount);
  return { at: at, from: from, amount: amount };
}

// 手前(上の歯)の網目。下の輪郭線より下へは出さない
export function teethMesh(shape: MouthShape, keys: MouthKey[], strength: number[]): BlendMesh & { any: boolean } {
  let width = COLUMNS + 1, at = new Float32Array(width * 4), from = keys.map(() => new Float32Array(width * 4)), amount = keys.map(() => new Float32Array(width * 2)), any = false;
  for (let c = 0; c < width; c++) {
    let T = shape.top[c], B = Math.max(T, shape.bottom[c]);
    let squeeze = Math.min(1, (B - T) / Math.max(0.001, shape.rimTop[c] + shape.rimBottom[c]));
    let start = T + shape.rimTop[c] * squeeze * 0.5, floor = B - shape.rimBottom[c] * squeeze;
    let full = T + shape.teeth[c] - start, end = Math.max(start, Math.min(start + Math.max(0, full), floor));
    if (shape.teeth[c] <= shape.rimTop[c] * squeeze) end = start;
    if (0.5 < end - start) any = true;
    let x = shape.xs[c];
    at.set([x, start], c * 2);
    at.set([x, end], (width + c) * 2);
    keys.forEach((key, index) => {
      let kstart = key.top[c] + key.rimTop[c] * 0.5, length = Math.max(0, key.teeth[c] - key.rimTop[c] * 0.5);
      let sx = (key.xs[c] - key.x) / key.w;
      let cut = full < 0.01 ? 0 : (end - start) / full;
      from[index].set([sx, (kstart - key.y) / key.h], c * 2);
      from[index].set([sx, (kstart + length * cut - key.y) / key.h], (width + c) * 2);
      amount[index][c] = amount[index][width + c] = strength[index] * drawn(key.teeth[c] - key.rimTop[c], shape.teeth[c] - shape.rimTop[c]);
    });
  }
  normalize(amount);
  return { at: at, from: from, amount: amount, any: any };
}

// ---- 時間方向 ----

// 入力を少しだけならす。開く方は速く、閉じる方は少しゆっくり。noise より小さい揺れには、さらにゆっくり追いつく
export function follow(value: number, goal: number, dt: number, attack: number, release: number, noise: number): number {
  if (!Number.isFinite(goal)) goal = 0;
  if (!Number.isFinite(value)) return goal;
  let gap = goal - value, tau = 0 < gap ? attack : release;
  if (0 < noise) tau = (tau + 0.01) * (1 + 4 * Math.max(0, 1 - Math.abs(gap) / noise));
  return tau <= 0 ? goal : value + gap * (1 - Math.exp(-dt / tau));
}

// ---- 下請け ----

function fill(values: Float32Array) {
  let known = -1;
  for (let i = 0; i < values.length; i++) {
    if (isNaN(values[i])) continue;
    for (let j = known + 1; j < i; j++) values[j] = known < 0 ? values[i] : values[known] + (values[i] - values[known]) * (j - known) / (i - known);
    known = i;
  }
  for (let j = known + 1; j < values.length; j++) values[j] = known < 0 ? 0 : values[known];
}

// 画素ごとの値を、口角から口角までの列の値にする
function sample(values: Float32Array, left: number, right: number, radius: number, spots: Float32Array): Float32Array {
  let smooth = (x: number) => {
    let total = 0, count = 0, r = Math.min(radius, x - left, right - x); // 端では、向こう側の値が無い分だけ狭くする
    for (let j = x - r; j <= x + r; j++, count++) total += values[j];
    return total / count;
  };
  return new Float32Array(COLUMNS + 1).map((_, c) => {
    let x = spots[c], i = Math.min(right - 1, Math.floor(x));
    return smooth(i) + (smooth(i + 1) - smooth(i)) * (x - i);
  });
}

function onLine(points: Points, x: number): number {
  let list = [...points].sort((a, b) => a[0] - b[0]);
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) {
    if (x <= list[i][0]) return list[i - 1][1] + (list[i][1] - list[i - 1][1]) * (x - list[i - 1][0]) / Math.max(0.001, list[i][0] - list[i - 1][0]);
  }
  return list[list.length - 1][1];
}

// 明るさを2つに分ける値(大津の方法)。はっきり分かれていなければ 0
function threshold(values: number[]): number {
  if (values.length < 40) return 0;
  let bins = new Float64Array(64), total = 0;
  for (let value of values) { let bin = Math.min(63, value >> 2); bins[bin]++; total += bin; }
  let below = 0, sum = 0, best = 0, found = 0, apart = 0;
  for (let i = 0; i < 63; i++) {
    below += bins[i]; sum += bins[i] * i;
    if (!below || below === values.length) continue;
    let a = sum / below, b = (total - sum) / (values.length - below), score = below * (values.length - below) * (a - b) * (a - b);
    if (best < score) { best = score; found = (i + 1) * 4; apart = (b - a) * 4; }
  }
  return 35 < apart ? found : 0;
}
