import { bonePoints, boneStiff, paintedFollow, HAIR_WEIGHTS, headFollow, labSettingsOf, marksOf } from './puppet-renderer';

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

describe('puppet-renderer labSettingsOf', () => {
  it('無ければ何も変えない', () => {
    expect(labSettingsOf(undefined)).toEqual({});
    expect(labSettingsOf(null)).toEqual({});
  });

  it('知っている項目だけを、範囲に収めて読む', () => {
    let out = labSettingsOf({ shapes: true, earMode: 2.7, hairStick: 3, earLeast: 0, seams: 'yes', solo: 'face', hairWeights: { side: 0.5, front: 9 } } as any);
    expect(out['shapes']).toBeTrue();
    expect(out['earMode']).toBe(3);
    expect(out['hairStick']).toBe(1);
    expect(out['earLeast']).toBe(0.2);
    expect('seams' in out).toBeFalse();
    expect('solo' in out).toBeFalse();
    expect(out['hairWeights']).toEqual({ ...HAIR_WEIGHTS, side: 0.5, front: 1 });
  });
});

describe('puppet-renderer marksOf', () => {
  const size = { w: 2048, h: 2048 };
  it('目印が無い・壊れていると、何も上書きしない', () => {
    expect(marksOf(null, size)).toEqual({});
    expect(marksOf({ jaw: 'x', pivot: [1], ears: { L: [[1, 2]] } }, size)).toEqual({});
  });
  it('数で、キャンバスの近くにある点だけを使う', () => {
    let marks = marksOf({ jaw: 946, neck: 99999, pivot: [1046, 1022], ears: { R: [[1291, 704], [1283, 800]], L: [[1, 2], [NaN, 3]] }, other: 1 }, size);
    expect(marks).toEqual({ jaw: 946, pivot: [1046, 1022], ears: { R: [[1291, 704], [1283, 800]] } });
  });
});

describe('puppet-renderer bonePoints', () => {
  const size = { w: 2048, h: 2048 };
  it('節の指定が無い・2 点未満なら、自動(null)', () => {
    expect(bonePoints(undefined, size)).toBeNull();
    expect(bonePoints({ points: [[10, 20]] }, size)).toBeNull();
    expect(bonePoints({ points: [[10, NaN], [3, 4]] as any }, size)).toBeNull();
  });
  it('上から下へ並べ直し、近すぎる節は一つにする', () => {
    expect(bonePoints({ points: [[5, 900], [1, 100], [2, 101], [3, 500]] }, size)).toEqual([[1, 100], [3, 500], [5, 900]]);
  });
  it('硬さは 0〜1、省略時は 0.5', () => {
    expect(boneStiff(undefined)).toBe(0.5);
    expect(boneStiff({ stiff: 3 })).toBe(1);
    expect(boneStiff({ stiff: -1 })).toBe(0);
  });
});

describe('puppet-renderer paintedFollow', () => {
  const layer: any = { x: 100, y: 200, w: 100, h: 100 };
  it('塗りが無い・枠の外・形が壊れていれば、自動の量のまま', () => {
    expect(paintedFollow({ ...layer }, 150, 250, 0.4)).toBe(0.4);
    let paint = { cols: 1, rows: 1, value: [0, 0, 0, 0], amount: [1, 1, 1, 1] };
    expect(paintedFollow({ ...layer, paint }, 50, 250, 0.4)).toBe(0.4);
    expect(paintedFollow({ ...layer, paint: { ...paint, value: [0] } }, 150, 250, 0.4)).toBe(0.4);
  });
  it('塗った量を効きの割合で混ぜ、格子の間は直線で補う', () => {
    let paint = { cols: 1, rows: 1, value: [0, 1, 0, 1], amount: [1, 1, 1, 1] };
    expect(paintedFollow({ ...layer, paint }, 100, 200, 0.4)).toBe(0);
    expect(paintedFollow({ ...layer, paint }, 150, 250, 0.4)).toBeCloseTo(0.5, 5);
    let half = { cols: 1, rows: 1, value: [1, 1, 1, 1], amount: [0.5, 0.5, 0.5, 0.5] };
    expect(paintedFollow({ ...layer, paint: half }, 150, 250, 0.4)).toBeCloseTo(0.7, 5);
  });
});
