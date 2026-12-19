import { beatCurve, Bounce, BounceSettings, hopCurve } from './puppet-bounce';
import { cleanTuning, TUNING, tuningOf } from './puppet-tuning';

const LIVELY: BounceSettings = { hopBeat: 7, hopPace: 1.1, hopReact: 14, hopSquash: 1, hopHair: 1 };
const run = (bounce: Bounce, seconds: number, dt: number, settings = LIVELY, mouth = 0, face = '', mood = 1) => {
  let heights: number[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) { bounce.step(dt, settings, mouth, face, mood); heights.push(bounce.height); }
  return heights;
};

describe('puppet-bounce', () => {
  it('初期値では弾まない。E5 の動き(legacy)でも弾まない', () => {
    expect([TUNING.hopBeat, TUNING.hopReact]).toEqual([0, 0]);
    let legacy = tuningOf({ tuning: { legacy: true } } as any);
    expect([legacy.hopBeat, legacy.hopReact]).toEqual([0, 0]);
    expect(cleanTuning({ hopBeat: 999, hopPace: NaN }).values).toEqual({ hopBeat: 30 });
  });

  it('一度のはねは、沈んでから跳び、0 に戻る。途中で急に飛ばない', () => {
    expect(hopCurve(0)).toBe(0);
    expect(hopCurve(0.08)).toBeLessThan(-0.2);
    expect(hopCurve(0.33)).toBeGreaterThan(0.95);
    expect(hopCurve(5)).toBe(0);
    expect(hopCurve(Infinity)).toBe(0);
    for (let t = 0; t < 1.5; t += 0.005) expect(Math.abs(hopCurve(t + 0.005) - hopCurve(t))).toBeLessThan(0.06);
  });

  it('拍は平均 0 で、1 周でつながる', () => {
    let sum = 0;
    for (let i = 0; i < 1000; i++) sum += beatCurve(i / 1000);
    expect(sum / 1000).toBeCloseTo(0, 2);
    expect(beatCurve(0)).toBeCloseTo(beatCurve(1), 6);
  });

  it('弾む高さは設定の範囲に収まり、髪は遅れてついてくる', () => {
    let bounce = new Bounce(), heights = run(bounce, 6, 1 / 60).slice(180);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(4);
    expect(Math.max(...heights.map(Math.abs))).toBeLessThan(7);
    expect(Math.abs(bounce.lag)).toBeLessThan(14);
  });

  it('30fps と 120fps で、ほぼ同じ動きになる', () => {
    let slow = new Bounce(), fast = new Bounce();
    run(slow, 3.3, 1 / 30); run(fast, 3.3, 1 / 120);
    expect(Math.abs(slow.height - fast.height)).toBeLessThan(0.7);
    expect(Math.abs(slow.lag - fast.lag)).toBeLessThan(1.5);
  });

  it('話し始めと表情の切り替えで一度だけはねる。開いた直後の表情や、話し続けでは、はねない', () => {
    let still = { ...LIVELY, hopBeat: 0 };
    let bounce = new Bounce();
    expect(Math.max(...run(bounce, 1, 1 / 60, still, 0, 'happy'))).toBe(0);
    expect(Math.max(...run(bounce, 1.4, 1 / 60, still, 0, 'surprised'))).toBeGreaterThan(10);
    expect(Math.max(...run(bounce, 1.4, 1 / 60, still, 0.8, 'surprised'))).toBeGreaterThan(5);
    expect(Math.max(...run(bounce, 1, 1 / 60, still, 0.8, 'surprised').map(Math.abs))).toBeLessThan(0.1);
  });

  it('沈んだ表情では控えめ。壊れた時間でも有限', () => {
    let calm = new Bounce(), lively = new Bounce();
    let a = run(calm, 4, 1 / 60, LIVELY, 0, '', 0.2).slice(120), b = run(lively, 4, 1 / 60).slice(120);
    expect(Math.max(...a)).toBeLessThan(Math.max(...b) * 0.3);
    lively.step(NaN, LIVELY, 0, '');
    expect(Number.isFinite(lively.height + lively.lag)).toBeTrue();
  });
});
