import { boneContact, boneJoints, jointScale, stepChain, bonePoints, boneStiff, paintedFollow, traceCenter, HAIR_WEIGHTS, headFollow, labSettingsOf, marksOf } from './puppet-renderer';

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

  it('固有の奥行き(hybrid)は、真偽値のときだけ読む。無ければ入らない(初期値の false のまま)', () => {
    expect(labSettingsOf({ shapes: true, hybrid: true })).toEqual({ shapes: true, hybrid: true });
    expect(labSettingsOf({ shapes: true, hybrid: 1 } as any)).toEqual({ shapes: true });
    expect('hybrid' in labSettingsOf({ shapes: true })).toBeFalse();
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

describe('puppet-renderer traceCenter', () => {
  // 幅 w・高さ h の画像に、行ごとに不透明な区間を置く
  const image = (w: number, h: number, runs: (y: number) => number[][]) => {
    let data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let [a, b] of runs(y)) for (let x = a; x <= b; x++) data[(y * w + x) * 4 + 3] = 255;
    return { width: w, height: h, data };
  };
  it('同じ高さに別の輪があっても、平均せずに一本の道筋を追う', () => {
    // 左の帯(x 10〜20)が上から下まで続き、下半分には右に別の輪(x 80〜90)がある
    let data = image(100, 100, y => y < 50 ? [[10, 20]] : [[10, 20], [80, 90]]);
    let points = traceCenter(data, 0, 0, 0, 99, 4);
    expect(points.length).toBe(5);
    for (let [x] of points) expect(Math.abs(x - 15)).toBeLessThan(3);
  });
  it('斜めに流れる髪は、高さごとにずれていく', () => {
    let data = image(100, 100, y => [[Math.round(y * 0.6), Math.round(y * 0.6) + 10]]);
    let points = traceCenter(data, 1000, 2000, 2000, 2099, 2);
    expect(points[0][1]).toBe(2000);
    expect(points[2][0] - points[0][0]).toBeGreaterThan(40);
  });
  it('肩に乗る所の揺れにくさは 0〜1、省略時は 0', () => {
    expect(boneContact(undefined)).toBe(0);
    expect(boneContact({ contact: 2 })).toBe(1);
    expect(boneContact({ contact: 0.4 })).toBe(0.4);
  });
});

describe('puppet-renderer 節の数(E10)', () => {
  // 横へ振ってから止めたときの、毛先までの曲がりの合計を、seconds 秒まで追う
  let swing = (joints: number, fps: number, seconds = 3, drive = (t: number) => t < 0.5 ? 0.2 : 0) => {
    let swings = Array.from({ length: joints }, () => ({ angle: 0, speed: 0 })), out: number[] = [], bend = jointScale(joints).bend;
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      stepChain(swings, drive((i + 1) / fps), 0.5, 1, 1 / fps, joints);
      out.push(swings.reduce((sum, item) => sum + item.angle, 0) * bend);
    }
    return out;
  };
  let peak = (list: number[]) => Math.max(...list.map(Math.abs));

  it('省略すると 0(以前の計算)、指定は 3〜12 に収める', () => {
    for (let bad of [undefined, {}, { joints: NaN }, { joints: '7' as any }]) expect(boneJoints(bad)).toBe(0);
    expect(boneJoints({ joints: 7 })).toBe(7);
    expect(boneJoints({ joints: 99 })).toBe(12);
    expect(jointScale(0)).toEqual({ bend: 1, spring: 1, damping: 1 });
    expect(jointScale(4).bend).toBeCloseTo(1, 9);
  });

  it('節を 7 にしても、毛先までの曲がりの合計はほぼ同じ', () => {
    expect(peak(swing(7, 60)) / peak(swing(4, 60))).toBeGreaterThan(0.85);
    expect(peak(swing(7, 60)) / peak(swing(4, 60))).toBeLessThan(1.15);
  });

  it('コマ数が違っても揺れが変わらず、止めれば収まる', () => {
    for (let joints of [4, 7, 12]) {
      let [a, b, c] = [30, 60, 120].map(fps => swing(joints, fps)), largest = peak(b);
      for (let t = 0.1; t < 3; t += 0.1) {
        let at = (list: number[], fps: number) => list[Math.round(t * fps) - 1];
        expect(Math.abs(at(a, 30) - at(b, 60))).toBeLessThan(largest * 0.12);
        expect(Math.abs(at(c, 120) - at(b, 60))).toBeLessThan(largest * 0.05);
      }
      expect(Math.abs(swing(joints, 20, 8).pop())).toBeLessThan(0.003); // 1コマが長くても発散しない
    }
  });
});
