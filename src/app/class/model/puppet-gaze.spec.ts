import { GazeFollow } from './puppet-gaze';
import { decodeMotion, encodeExtra, encodeMotion } from './face-link';
import { mixTracked } from './face-mix';
import { FaceMotion } from './face-motion';
import { toFaceMotion } from './face-tracking-map';
import { expressionShape, hasPuppetShape, PUPPET_EXPRESSION_NAMES, shapePace, speakingShape, withoutSmile } from './puppet-expression';

const ON = { gazeTurn: 1, gazeWander: 0 };

describe('puppet-gaze', () => {
  it('切ってあれば何も足さない', () => {
    let gaze = new GazeFollow();
    for (let i = 0; i < 60; i++) gaze.step(1 / 30, { gazeTurn: 0, gazeWander: 0 }, { yaw: 25, pitch: 10 }, 1);
    expect([gaze.eyeYaw, gaze.headYaw, gaze.headPitch, gaze.bodyYaw, gaze.bodyPitch]).toEqual([0, 0, 0, 0, 0]);
  });

  it('頭、体の順に遅れて同じ方へ向き、控えめな角度で止まる', () => {
    let gaze = new GazeFollow(), half = { head: 0, body: 0 };
    for (let i = 1; i <= 90; i++) {
      gaze.step(1 / 30, ON, { yaw: 25, pitch: 0 }, 0);
      if (!half.head && 5.6 < gaze.headYaw) half.head = i;
      if (!half.body && 4.5 < gaze.bodyYaw) half.body = i;
    }
    expect(half.head).toBeGreaterThan(2);
    expect(half.body).toBeGreaterThan(half.head);
    expect(gaze.headYaw).toBeCloseTo(11.25, 1);
    expect(gaze.bodyYaw).toBeCloseTo(9, 1);
    expect(gaze.eyeYaw).toBeLessThan(0); // 頭が向いた分、目は戻る
  });

  it('視線が戻ると、ちょうど 0 に戻る', () => {
    let gaze = new GazeFollow();
    for (let i = 0; i < 60; i++) gaze.step(1 / 30, ON, { yaw: -25, pitch: 15 }, 0);
    for (let i = 0; i < 150; i++) gaze.step(1 / 30, ON, { yaw: 0, pitch: 0 }, 0);
    expect([gaze.eyeYaw, gaze.headYaw, gaze.headPitch, gaze.bodyYaw, gaze.bodyPitch]).toEqual([0, 0, 0, 0, 0]);
  });

  it('待機中の目の動きは、範囲に収まり、カメラのとき(idle 0)は動かない', () => {
    let seed = 1, random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    let gaze = new GazeFollow(random), most = 0;
    for (let i = 0; i < 1800; i++) { gaze.step(1 / 30, { gazeTurn: 1, gazeWander: 1 }, { yaw: 0, pitch: 0 }, 1); most = Math.max(most, Math.abs(gaze.eyeYaw)); }
    expect(most).toBeGreaterThan(5);
    expect(most).toBeLessThan(20);
    let still = new GazeFollow(random);
    for (let i = 0; i < 300; i++) still.step(1 / 30, { gazeTurn: 1, gazeWander: 1 }, { yaw: 0, pitch: 0 }, 0);
    expect(still.eyeYaw).toBe(0);
  });

  it('値が壊れていても、有限のまま', () => {
    let gaze = new GazeFollow();
    for (let value of [NaN, Infinity, 1e9, 0]) gaze.step(value, ON, { yaw: value, pitch: value }, value);
    expect([gaze.eyeYaw, gaze.headYaw, gaze.bodyYaw, gaze.eyePitch].every(Number.isFinite)).toBeTrue();
  });
});

describe('表情と口(E14)', () => {
  let motion = (expressions: { [name: string]: number }): FaceMotion =>
    ({ blinkLeft: 0, blinkRight: 0, expressions: expressions, eyeYaw: 0, eyePitch: 0, headYaw: 0, headPitch: 0, headRoll: 0 });

  it('話している間は、口の開きを声に任せ、口角を残す', () => {
    let shape = expressionShape({ surprised_mouth: 1, happy_mouth: 1 }), spoken = speakingShape(shape, 1, 0.75);
    expect(spoken.mouthOpen).toBe(0);
    expect(spoken.corner).toBeCloseTo(shape.corner * 0.75, 5);
    expect(speakingShape(shape, 0, 0.75)).toBe(shape);
  });

  it('keepMouth では、話しても照れや笑顔の口を弱めない', () => {
    let mix = (keep: boolean) => mixTracked({ happy: 1, shy: 1 }, motion({ aa: 1 }), hasPuppetShape, () => ({ blink: true, mouth: true }), keep).manual;
    expect(mix(false)['happy_mouth']).toBe(0);
    expect(mix(true)['happy_mouth']).toBe(1);
    expect(mix(true)['shy']).toBe(1);
  });

  it('カメラの笑顔は口角を上げ、片側だけなら片側が上がる。切ってあれば使わない', () => {
    let both = { track_smile_L: 1, track_smile_R: 1 };
    expect(expressionShape({}, both)).toEqual(expressionShape({}));
    expect(expressionShape({}, both, 1).corner).toBeGreaterThan(0.8);
    expect(expressionShape({}, { track_smile_L: 1 }, 1).side).toBeGreaterThan(0.8); // 本人の左は、向かって右
    expect(expressionShape({}, { track_frown: 1 }, 1).corner).toBeLessThan(-0.7);
    expect(expressionShape({}, { track_wide: 1 }, 1).narrowL).toBeLessThan(0);
    expect(expressionShape({ sad: 1 }, both, 1).corner).toBe(expressionShape({ sad: 1 }).corner); // 手動が優先
  });

  it('黙って笑っても「い」の口に開かない', () => {
    expect(withoutSmile({ ih: 0.4, track_smile_L: 1, track_smile_R: 1 }, 1)['ih']).toBe(0);
    expect(withoutSmile({ ih: 0.4 }, 1)['ih']).toBe(0.4);
  });

  it('認識の値から笑顔を読み、普通の顔では 0', () => {
    let read = (shapes: { [name: string]: number }) => toFaceMotion({ shapes: shapes, yaw: 0, pitch: 0, roll: 0 }, null).expressions;
    expect(read({ mouthSmileLeft: 0.1, mouthSmileRight: 0.1 })['track_smile_L']).toBe(0);
    expect(read({ mouthSmileLeft: 0.8 })['track_smile_L']).toBeGreaterThan(0.9);
    expect(read({ mouthSmileLeft: 0.8 })['track_smile_R']).toBe(0);
  });

  it('送受信で値が保たれ、前の版の人のデータも読める', () => {
    let sent = motion({ aa: 1, track_smile_L: 1, track_frown: 0.5 });
    expect(encodeMotion(sent).length).toBe(15);
    let got = decodeMotion(encodeMotion(sent), encodeExtra(sent));
    expect(got.expressions['track_smile_L']).toBe(1);
    expect(got.expressions['track_frown']).toBeCloseTo(0.5, 2);
    expect(decodeMotion(encodeMotion(sent)).expressions['aa']).toBe(1);
  });

  it('カメラ用の値はボタンに出さない。目・眉・口・赤みの順に変わる', () => {
    expect(PUPPET_EXPRESSION_NAMES.some(name => name.startsWith('track_'))).toBeFalse();
    expect(shapePace('blush', 0)).toBe(0.09);
    let order = (['narrowL', 'browUp', 'corner', 'blush'] as const).map(key => shapePace(key, 1));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(Math.min(...(['narrowL', 'browUp'] as const).map(key => shapePace(key, 2)))).toBeGreaterThan(0);
  });
});
