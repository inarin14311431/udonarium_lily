// 顔認識の結果(ARKit と同じ名前の 52 の値と頭の行列)を FaceMotion にする対応表。
// 見た目の調整はこのファイルだけを直せばよい。
// 左右は本人から見た側のまま対応させる(右目を閉じると、キャラクターの右目が閉じる)。
import { FaceMotion } from './face-motion';

export interface FaceReading {
  shapes: { [name: string]: number };
  yaw: number;   // 度。FaceMotion の headYaw と同じ向き
  pitch: number;
  roll: number;
}

const TUNE = {
  blinkOpen: 0.15,    // これ以下は開いた目
  blinkClosed: 0.55,  // これ以上は閉じた目
  blinkSquint: 0.2,   // 目を細める値をまばたきに足す割合
  blinkTogether: 0.2, // 左右の差がこれ以下ならそろえる(ウインクと区別する)
  jawFull: 0.45,      // jawOpen がこの値で口が全開
  eyeYawRange: 30,    // 度
  eyePitchRange: 25,
  headYawLimit: 35,
  headPitchLimit: 25,
  headRollLimit: 25,
  smile: [0.15, 0.55], // 笑顔: この値から始まり、さらにこの幅で最大
  frown: [0.12, 0.5],
  wide: [0.15, 0.5],   // 目の見開き
  // 前の値に対して新しい値を混ぜる割合(小さいほどなめらか)
  smooth: { blink: 0.75, mouth: 0.65, brow: 0.35, eye: 0.5, head: 0.4 },
};

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

// MediaPipe の変換行列(列優先の 4x4)から頭の向きを取り出す
export function readHeadAngles(matrix: ArrayLike<number>): { yaw: number, pitch: number, roll: number } {
  const DEG = 180 / Math.PI;
  let length = Math.hypot(matrix[8], matrix[9], matrix[10]) || 1;
  return {
    yaw: Math.atan2(matrix[8], matrix[10]) * DEG,
    pitch: Math.asin(clamp(-matrix[9] / length, -1, 1)) * DEG,
    roll: -Math.atan2(matrix[1], matrix[5]) * DEG,
  };
}

// baseline は「正面を向いて普通の顔」のときの読み取り。なければ補正しない
export function toFaceMotion(reading: FaceReading, baseline: FaceReading): FaceMotion {
  let raw = (name: string) => reading.shapes[name] || 0;
  let base = (name: string) => baseline?.shapes[name] || 0;
  // 普通の顔を 0 にして、残りの範囲を 0〜1 に広げる
  let value = (name: string) => clamp((raw(name) - base(name)) / Math.max(0.2, 1 - base(name)));
  let both = (name: string) => (value(name + 'Left') + value(name + 'Right')) / 2;

  let blink = (side: 'Left' | 'Right') => {
    let open = clamp(Math.max(TUNE.blinkOpen, base('eyeBlink' + side) + 0.1), 0, TUNE.blinkClosed - 0.1);
    let closing = raw('eyeBlink' + side) + TUNE.blinkSquint * value('eyeSquint' + side);
    return clamp((closing - open) / (TUNE.blinkClosed - open));
  };
  let blinkLeft = blink('Left');
  let blinkRight = blink('Right');
  // 両目とも閉じかけているときだけそろえる。片目だけの弱いウインクを両目に分けない
  if (Math.min(blinkLeft, blinkRight) > 0 && Math.abs(blinkLeft - blinkRight) < TUNE.blinkTogether) {
    blinkLeft = blinkRight = (blinkLeft + blinkRight) / 2;
  }

  // 口: 開き具合を母音に分ける
  let open = clamp(value('jawOpen') / TUNE.jawFull);
  let oh = clamp(value('mouthFunnel') * 1.6) * open;
  let ee = clamp(both('mouthStretch') * 2) * open;
  let ou = clamp((value('mouthPucker') - 0.3) * 2) * (1 - oh);
  let ih = clamp(both('mouthSmile') + both('mouthStretch') - 0.3) * 0.8 * (1 - open) * (1 - ou);
  let aa = clamp(open - oh - ee);

  // 口角と目の見開き(2Dの顔だけが使う。puppet-expression.ts の TRACKED_NAMES)
  let beyond = (amount: number, [from, width]: number[]) => clamp((amount - from) / width);

  // 眉
  let inner = value('browInnerUp');
  let outer = both('browOuterUp');

  // 目線(正は画面の右 = キャラクターの左、下)
  let look = (shapes: (name: string) => number) => ({
    yaw: (shapes('eyeLookOutLeft') + shapes('eyeLookInRight') - shapes('eyeLookInLeft') - shapes('eyeLookOutRight')) / 2,
    pitch: (shapes('eyeLookDownLeft') + shapes('eyeLookDownRight') - shapes('eyeLookUpLeft') - shapes('eyeLookUpRight')) / 2,
  });
  let eye = look(raw);
  let neutralEye = look(base);

  return {
    blinkLeft: blinkLeft,
    blinkRight: blinkRight,
    expressions: {
      aa: aa, ih: ih, ou: ou, ee: ee, oh: oh,
      brow_surprised: clamp((inner + outer) / 2 * 1.6 - 0.1),
      brow_angry: clamp(both('browDown') * 1.8 - 0.15),
      brow_sad: clamp((inner - outer) * 1.8 - 0.15),
      track_smile_L: beyond(value('mouthSmileLeft'), TUNE.smile),
      track_smile_R: beyond(value('mouthSmileRight'), TUNE.smile),
      track_frown: beyond(both('mouthFrown'), TUNE.frown),
      track_wide: beyond(both('eyeWide'), TUNE.wide),
    },
    eyeYaw: (eye.yaw - neutralEye.yaw) * TUNE.eyeYawRange,
    eyePitch: (eye.pitch - neutralEye.pitch) * TUNE.eyePitchRange,
    headYaw: clamp(reading.yaw - (baseline?.yaw || 0), -TUNE.headYawLimit, TUNE.headYawLimit),
    headPitch: clamp(reading.pitch - (baseline?.pitch || 0), -TUNE.headPitchLimit, TUNE.headPitchLimit),
    headRoll: clamp(reading.roll - (baseline?.roll || 0), -TUNE.headRollLimit, TUNE.headRollLimit),
  };
}

export function smoothMotion(previous: FaceMotion, next: FaceMotion): FaceMotion {
  if (!previous) return next;
  let mix = (a: number, b: number, rate: number) => (a || 0) + (b - (a || 0)) * rate;
  let expressions: { [name: string]: number } = {};
  for (let name of Object.keys(next.expressions)) {
    expressions[name] = mix(previous.expressions[name], next.expressions[name],
      name.startsWith('brow_') ? TUNE.smooth.brow : TUNE.smooth.mouth);
  }
  return {
    blinkLeft: mix(previous.blinkLeft, next.blinkLeft, TUNE.smooth.blink),
    blinkRight: mix(previous.blinkRight, next.blinkRight, TUNE.smooth.blink),
    expressions: expressions,
    eyeYaw: mix(previous.eyeYaw, next.eyeYaw, TUNE.smooth.eye),
    eyePitch: mix(previous.eyePitch, next.eyePitch, TUNE.smooth.eye),
    headYaw: mix(previous.headYaw, next.headYaw, TUNE.smooth.head),
    headPitch: mix(previous.headPitch, next.headPitch, TUNE.smooth.head),
    headRoll: mix(previous.headRoll, next.headRoll, TUNE.smooth.head),
  };
}
