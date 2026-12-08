// 顔の動き(数値)。手動で選ぶ表情とは別の入力として顔ウィンドウに渡す。
// Webカメラの認識結果は、受け取った側が FaceMotionSource.set() に渡す(face-link.ts)。

export interface FaceMotion {
  blinkLeft: number;  // 0〜1
  blinkRight: number;
  expressions: { [name: string]: number }; // 口の母音(aa など)や眉。表情名と強さ 0〜1
  eyeYaw: number;     // 度。正は画面の右向き
  eyePitch: number;   // 度。正は下向き
  headYaw: number;    // 度。正は画面の右向き
  headPitch: number;  // 度。正は下向き
  headRoll: number;   // 度。正は時計回り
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

  next(time: number, canBlink: boolean): FaceMotion {
    const duration = 0.16;
    if (this.blinkAt + duration < time) this.blinkAt = time + 2 + Math.random() * 3.5;
    let phase = (time - this.blinkAt) / duration;
    let blink = canBlink && 0 <= phase && phase <= 1 ? Math.min(1, Math.sin(phase * Math.PI) * 1.4) : 0;
    return {
      blinkLeft: blink,
      blinkRight: blink,
      expressions: {},
      eyeYaw: 0,
      eyePitch: 0,
      headYaw: Math.sin(time * 0.43) * 1.2,
      headPitch: Math.sin(time * 0.61) * 0.7,
      headRoll: Math.sin(time * 0.29) * 0.6,
    };
  }
}
