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
// 手を振る: 前腕を外へ振り上げながら手の絵に入れ替え、少し行き過ぎて戻り、ゆったり 3 往復して、同じ道を下ろす
const wave = (t: number): HandPose => {
  let clamp = (v: number) => Math.min(1, Math.max(0, v)), rise = clamp((t - 0.12) / 0.36) - 1, fall = clamp((t - 2.55) / 0.27);
  return {
    name: 'wave',
    show: clamp((t - 0.12) / 0.07) * clamp((2.84 - t) / 0.07),
    turn: 45 * (1 - (1 + 2.4 * rise ** 3 + 1.4 * rise ** 2)) + 45 * fall * fall + 11 * Math.sin(2 * Math.PI * (t - 0.45) / 0.68) * hold(t - 0.45, 0.2, 1.6, 0.25),
    upper: 8 * hold(t, 0.35, 2.15, 0.45),
    lift: hold(t, 0.16, 2.6, 0.3),
  };
};
const greet = (t: number) => hold(t, 0.4, 2, 0.55);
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
  { id: 'wave', label: '手を振る', seconds: 3.1, offset: t => ({ yaw: 0, pitch: -2 * greet(t - 0.1), roll: -5 * greet(t - 0.1) }), body: t => ({ lean: 1.2 * greet(t), shrug: 0.12 * greet(t) }), hand: wave },
  { id: 'rock', label: 'ゆらゆら', seconds: 3.2, offset: t => ({ yaw: 0, pitch: 0, roll: 7 * rock(t - 0.15) }), body: t => ({ lean: 7 * rock(t) }) },
  { id: 'fuss', label: 'いやいや', seconds: 2, offset: t => ({ yaw: 16 * fuss(t - 0.09), pitch: 4 * hold(t, 0.2, 1.2, 0.4) }), body: t => ({ twist: 10 * fuss(t), shrug: 0.3 * hold(t, 0.2, 1.2, 0.4), armOut: 4 * hold(t, 0.2, 1.2, 0.4), elbowIn: 8 * hold(t, 0.2, 1.2, 0.4) }) },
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
