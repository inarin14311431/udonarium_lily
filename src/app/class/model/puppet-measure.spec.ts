import { rangeOf, relative, summarize, tremorOf, Tracks } from './puppet-measure';

describe('動きの測定(E25)', () => {
  let times = Array.from({ length: 240 }, (_, i) => i / 60);
  let wave = (amount: number, hz = 0.8) => times.map(t => amount * Math.sin(2 * Math.PI * hz * t));
  let flat = () => times.map(() => 0);

  it('動いた範囲は最大と最小の差', () => {
    expect(rangeOf([1, -2, 3])).toBe(5);
    expect(rangeOf([])).toBe(0);
  });

  it('なだらかな動きの震えは小さく、コマごとの細かい出入りは大きい', () => {
    let smooth = wave(1), jitter = smooth.map((value, i) => value + (i % 2 ? 0.1 : -0.1));
    expect(tremorOf(smooth)).toBeLessThan(0.02);
    expect(tremorOf(jitter)).toBeGreaterThan(0.08);
  });

  it('基準からの差を、顔の幅の % にする', () => {
    expect(relative([110, 90], 100, 200)).toEqual([5, -5]);
  });

  it('輪郭が動かず中心だけ動けばひねり(0 に近い)、輪郭ごと動けば横揺れ(1 に近い)', () => {
    let make = (center: number, edge: number): Tracks => ({ unit: 100, y: { chestC: flat(), chestL: flat(), chestR: flat() },
      x: { chestC: wave(center), chestL: wave(edge), chestR: wave(edge) } });
    expect(summarize(make(2, 0.2)).sway).toBeCloseTo(0.1, 2);
    expect(summarize(make(2, 2)).sway).toBeCloseTo(1, 2);
    expect(summarize(make(0, 0)).sway).toBe(0);
  });

  it('肩の動きと震えは、左右の肩の大きい方', () => {
    let tracks: Tracks = { unit: 100, x: { shoulderL: wave(0.5), shoulderR: wave(1) }, y: { shoulderL: flat(), shoulderR: flat() } };
    let stat = summarize(tracks);
    expect(stat.shoulder).toBeCloseTo(2, 1);
    expect(summarize(tracks, 120).points.length).toBe(2);
  });
});
