// 「うなずく」「首を振る」「お辞儀」などの動きの定義(ゲーム本体に依存しない部分)。2Dの顔の試験ページ(tools/puppet-lab)も使う。
import { FaceMotion } from './face-motion';
import { HandPose } from './puppet-arm';
import { BodyPose } from './puppet-body';
import { hopCurve } from './puppet-bounce';

export interface HeadGesture {
  id: string;
  label: string; // ボタンの文字と、発言の「@名前」
  seconds: number;
  offset: (t: number) => { yaw: number, pitch: number, roll?: number }; // t は始めてからの秒
  body?: (t: number) => Partial<BodyPose>; // 体の動き。あるものは、2Dの顔だけで使う
  hand?: (t: number) => HandPose; // 手のポーズ。その絵がある 2Dの顔だけで使う
}

// 0 から 1 へ rise 秒で動き、keep 秒止まって、fall 秒で 0 に戻る
function hold(t: number, rise: number, keep: number, fall: number): number {
  let ease = (v: number) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
  return ease(t / rise) * (1 - ease((t - rise - keep) / fall));
}

const bow = (t: number) => hold(t, 0.55, 0.7, 0.8);
const recoil = (t: number) => hold(t, 0.16, 0.6, 0.65);
const peer = (t: number) => hold(t, 0.4, 1.1, 0.6);
const slump = (t: number) => hold(t, 0.7, 1.1, 0.8);
const shrug = (t: number) => hold(t, 0.22, 0.6, 0.5);
const rock = (t: number) => Math.sin(2 * Math.PI * t / 1.6) * hold(t, 0.4, 2.2, 0.4);
// 手を振る(E16): 構えて → 前腕を肩の高さへ振り上げ(行き過ぎて戻る)→ 肘が先、手が遅れて、だんだん小さく振る → 下ろす
//   手の絵は、ひじで 165° 倒した向き(普通の前腕とほぼ重なる)で入れ替え、そこから回して上げる。入れ替わりが動きの中に隠れ、跳ばない
const WAVE = { raise: 0.14, start: 0.5, period: 0.8, cycles: 3, lower: 2.96, down: 0.4, lag: 0.09 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const WAVE_END = WAVE.start + WAVE.period * WAVE.cycles;
const WAVE_FLAT = 165; // 手の絵を入れ替える、ひじでの倒れ(度)。ほぼ真下で、普通の前腕と重なる
// 上げる動き: 静かに動き出して勢いよく上がり、約 7% 行き過ぎて戻る(秒 → 0〜1。ばねの応答)
const overshoot = (seconds: number) => seconds <= 0 ? 0 : 1 - Math.exp(-8.96 * seconds) * (Math.cos(10.47 * seconds) + 0.856 * Math.sin(10.47 * seconds));
// 振りの大きさ: 立ち上がり → だんだん小さく → 終わりに向けて収まる
const waveBeat = (t: number) => clamp01((t - WAVE.start) / 0.2) * (1 - 0.4 * clamp01((t - WAVE.start) / (WAVE.period * WAVE.cycles))) * (1 - clamp01((t - WAVE_END + 0.25) / 0.25));
const stroke = (t: number, delay: number) => Math.sin(2 * Math.PI * (t - WAVE.start - delay) / WAVE.period) * waveBeat(t - delay);
// 前腕の倒れ(度。外へ倒す向きが正)
const waveTurn = (t: number): number => {
  let rise = overshoot(t - WAVE.raise - 0.05), fall = clamp01((t - WAVE.lower) / (WAVE.down - 0.1)) ** 1.6;
  return WAVE_FLAT * (1 - rise) + WAVE_FLAT * fall + 13 * stroke(t, WAVE.lag);
};
// 上げた上腕の絵があるとき(E18)の動き: 肩から腕が上がり(行き過ぎて戻る)、少し遅れて前腕が立ち、肘から先が往復する
const RAISE_DEGREES = 50; // 絵に描いてある上げた形が、普通の腕から何度か(手首の遅れの計算の目安。ライラ R18 は約 50°)
const FOLD_DEGREES = 133; // 立てた前腕を、普通の前腕の向きまで倒す回転の目安(同、約 133°)
const waveRaise = (t: number) => overshoot(t - WAVE.raise - 0.05) - clamp01((t - WAVE.lower) / (WAVE.down - 0.1)) ** 1.6 + 0.005 * stroke(t, 0);
// 肘は、腕を上げる間ずっと曲げておく(上げるより先に曲がり、下ろすときは最後に伸びる)。肘が伸びたまま腕が横へ突き出る形(腕が長く見える)を通らない
const smooth01 = (v: number) => { v = clamp01(v); return v * v * (3 - 2 * v); };
const waveFold = (t: number) => 1 - smooth01((t - WAVE.raise) / 0.3) + smooth01((t - WAVE.lower - 0.06) / 0.26);
const waveSwing = (t: number) => 16 * stroke(t, WAVE.lag);
const waveBent = (t: number) => RAISE_DEGREES * (1 - waveRaise(t)) + FOLD_DEGREES * waveFold(t) + waveSwing(t); // 手の向きの合計の目安(下げる向きが正)
const wave = (t: number): HandPose => {
  // 手首: 前腕に遅れてついてくる(速く動くほど大きく遅れ、振りではもう一つ遅れて返す)
  let drag = Math.min(30, Math.max(-30, waveTurn(t - 0.045) - waveTurn(t)));
  let drag2 = Math.min(30, Math.max(-30, waveBent(t - 0.045) - waveBent(t)));
  return {
    name: 'wave',
    raise: waveRaise(t), fold: waveFold(t), swing: waveSwing(t),
    show: clamp01((t - WAVE.raise) / 0.08) * (1 - clamp01((t - WAVE.lower - WAVE.down + 0.1) / 0.08)),
    turn: waveTurn(t),
    wrist: drag + 11 * stroke(t, WAVE.lag + 0.07),
    raisedWrist: drag2 + 11 * stroke(t, WAVE.lag + 0.07),
    upper: 10 * hold(t - 0.04, 0.34, WAVE.lower - 0.3, 0.5) + 2.2 * stroke(t, 0),
    lift: hold(t, WAVE.raise + 0.04, WAVE.lower - 0.2, 0.2),
  };
};
// 構える(肩を少し落とす)→ 腕を上げる勢いで肩が上がる → 振る間、体が遅れて小さく釣り合う
const waveBody = (t: number): Partial<BodyPose> => {
  let ready = hold(t, 0.1, 0.02, 0.1), keep = hold(t - 0.06, 0.4, WAVE.lower - 0.2, 0.55);
  // 手を振るとき、肩はほとんど動かない(E25)。腕を上げる勢いで体がわずかに傾くだけ
  return { lean: 0.5 * keep + 0.12 * stroke(t, 0.2) - 0.25 * ready, shrug: 0.08 * keep - 0.08 * ready, drop: 0.8 * ready - 0.3 * keep, bow: -0.03 * keep };
};
const greet = (t: number) => hold(t, 0.4, 2.55, 0.6);
const fuss = (t: number) => Math.sin(2 * Math.PI * t / 0.7) * hold(t, 0.2, 1.2, 0.4);

export const HEAD_GESTURES: HeadGesture[] = [
  // 2回うなずく
  { id: 'nod', label: 'うなずく', seconds: 1.2, offset: t => ({ yaw: 0, pitch: 18 * Math.pow(Math.sin(Math.PI * t / 0.6), 2) }) },
  // 左右に2往復半。始めと終わりは小さく
  { id: 'shake', label: '首を振る', seconds: 1.4, offset: t => ({ yaw: 24 * Math.sin(2 * Math.PI * t / 0.56) * Math.sin(Math.PI * t / 1.4), pitch: 0 }) },
  // ここから下は体も動く(E13)。頭は、体より少し遅らせる
  { id: 'bow', label: 'お辞儀', seconds: 2.2, offset: t => ({ yaw: 0, pitch: 22 * bow(t - 0.06) }), body: t => ({ bow: bow(t), drop: 8 * bow(t), shrug: -0.2 * bow(t), armOut: -2 * bow(t), elbowIn: 5 * bow(t - 0.08) }) },
  { id: 'recoil', label: 'のけぞる', seconds: 1.6, offset: t => ({ yaw: 0, pitch: -16 * recoil(t - 0.05) }), body: t => ({ bow: -recoil(t), shrug: 0.6 * recoil(t), armOut: 9 * recoil(t - 0.05), elbowIn: -6 * recoil(t - 0.1) }) },
  { id: 'peer', label: '身を乗り出す', seconds: 2.3, offset: t => ({ yaw: 0, pitch: -5 * peer(t - 0.06), roll: 4 * peer(t - 0.1) }), body: t => ({ bow: 0.85 * peer(t), lean: 2.5 * peer(t), shrug: 0.2 * peer(t), armOut: 5 * peer(t), elbowIn: 4 * peer(t - 0.08) }) },
  { id: 'slump', label: 'うなだれる', seconds: 2.8, offset: t => ({ yaw: 0, pitch: 22 * slump(t - 0.1) }), body: t => ({ bow: 0.5 * slump(t), shrug: -slump(t), drop: 8 * slump(t), armOut: -3 * slump(t), elbowIn: 4 * slump(t - 0.15) }) },
  { id: 'shrug', label: '肩をすくめる', seconds: 1.5, offset: t => ({ yaw: 0, pitch: 0, roll: 9 * shrug(t - 0.08) }), body: t => ({ shrug: shrug(t), lean: -shrug(t), armOut: 7 * shrug(t), elbowIn: -13 * shrug(t - 0.06) }) },
  { id: 'wave', label: '手を振る', seconds: 3.7, offset: t => ({ yaw: 0, pitch: -2 * greet(t - 0.1) + 0.8 * stroke(t, 0.3), roll: -5 * greet(t - 0.1) + 1.2 * stroke(t, 0.3) }), body: waveBody, hand: wave },
  { id: 'rock', label: 'ゆらゆら', seconds: 3.2, offset: t => ({ yaw: 0, pitch: 0, roll: 7 * rock(t - 0.15) }), body: t => ({ lean: 7 * rock(t) }) },
  { id: 'fuss', label: 'いやいや', seconds: 2, offset: t => ({ yaw: 16 * fuss(t - 0.09), pitch: 4 * hold(t, 0.2, 1.2, 0.4) }), body: t => ({ twist: 10 * fuss(t), shrug: 0.3 * hold(t, 0.2, 1.2, 0.4), armOut: 4 * hold(t, 0.2, 1.2, 0.4), elbowIn: 8 * hold(t, 0.2, 1.2, 0.4) }) },
  { id: 'turn', label: '体を回す', seconds: 3.2, offset: t => ({ yaw: 0, pitch: 0 }), body: t => ({ twist: 12 * Math.sin(2 * Math.PI * t / 3.2) }) }, // 体の回転だけの試験用。頭は動かさない(E29)
  // 体を大きく回す試験用(E31)。回した絵が大きい角度まであるときだけ見られる(研究用のつまみ「体のひねりの上限」を、試験ページが上げる)
  ...[24, 36, 48, 60, 75, 90].map(degrees => ({ id: 'turn' + degrees, label: `体を回す(${degrees}°)`, seconds: 3.2 + degrees / 20, offset: (t: number) => ({ yaw: 0, pitch: 0 }), body: (t: number) => ({ twist: degrees * Math.sin(2 * Math.PI * t / (3.2 + degrees / 20)) }) })),
  { id: 'jump', label: 'ぴょんと跳ねる', seconds: 1.4, offset: t => ({ yaw: 0, pitch: -6 * hopCurve(t - 0.07) }), body: t => ({ drop: -30 * hopCurve(t), shrug: 2 * Math.max(0, hopCurve(t - 0.1)), armOut: 12 * hold(t - 0.18, 0.16, 0.12, 0.45), elbowIn: -9 * hold(t - 0.22, 0.16, 0.12, 0.45) }) },
];

// 始めてから t 秒のしぐさを足した動き(元の値は変えない)
export function withGesture(motion: FaceMotion, gesture: HeadGesture, t: number): FaceMotion {
  let { yaw, pitch, roll } = gesture.offset(t);
  let result = { ...motion, headYaw: motion.headYaw + yaw, headPitch: motion.headPitch + pitch, headRoll: motion.headRoll + (roll || 0) };
  if (gesture.body) result.body = gesture.body(t);
  if (gesture.hand) result.hand = gesture.hand(t);
  return result;
}
