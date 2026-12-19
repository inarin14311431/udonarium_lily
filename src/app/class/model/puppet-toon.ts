// 漫画風の表情(E12)。目・口を記号の絵に差し替え、漫符(汗・怒りマークなど)を重ねる。
// 基本素材はここで描くので、どのキャラクターでも使える。線の色はまつ毛の色に合わせる。
// PSD に専用の絵があれば、そちらを使う。レイヤー名は eye_L__toon_cross / eye_R__toon_cross、mouth__toon_wave、mark__toon_sweat の形。
// 表情名(同期する名前)は toon_cross_eye のように、id の後ろに置き場所を付ける。

// eye: 片目ごとに目を差し替える / iris: 目はそのままで、瞳の上に重ねる(視線について動く) / mouth: 口を差し替える
// face: 顔の上、前髪の下に重ねる / top: いちばん手前に重ねる
export type ToonPlace = 'eye' | 'iris' | 'mouth' | 'face' | 'top';
type Draw = (c: CanvasRenderingContext2D, line: string) => void;

export interface ToonSymbol {
  id: string;
  label: string;
  place: ToonPlace;
  // 置く所。eye・iris は、目・瞳の中心で半幅が 1。mouth は、口の中心で、顔の幅の 1/10 が 1。
  // face・top は、両目の真ん中が原点で、顔の幅が 1。[x, y, 半分の大きさ] の並び(複数なら、その数だけ描く)
  at?: [number, number, number][];
  mirror?: boolean; // 向かって右の目・右半分では、左右を反転する
  move?: 'drip' | 'beat' | 'twinkle' | 'float' | 'spin' | 'flow';
  draw: Draw; // -1〜1 の範囲に描く
}

const BLUE = '#8fd0f5', BLUE_LINE = '#3b86b8';

function stroke(c: CanvasRenderingContext2D, points: number[][], width: number, color: string) {
  c.beginPath();
  points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}

// 縁取りのある塗り。線を先に引いて塗りで内側を覆うので、小さくしても形がつぶれない
function shape(c: CanvasRenderingContext2D, fill: string | CanvasGradient, line: string, width: number, path: () => void) {
  c.beginPath();
  path();
  if (width) { c.lineWidth = width * 2; c.strokeStyle = line; c.stroke(); }
  c.fillStyle = fill;
  c.fill();
}

function heart(c: CanvasRenderingContext2D) {
  c.moveTo(0, 0.75);
  c.bezierCurveTo(-1.15, -0.05, -0.75, -0.95, 0, -0.35);
  c.bezierCurveTo(0.75, -0.95, 1.15, -0.05, 0, 0.75);
  c.closePath();
}

function star(c: CanvasRenderingContext2D, tips: number, inner: number, size: number) {
  for (let i = 0; i < tips * 2; i++) {
    let r = i % 2 ? size * inner : size, a = -Math.PI / 2 + i * Math.PI / tips;
    if (i) c.lineTo(r * Math.cos(a), r * Math.sin(a));
    else c.moveTo(0, -r);
  }
  c.closePath();
}

// 文字の漫符。フォントに左右されないよう、線で描く
function glyph(lines: number[][][], color: string): Draw {
  return c => {
    c.rotate(0.14);
    for (let [width, paint] of [[0.5, '#fff'], [0.26, color]] as [number, string][]) for (let points of lines) stroke(c, points, width, paint);
  };
}

function curve(from: number, to: number, step: number, at: (t: number) => number[]): number[][] {
  let points: number[][] = [];
  for (let t = from; t <= to + step / 2; t += step) points.push(at(t));
  return points;
}

export const TOON_SYMBOLS: ToonSymbol[] = [
  // ---- 目(向かって左の形で描く) ----
  { id: 'toon_cross', label: 'ぎゅっ(＞＜)', place: 'eye', mirror: true, draw: (c, line) => stroke(c, [[-0.8, -0.58], [0.72, 0.02], [-0.8, 0.62]], 0.2, line) },
  {
    id: 'toon_batsu', label: 'バッテン(××)', place: 'eye', draw: (c, line) => {
      stroke(c, [[-0.6, -0.6], [0.6, 0.6]], 0.2, line);
      stroke(c, [[0.6, -0.6], [-0.6, 0.6]], 0.2, line);
    },
  },
  { id: 'toon_flat', label: '横線(ーー)', place: 'eye', draw: (c, line) => stroke(c, [[-0.85, 0.1], [0.85, 0.1]], 0.2, line) },
  { id: 'toon_dot', label: '点', place: 'eye', draw: (c, line) => shape(c, line, line, 0, () => c.ellipse(0, 0.08, 0.2, 0.27, 0, 0, Math.PI * 2)) },
  { id: 'toon_blank', label: '白目', place: 'eye', draw: (c, line) => shape(c, '#fff', line, 0.1, () => c.ellipse(0, 0, 0.78, 0.82, 0, 0, Math.PI * 2)) },
  {
    id: 'toon_spiral', label: 'ぐるぐる', place: 'eye', mirror: true, move: 'spin',
    draw: (c, line) => stroke(c, curve(0, Math.PI * 5.4, 0.15, a => [a / (Math.PI * 5.4) * 0.85 * Math.cos(a), a / (Math.PI * 5.4) * 0.85 * Math.sin(a)]), 0.13, line),
  },
  { id: 'toon_heart', label: 'ハート', place: 'iris', draw: c => shape(c, '#ff4f86', '#fff', 0.09, () => heart(c)) },
  { id: 'toon_star', label: '星', place: 'iris', draw: c => shape(c, '#ffe066', '#fff', 0.07, () => star(c, 5, 0.5, 0.8)) },
  // ---- 口 ----
  {
    id: 'toon_wave', label: '波線(〜)', place: 'mouth',
    draw: (c, line) => stroke(c, curve(-0.85, 0.85, 0.05, x => [x, 0.16 * Math.sin((x + 0.85) / 1.7 * Math.PI * 5)]), 0.13, line),
  },
  {
    id: 'toon_pursed', label: 'すぼめる(＊)', place: 'mouth', draw: (c, line) => {
      for (let a of [0, Math.PI / 3, Math.PI * 2 / 3]) {
        let x = 0.52 * Math.cos(a), y = 0.46 * Math.sin(a);
        stroke(c, [[-x, -y], [x, y]], 0.13, line);
      }
    },
  },
  {
    id: 'toon_kiss', label: 'とがらせる(３)', place: 'mouth', draw: (c, line) => {
      c.scale(1.3, 1.3);
      c.beginPath();
      c.moveTo(-0.22, -0.36);
      c.bezierCurveTo(0.34, -0.5, 0.34, -0.02, -0.08, 0);
      c.bezierCurveTo(0.4, 0.02, 0.34, 0.5, -0.22, 0.38);
      c.lineWidth = 0.13;
      c.strokeStyle = line;
      c.stroke();
    },
  },
  {
    id: 'toon_cat', label: 'ねこ口(ω)', place: 'mouth', draw: (c, line) => {
      c.beginPath();
      c.moveTo(-0.75, -0.16);
      c.bezierCurveTo(-0.65, 0.36, -0.08, 0.36, 0, -0.1);
      c.bezierCurveTo(0.08, 0.36, 0.65, 0.36, 0.75, -0.16);
      c.lineWidth = 0.13;
      c.strokeStyle = line;
      c.stroke();
    },
  },
  {
    id: 'toon_cheer', label: '大笑い(▽)', place: 'mouth', draw: (c, line) => {
      let path = () => {
        c.moveTo(-0.8, -0.42);
        c.quadraticCurveTo(0, -0.26, 0.8, -0.42);
        c.quadraticCurveTo(0.62, 0.72, 0, 0.74);
        c.quadraticCurveTo(-0.62, 0.72, -0.8, -0.42);
        c.closePath();
      };
      shape(c, '#a8323f', line, 0.08, path);
      c.save();
      c.beginPath();
      path();
      c.clip();
      shape(c, '#f08a92', '', 0, () => c.ellipse(0, 0.72, 0.5, 0.4, 0, 0, Math.PI * 2));
      c.restore();
    },
  },
  {
    id: 'toon_shock', label: 'がくがく', place: 'mouth', draw: (c, line) => {
      let points = [[-0.8, -0.2], [-0.48, -0.36], [-0.16, -0.2], [0.16, -0.36], [0.48, -0.2], [0.8, -0.34], [0.8, 0.24], [0.48, 0.38], [0.16, 0.22], [-0.16, 0.38], [-0.48, 0.22], [-0.8, 0.36]];
      shape(c, '#fff', line, 0.09, () => { points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); });
    },
  },
  // ---- 漫符 ----
  {
    id: 'toon_sweat', label: '汗', place: 'top', at: [[0.43, -0.12, 0.1]], move: 'drip', draw: c => {
      c.scale(0.9, 0.9);
      shape(c, BLUE, BLUE_LINE, 0.07, () => {
        c.moveTo(0, -0.88);
        c.bezierCurveTo(0.18, -0.35, 0.58, 0, 0.58, 0.36);
        c.arc(0, 0.36, 0.58, 0, Math.PI);
        c.bezierCurveTo(-0.58, 0, -0.18, -0.35, 0, -0.88);
      });
      shape(c, '#fff', '', 0, () => c.ellipse(-0.24, 0.36, 0.1, 0.2, 0.3, 0, Math.PI * 2));
    },
  },
  {
    id: 'toon_anger', label: '怒りマーク', place: 'top', at: [[0.34, -0.42, 0.13]], move: 'beat', draw: c => {
      c.scale(0.86, 0.86);
      for (let [width, color] of [[0.42, '#fff'], [0.2, '#e0263c']] as [number, string][]) for (let i = 0; i < 4; i++) {
        c.save();
        c.rotate(i * Math.PI / 2 + 0.2);
        c.beginPath();
        c.moveTo(0.2, -0.75);
        c.quadraticCurveTo(0.2, -0.2, 0.75, -0.2);
        c.lineWidth = width;
        c.strokeStyle = color;
        c.stroke();
        c.restore();
      }
    },
  },
  {
    id: 'toon_tears', label: '滝の涙', place: 'face', mirror: true, move: 'flow', draw: c => {
      c.scale(0.92, 0.92);
      shape(c, 'rgba(160, 215, 248, 0.9)', BLUE_LINE, 0.04, () => {
        c.moveTo(-0.34, -0.7);
        c.quadraticCurveTo(0, -0.95, 0.34, -0.7);
        c.bezierCurveTo(0.42, -0.2, 0.36, 0.4, 0.46, 0.88);
        c.quadraticCurveTo(0, 1, -0.46, 0.88);
        c.bezierCurveTo(-0.36, 0.4, -0.42, -0.2, -0.34, -0.7);
      });
      for (let x of [-0.14, 0.14]) stroke(c, [[x, -0.62], [x * 1.3, 0.75]], 0.07, '#fff');
    },
  },
  {
    id: 'toon_flush', label: '頬の斜線', place: 'face', mirror: true, at: [[-0.27, 0.16, 0.09], [0.27, 0.16, 0.09]],
    draw: c => { for (let x of [-0.5, 0, 0.5]) stroke(c, [[x + 0.18, -0.42], [x - 0.18, 0.42]], 0.13, 'rgba(226, 70, 92, 0.85)'); },
  },
  {
    id: 'toon_gloom', label: '青ざめ(縦線)', place: 'face', at: [[0, -0.06, 0.5]], draw: c => {
      let shade = c.createLinearGradient(0, -0.6, 0, 0.55);
      shade.addColorStop(0, 'rgba(58, 74, 150, 0.75)');
      shade.addColorStop(0.5, 'rgba(58, 74, 150, 0.42)');
      shade.addColorStop(1, 'rgba(58, 74, 150, 0)');
      shape(c, shade, '', 0, () => c.rect(-0.86, -0.9, 1.72, 1.5));
      for (let i = 0; i < 13; i++) {
        let x = -0.78 + i * 0.13;
        stroke(c, [[x, -0.8], [x, i % 2 ? 0.12 : 0.36]], 0.02, 'rgba(34, 42, 96, 0.75)');
      }
    },
  },
  {
    id: 'toon_shine', label: 'キラキラ', place: 'top', at: [[-0.46, -0.3, 0.1], [0.48, -0.12, 0.075], [0.4, -0.46, 0.055]], move: 'twinkle',
    draw: c => shape(c, '#fff6b0', '#f2a900', 0.07, () => star(c, 4, 0.26, 0.85)),
  },
  { id: 'toon_love', label: 'ハートが飛ぶ', place: 'top', at: [[0.46, -0.36, 0.09], [-0.48, -0.22, 0.065]], move: 'float', draw: c => shape(c, '#ff5d92', '#fff', 0.1, () => heart(c)) },
  { id: 'toon_notice', label: 'びっくり(！)', place: 'top', at: [[0.44, -0.46, 0.13]], move: 'beat', draw: glyph([[[0, -0.65], [0, 0.15]], [[0, 0.6], [0, 0.62]]], '#e0263c') },
  {
    id: 'toon_query', label: 'はてな(？)', place: 'top', at: [[0.44, -0.46, 0.13]], move: 'float',
    draw: glyph([[...curve(-Math.PI, Math.PI * 0.4, 0.2, a => [0.36 * Math.cos(a), -0.32 + 0.34 * Math.sin(a)]), [0, 0.12], [0, 0.2]], [[0, 0.6], [0, 0.62]]], '#3467c8'),
  },
  { id: 'toon_doze', label: '寝息(Z)', place: 'top', at: [[0.38, -0.36, 0.07], [0.48, -0.5, 0.1]], move: 'float', draw: glyph([[[-0.45, -0.5], [0.45, -0.5], [-0.45, 0.5], [0.45, 0.5]]], '#4d63b8') },
];

const PLACE_NAME: { [place in ToonPlace]: string } = { eye: 'eye', iris: 'eye', mouth: 'mouth', face: 'mark', top: 'mark' };

// 表情名(toon_cross_eye)
export function toonName(symbol: ToonSymbol): string { return symbol.id + '_' + PLACE_NAME[symbol.place]; }

export const TOON_NAMES: string[] = TOON_SYMBOLS.map(toonName);
const BY_NAME = new Map(TOON_SYMBOLS.map(symbol => [toonName(symbol), symbol] as [string, ToonSymbol]));

export function toonSymbol(name: string): ToonSymbol { return BY_NAME.get(name) || null; }

// 選んだ表情のうち、記号の絵になるもの。目と口は 1 つずつ(後の方)、漫符はいくつでも
export function toonsOf(manual: { [name: string]: number }): ToonSymbol[] {
  let found = new Map<string, ToonSymbol>();
  for (let name of Object.keys(manual || {})) {
    let symbol = BY_NAME.get(name);
    if (!symbol || !(0 < manual[name])) continue;
    let place = PLACE_NAME[symbol.place];
    found.set(place === 'mark' ? symbol.id : place, symbol);
  }
  return [...found.values()];
}

// 出た瞬間の大きさ。少し行き過ぎてから収まる。t は出てからの秒
export function popScale(t: number): number {
  if (!(0 <= t) || 0.24 <= t) return 1;
  return t < 0.1 ? 0.55 + 6.3 * t : 1.18 - 0.18 * (t - 0.1) / 0.14;
}

// 出ている間の動き。dx・dy は、その絵の半分の大きさを 1 とした量、turn はラジアン
export function toonMotion(move: ToonSymbol['move'], t: number, index = 0): { dx: number, dy: number, scale: number, turn: number, opacity: number } {
  let rest = { dx: 0, dy: 0, scale: 1, turn: 0, opacity: 1 };
  if (!move || !(0 < t)) return rest;
  let wave = (rate: number) => Math.sin(Math.PI * 2 * rate * t + index * 2.1);
  switch (move) {
    case 'beat': return { ...rest, scale: 1 + 0.09 * Math.max(0, wave(1.6)) };
    case 'twinkle': return { ...rest, scale: 0.8 + 0.28 * wave(0.9), opacity: 0.8 + 0.2 * wave(0.9) };
    case 'float': return { ...rest, dy: 0.16 * wave(0.5), turn: 0.1 * wave(0.4) };
    case 'spin': return { ...rest, turn: t * 2.6 };
    case 'flow': return { ...rest, dx: 0.03 * wave(2.2) };
    default: return { ...rest, dy: 0.7 * Math.min(1, t / 1.6) ** 2 }; // drip: こめかみをゆっくり伝い、止まる
  }
}

// 基本素材の絵を描く。size は一辺の画素数
export function drawToon(symbol: ToonSymbol, line: string, size: number, flip = false): HTMLCanvasElement {
  let canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.max(8, Math.min(1024, Math.round(size)));
  let c = canvas.getContext('2d'), half = canvas.width / 2;
  c.translate(half, half);
  c.scale(flip ? -half : half, half);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  symbol.draw(c, line);
  return canvas;
}

export function isToonVariant(variant: string): boolean { return /^toon_/.test(variant || ''); }

// 目の全体を記号に差し替えるもの(まばたきが要らない)
export function coversEyes(name: string): boolean { return BY_NAME.get(name)?.place === 'eye'; }
