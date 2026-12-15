import { mixTracked } from './face-mix';
import { FaceMotion } from './face-motion';
import { expressionShape, hasPuppetShape } from './puppet-expression';

function motion(partial: Partial<FaceMotion> = {}): FaceMotion {
  return {
    blinkLeft: 0, blinkRight: 0, expressions: {},
    eyeYaw: 0, eyePitch: 0, headYaw: 0, headPitch: 0, headRoll: 0,
    ...partial,
  };
}

describe('face-mix', () => {
  it('カメラ併用でも手動の「閉じる」は弱まらず、カメラのまばたきは止まる', () => {
    let result = mixTracked(
      { blink: 1 },
      motion({ blinkLeft: 0.9, blinkRight: 0.9, expressions: { aa: 1 } }),
      name => hasPuppetShape(name),
      () => ({ blink: true, mouth: true }),
    );
    expect(result.manual['blink']).toBe(1);
    expect(result.motion.blinkLeft).toBe(0);
    expect(result.motion.blinkRight).toBe(0);
    // 2Dの顔の形としても目が閉じる
    let shape = expressionShape(result.manual, result.motion.expressions);
    expect(shape.closeL).toBe(1);
    expect(shape.closeR).toBe(1);
  });

  it('にっこり閉じ目・照れ・眠いが形のない部品名に分解されて消えない', () => {
    for (let name of ['blink_smile', 'shy', 'sleepy', 'relaxed_eye']) {
      let result = mixTracked(
        { [name]: 1 },
        motion({ blinkLeft: 0.5, blinkRight: 0.5, expressions: { aa: 0.8 } }),
        candidate => hasPuppetShape(candidate),
        () => ({ blink: true, mouth: true }),
      );
      expect(Object.keys(result.manual)).toEqual([name]);
    }
    expect(hasPuppetShape('blink_smile_eye')).toBeFalse();
    expect(hasPuppetShape('happy_eye')).toBeTrue();
  });

  it('笑顔は目・口・眉の部品に分かれ、まばたきと口で弱まる', () => {
    let result = mixTracked(
      { happy: 1 },
      motion({ blinkLeft: 1, blinkRight: 1, expressions: { aa: 1 } }),
      name => hasPuppetShape(name),
      () => ({ blink: true, mouth: true }),
    );
    expect(result.manual['happy_eye']).toBe(0);
    expect(result.manual['happy_mouth']).toBe(0);
    expect(result.manual['brow_happy']).toBe(1);
  });
});
