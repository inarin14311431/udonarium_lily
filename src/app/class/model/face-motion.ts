// 顔の動き(数値)。手動で選ぶ表情とは別の入力として顔ウィンドウに渡す。
// Webカメラの認識結果は、受け取った側が FaceMotionSource.set() に渡す(face-link.ts)。

import { HandPose } from './puppet-arm';
import { BodyPose } from './puppet-body';

export interface FaceMotion {
  blinkLeft: number;  // 0〜1
  blinkRight: number;
  expressions: { [name: string]: number }; // 口の母音(aa など)や眉。表情名と強さ 0〜1
  eyeYaw: number;     // 度。正は画面の右向き
  eyePitch: number;   // 度。正は下向き
  headYaw: number;    // 度。正は画面の右向き
  headPitch: number;  // 度。正は下向き
  headRoll: number;   // 度。正は時計回り
  idle?: number;      // 待機の動きの割合。カメラで動かしているときは無し(2Dの顔の、待機中の目の動きに使う)
  body?: Partial<BodyPose>; // しぐさが足す体の姿勢(2Dの顔だけが使う)
  hand?: HandPose; // しぐさが出す手のポーズ(その絵がある 2Dの顔だけが使う)
}

const FRESH_MS = 1000;
const FOLLOW_MS = 40; // 届いた値に近づく速さ

// 外から届いた顔の動き(キャラクターごと)。途切れたら待機の動きに戻る
export class FaceMotionSource {
  private static motions: Map<string, { motion: FaceMotion, time: number, shown: FaceMotion, shownAt: number }> = new Map();

  static set(characterIdentifier: string, motion: FaceMotion) {
    let previous = FaceMotionSource.motions.get(characterIdentifier);
    let now = performance.now();
    let fresh = previous && now - previous.time < FRESH_MS;
    FaceMotionSource.motions.set(characterIdentifier, {
      motion: motion, time: now, shown: fresh ? previous.shown : motion, shownAt: fresh ? previous.shownAt : now,
    });
  }

  // 届く間隔より細かく描けるように、届いた値へなめらかに近づけた値を返す
  static get(characterIdentifier: string): FaceMotion {
    let received = FaceMotionSource.motions.get(characterIdentifier);
    let now = performance.now();
    if (!received || FRESH_MS <= now - received.time) return null;
    received.shown = approach(received.shown, received.motion, 1 - Math.exp(-(now - received.shownAt) / FOLLOW_MS));
    received.shownAt = now;
    return received.shown;
  }
}

function approach(from: FaceMotion, to: FaceMotion, rate: number): FaceMotion {
  let mix = (a: number, b: number) => (a || 0) + (b - (a || 0)) * rate;
  let expressions: { [name: string]: number } = {};
  for (let name of Object.keys(to.expressions)) expressions[name] = mix(from.expressions[name], to.expressions[name]);
  return {
    blinkLeft: mix(from.blinkLeft, to.blinkLeft),
    blinkRight: mix(from.blinkRight, to.blinkRight),
    expressions: expressions,
    eyeYaw: mix(from.eyeYaw, to.eyeYaw),
    eyePitch: mix(from.eyePitch, to.eyePitch),
    headYaw: mix(from.headYaw, to.headYaw),
    headPitch: mix(from.headPitch, to.headPitch),
    headRoll: mix(from.headRoll, to.headRoll),
  };
}

// 外からの入力がないときの、自動まばたきとわずかな首の揺れ
export class IdleMotion {
  private blinkAt = 0;

  // calm: 落ち着いた様子(まばたきを減らしてゆっくりにし、首の揺れを小さくする)
  next(time: number, canBlink: boolean, calm = false): FaceMotion {
    const duration = calm ? 0.22 : 0.16;
    if (this.blinkAt + duration < time) this.blinkAt = time + (calm ? 4 + Math.random() * 4 : 2 + Math.random() * 3.5);
    let phase = (time - this.blinkAt) / duration;
    let sway = calm ? 0.5 : 1;
    let blink = canBlink && 0 <= phase && phase <= 1 ? Math.min(1, Math.sin(phase * Math.PI) * 1.4) : 0;
    return {
      blinkLeft: blink,
      blinkRight: blink,
      expressions: {},
      eyeYaw: 0,
      eyePitch: 0,
      headYaw: Math.sin(time * 0.43) * 1.2 * sway,
      headPitch: Math.sin(time * 0.61) * 0.7 * sway,
      headRoll: Math.sin(time * 0.29) * 0.6 * sway,
      idle: calm ? 0.35 : 1,
    };
  }
}

// 表情のプリセットに付いた頭の向き・視線を、なめらかに足す(切り替えても急に動かない)
export class PoseBlend {
  private now = { headPitch: 0, headRoll: 0, eyePitch: 0, eyeYaw: 0 };

  apply(motion: FaceMotion, pose: { headPitch?: number, headRoll?: number, eyePitch?: number, eyeYaw?: number } | null, delta: number, weight = 1): FaceMotion {
    let rate = 1 - Math.exp(-Math.max(0, delta) / 0.35);
    let result = { ...motion };
    for (let key of Object.keys(this.now) as (keyof PoseBlend['now'])[]) {
      this.now[key] += ((pose?.[key] || 0) * weight - this.now[key]) * rate;
      result[key] += this.now[key];
    }
    return result;
  }
}
