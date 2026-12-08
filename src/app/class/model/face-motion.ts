// 顔の動き(数値)。手動で選ぶ表情とは別の入力として顔ウィンドウに渡す。
// 段階3では、Webカメラの認識結果を受け取った側が FaceMotionSource.set() を呼ぶだけで顔ウィンドウが動く。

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

// 外から届いた顔の動き(キャラクターごと)。途切れたら待機の動きに戻る
export class FaceMotionSource {
  private static motions: Map<string, { motion: FaceMotion, time: number }> = new Map();

  static set(characterIdentifier: string, motion: FaceMotion) {
    FaceMotionSource.motions.set(characterIdentifier, { motion: motion, time: performance.now() });
  }

  static get(characterIdentifier: string): FaceMotion {
    let received = FaceMotionSource.motions.get(characterIdentifier);
    return received && performance.now() - received.time < FRESH_MS ? received.motion : null;
  }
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
