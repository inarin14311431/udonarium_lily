// 描き込み済みの口の差分(mouth__closed / slight_open / wide_open / a / i / u / e / o)を、顔の動きから選ぶ。
// three.js もブラウザも使わない純粋な計算。しきい値は PuppetConfig.mouth で差し替えられる。
import { PuppetConfig } from './puppet-format';

export const MOUTH_THRESHOLD = {
  closed: 0.1,  // これ未満は閉じた口
  slight: 0.4,  // これ未満は少し開いた口
  wide: 0.75,   // これ以上は大きく開いた口(その間は「あ」)
  vowel: 0.35,  // い・う・え・お は、この強さ以上で、その母音の口にする
};

const VOWELS: [string, string][] = [['i', 'ih'], ['u', 'ou'], ['e', 'ee'], ['o', 'oh']];

// 'original' は、原画の口(PSD に描かれたままの開口笑顔)を、変形せずそのまま描くこと。
export const ORIGINAL_MOUTH = 'original';

// available: 使える差分の名前('closed' など)。ORIGINAL_MOUTH を返したら原画の口をそのまま、null なら差分を使わず曲線で動かす口を描く
// open: 口の開き 0〜1(母音を足し合わせた値)。corner: 口角(笑顔で正)
export function pickMouthVariant(
  available: string[], expressions: { [name: string]: number }, open: number, corner: number, config?: PuppetConfig['mouth'],
): string {
  if (!available.length) return null;
  let t = { ...MOUTH_THRESHOLD, ...(config || {}) };
  let has = (name: string) => available.includes(name);
  let value = (name: string) => expressions?.[name] || 0;

  // 母音(い・う・え・お)は、いちばん強いものを選ぶ
  let best: string = null, strength = t.vowel;
  for (let [variant, expression] of VOWELS) {
    if (has(variant) && strength <= value(expression)) { best = variant; strength = value(expression); }
  }
  if (best) return best;

  let first = (...names: string[]) => names.find(has) || null;
  if (open < t.closed) {
    // 笑顔で口を閉じているときは、原画の開口笑顔に戻す。閉口の差分が無ければ曲線の口
    if (!has('closed')) return null;
    return 0.45 < corner ? ORIGINAL_MOUTH : 'closed';
  }
  if (open < t.slight) return first('slight_open', 'closed', 'a', 'wide_open');
  if (open < t.wide) return first('a', 'wide_open', 'slight_open', 'closed');
  return first('wide_open', 'a', 'slight_open', 'closed');
}

// 差分の切り替えが細かく行き来しないよう、いったん選んだ差分は一定時間そのままにする
export function holdVariant(
  state: { current: string, since: number }, next: string, now: number, dwell = 0.06,
): string {
  if (next === state.current) return state.current;
  if (now - state.since < dwell && now >= state.since) return state.current;
  state.current = next;
  state.since = now;
  return next;
}

export const EYE_THRESHOLD = {
  closed: 0.12, // これ未満は閉じ目
  half: 0.5,    // これ未満は半目
  smile: 0.5,   // 笑い目の強さ(arc)がこれ以上で、閉じるときは笑い目
};

// 片目の差分を選ぶ。null は、差分を使わず曲線で動かす目。open: 目の開き 0〜1、arc: にっこりの強さ 0〜1。skipHalf: 半目の絵を使わない(視線が固定される絵のとき)
export function pickEyeVariant(available: string[], open: number, arc: number, config?: PuppetConfig['eye'], skipHalf = false): string {
  if (!available.length) return null;
  let t = { ...EYE_THRESHOLD, ...(config || {}) };
  let has = (name: string) => available.includes(name);
  if (t.half <= open) return null;
  if (t.smile <= arc && has('smile_closed')) return 'smile_closed';
  if (open < t.closed) return has('closed') ? 'closed' : has('smile_closed') && t.smile <= arc ? 'smile_closed' : null;
  return has('half') && !skipHalf ? 'half' : null;
}
