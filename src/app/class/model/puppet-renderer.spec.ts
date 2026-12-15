import { headFollow } from './puppet-renderer';

describe('puppet-renderer headFollow', () => {
  const pivotY = 800;      // 顎の高さ
  const neckBottomY = 950; // 首の下端

  it('顎より上は頭と一体で動く', () => {
    for (let role of ['face', 'neck', 'hairBack', 'hairSide', 'ear', 'brow'] as const) {
      expect(headFollow(role, pivotY - 100, pivotY, neckBottomY)).toBe(1);
    }
  });

  it('首は下ほど弱まり、下端では体に残る', () => {
    let middle = headFollow('neck', (pivotY + neckBottomY) / 2, pivotY, neckBottomY);
    expect(middle).toBeLessThan(0.5);
    expect(headFollow('neck', neckBottomY, pivotY, neckBottomY)).toBe(0);
    expect(headFollow('neck', neckBottomY + 200, pivotY, neckBottomY)).toBe(0);
  });

  it('肩にかかる髪は下でも少しだけ付いてくる', () => {
    expect(headFollow('hairBack', neckBottomY + 200, pivotY, neckBottomY)).toBeCloseTo(0.35);
    expect(headFollow('hairSide', neckBottomY + 200, pivotY, neckBottomY)).toBeCloseTo(0.45);
    expect(headFollow('hairBack', pivotY + 30, pivotY, neckBottomY)).toBeGreaterThan(0.9);
  });

  it('体は頭の動きに追随しない', () => {
    expect(headFollow('body', pivotY - 100, pivotY, neckBottomY)).toBe(0);
    expect(headFollow('body', neckBottomY + 200, pivotY, neckBottomY)).toBe(0);
  });
});
