import { beatCurve, Bounce, BounceSettings, hopCurve, swayCurve } from './puppet-bounce';
import { cleanTuning, TUNING, tuningOf } from './puppet-tuning';

const LIVELY: BounceSettings = { hopBeat: 11, hopPace: 1.1, hopReact: 18, hopSway: 1.2, hopLead: 1, hopSquash: 1, hopHair: 1 };
type Frame = { hip: number, chest: number, head: number, lean: number };
const run = (bounce: Bounce, seconds: number, dt: number, settings = LIVELY, mouth = 0, face = '', mood = 1) => {
  let out: Frame[] = [];
  for (let i = 0, n = Math.round(seconds / dt); i < n; i++) { bounce.step(dt, settings, mouth, face, mood); out.push({ hip: bounce.hip, chest: bounce.chest, head: bounce.head, lean: bounce.lean }); }
  return out;
};
const lowest = (frames: Frame[], key: keyof Frame) => frames.reduce((best, frame, i) => frame[key] < frames[best][key] ? i : best, 0);

describe('puppet-bounce', () => {
  it('初期値では弾まない。E5 の動き(legacy)でも弾まない', () => {
    expect([TUNING.hopBeat, TUNING.hopReact, TUNING.hopSway]).toEqual([0, 0, 0]);
    let legacy = tuningOf({ tuning: { legacy: true } } as any);
    expect([legacy.hopBeat, legacy.hopReact, legacy.hopSway]).toEqual([0, 0, 0]);
    expect(cleanTuning({ hopBeat: 999, hopPace: NaN }).values).toEqual({ hopBeat: 30 });
  });

  it('拍は、元の位置から短く沈んでゆっくり戻り、つながる', () => {
    expect(beatCurve(0)).toBeCloseTo(0, 6);
    expect(beatCurve(0.34)).toBeCloseTo(-1, 6);
    expect(beatCurve(0.99999)).toBeCloseTo(0, 3);
    expect(swayCurve(0.34)).toBeCloseTo(1, 6);
    expect(swayCurve(1.34)).toBeCloseTo(-1, 6);
    expect(swayCurve(0)).toBeCloseTo(swayCurve(2), 6);
  });

  it('一度のはねは、沈んでから伸び上がり、0 に戻る。途中で急に飛ばない', () => {
    expect(hopCurve(0)).toBe(0);
    expect(hopCurve(0.17)).toBeLessThan(-0.7);
    expect(hopCurve(0.37)).toBeGreaterThan(0.05);
    expect(hopCurve(5)).toBe(0);
    for (let t = 0; t < 1.5; t += 0.005) expect(Math.abs(hopCurve(t + 0.005) - hopCurve(t))).toBeLessThan(0.06);
  });

  it('腰・胸・頭の順に、少しずつ遅れて沈む', () => {
    let pace = { ...LIVELY, hopReact: 0 }, frames = run(new Bounce(), 6, 1 / 120, pace).slice(-Math.round(120 / 1.1));
    let n = frames.length, after = (a: number, b: number) => ((b - a + n) % n) / 120;
    let hip = lowest(frames, 'hip'), chest = lowest(frames, 'chest'), head = lowest(frames, 'head');
    expect(after(hip, chest)).toBeGreaterThan(0.02);
    expect(after(hip, chest)).toBeLessThan(0.15);
    expect(after(chest, head)).toBeGreaterThan(0.02);
    expect(after(chest, head)).toBeLessThan(0.2);
  });

  it('遅れ 0 では、腰・胸・頭が同時に動く', () => {
    for (let frame of run(new Bounce(), 2, 1 / 60, { ...LIVELY, hopLead: 0 })) expect([frame.chest, frame.head]).toEqual([frame.hip, frame.hip]);
  });

  it('30fps と 120fps で同じ動きになり、大きさは設定の範囲に収まる', () => {
    let slow = new Bounce(), fast = new Bounce();
    let frames = run(slow, 4, 1 / 30); run(fast, 4, 1 / 120);
    expect(slow.hip).toBeCloseTo(fast.hip, 3);
    expect(slow.head).toBeCloseTo(fast.head, 3);
    for (let frame of frames) { expect(Math.abs(frame.head)).toBeLessThan(18); expect(Math.abs(frame.lean)).toBeLessThan(1.5); }
  });

  it('話し始めと表情の切り替えで一度だけはねる。開いた直後の表情や、話し続けでは、はねない', () => {
    let still = { ...LIVELY, hopBeat: 0, hopSway: 0 }, size = (frames: Frame[]) => Math.max(...frames.map(frame => Math.abs(frame.hip)));
    let bounce = new Bounce();
    expect(size(run(bounce, 1, 1 / 60, still, 0, 'happy'))).toBe(0);
    expect(size(run(bounce, 2.5, 1 / 60, still, 0, 'surprised'))).toBeGreaterThan(7);
    expect(size(run(bounce, 2.5, 1 / 60, still, 0.8, 'surprised'))).toBeGreaterThan(4);
    expect(size(run(bounce, 1, 1 / 60, still, 0.8, 'surprised'))).toBeLessThan(0.1);
  });

  it('沈んだ表情では控えめ。壊れた時間でも有限', () => {
    let calm = new Bounce(), lively = new Bounce(), depth = (frames: Frame[]) => Math.max(...frames.slice(120).map(frame => -frame.hip));
    expect(depth(run(calm, 4, 1 / 60, LIVELY, 0, '', 0.2))).toBeLessThan(depth(run(lively, 4, 1 / 60)) * 0.3);
    lively.step(NaN, LIVELY, 0, '');
    expect(Number.isFinite(lively.hip + lively.head + lively.lag + lively.tilt)).toBeTrue();
  });

  it('しぐさの間は、いまの拍を終えて元の位置で止まり、終わると再開する(E25)', () => {
    let bounce = new Bounce(), settings = { ...LIVELY, hopReact: 0 };
    run(bounce, 3.3, 1 / 60, settings); // 拍の途中まで
    let hold: number[] = [];
    for (let i = 0; i < 180; i++) { bounce.step(1 / 60, settings, 0, '', 1, true); hold.push(bounce.hip); }
    expect(Math.abs(hold[hold.length - 1])).toBeLessThan(0.02); // 元の位置で止まっている
    expect(Math.abs(hold[hold.length - 1] - hold[hold.length - 30])).toBeLessThan(0.005); // 動かない
    // 止める間に、拍と逆向きに急に動くことはない(いまの拍はそのまま戻る)
    let steps = hold.slice(1).map((value, i) => value - hold[i]);
    expect(Math.max(...steps.map(Math.abs))).toBeLessThan(1.2);
    let after = run(bounce, 2, 1 / 60, settings);
    expect(Math.min(...after.map(frame => frame.hip))).toBeLessThan(-3); // 再開すると、また沈む
  });
});
