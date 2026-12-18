import { delaunay, earMap, earMove, keepShape, parseShapeKeys, ShapeKeys, shapeWeights } from './puppet-shape';

// 顔5点・耳3点・首4点(下の2点は固定)の、架空の形状キー
function sample(): any {
  let points: [string, number, number, string, boolean][] = [
    ['top', 500, 100, 'face', false], ['left', 300, 400, 'face', false], ['right', 700, 400, 'face', false], ['chin', 500, 800, 'face', false],
    ['nose', 500, 450, 'face', false], ['eye_L_center', 400, 380, 'eye_pivot', false], ['eye_L_outer', 340, 370, 'face', false], ['eye_L_inner', 460, 385, 'face', false],
    ['ear_a', 250, 350, 'ear_L', false], ['ear_b', 220, 450, 'ear_L', false], ['ear_c', 280, 500, 'ear_L', false],
    ['neck_ul', 420, 760, 'neck', false], ['neck_ur', 580, 760, 'neck', false], ['neck_ll', 420, 900, 'neck', true], ['neck_lr', 580, 900, 'neck', true],
  ];
  let keys = [];
  for (let pitch of [-10, 0, 10]) for (let yaw of [-20, 0, 20]) {
    keys.push({
      yaw: yaw, pitch: pitch, targets: points.map(([id, x, y, group, fixed]) => fixed ? [x, y]
        : [x + yaw * (id === 'nose' ? 3 : 1.5) * (group === 'neck' ? 0.5 : 1), y - pitch * (id === 'chin' ? 4 : 1)]),
    });
  }
  return {
    schema: 'test-kf1/1', canvas: { width: 1000, height: 1000 }, psd_sha256: 'a'.repeat(64), manifest_sha256: 'b'.repeat(64),
    axes: { yaw: [-20, 0, 20], pitch: [-10, 0, 10], units: 'degrees', yawPositive: 'screen_right', pitchPositive: 'up' },
    controlPoints: points.map(([id, x, y, group, fixed]) => ({ id: id, source: [x, y], group: group, fixed: fixed, role: id.startsWith('eye') ? 'local_feature_anchor' : 'geometry_control' })),
    keyforms: keys, featureFrames: { eye_L: ['eye_L_outer', 'eye_L_inner', 'eye_L_center'] }, provenance: { note: 'ignored' },
  };
}
const CHECK = { width: 1000, height: 1000, psd: 'a'.repeat(64) };

describe('多視点の形状キー(KF1)', () => {
  it('正しいデータを読み、読めない・合わないデータは拒否する', () => {
    let read = parseShapeKeys(sample(), CHECK);
    expect(read.error).toBeNull();
    expect(read.data.keys.length).toBe(9);
    expect(read.data.points.find(point => point.id === 'eye_L_center').group).toBe('face');
    let broken = (change: (source: any) => void, check: any = CHECK) => { let source = sample(); change(source); return parseShapeKeys(source, check).error; };
    expect(broken(source => source.schema = 'other/1')).toContain('schema');
    expect(broken(() => {}, { ...CHECK, psd: 'c'.repeat(64) })).toContain('SHA-256');
    expect(broken(() => {}, { ...CHECK, width: 2048 })).toContain('キャンバス');
    expect(broken(source => source.controlPoints[1].id = 'top')).toContain('重なって');
    expect(broken(source => source.keyforms.pop())).toContain('足りません');
    expect(broken(source => source.keyforms[1] = { ...source.keyforms[0] })).toContain('重なって');
    expect(broken(source => source.keyforms[4].targets[0] = [501, 100])).toContain('正面');
    expect(broken(source => source.keyforms[0].targets[2] = [NaN, 1])).toContain('targets');
    expect(broken(source => source.keyforms[0].targets.pop())).toContain('targets');
    expect(broken(source => source.controlPoints[0].group = 'hair')).toContain('group');
    expect(parseShapeKeys(null, CHECK).error).toBeTruthy();
    // manifest の不一致は注意だけ
    let warned = parseShapeKeys(sample(), { ...CHECK, manifest: 'c'.repeat(64) });
    expect(warned.error).toBeNull();
    expect(warned.warnings.join()).toContain('manifest');
    // 固定の点が動いていたら、動かさないことにする
    let moved = sample();
    moved.keyforms[0].targets[13] = [430, 905];
    let fixed = parseShapeKeys(moved, CHECK);
    expect(fixed.data.keys.find(key => key.yaw === -20 && key.pitch === -10).targets[13]).toEqual([420, 900]);
  });

  it('角度の重みは、囲む4つのキーの双線形で、範囲の外へは延ばさない', () => {
    let data = parseShapeKeys(sample(), CHECK).data;
    let weights = shapeWeights(data, 10, 5).filter(item => item.weight);
    expect(weights.length).toBe(4);
    for (let item of weights) expect(item.weight).toBeCloseTo(0.25, 9);
    let names = weights.map(item => [data.keys[item.key].yaw, data.keys[item.key].pitch].join()).sort();
    expect(names).toEqual(['0,0', '0,10', '20,0', '20,10']);
    let outside = shapeWeights(data, 40, -30).filter(item => item.weight);
    expect(outside.length).toBe(1);
    expect([data.keys[outside[0].key].yaw, data.keys[outside[0].key].pitch]).toEqual([20, -10]);
  });

  it('キーの角度では、制御点が指定の位置に来る(区分線形・薄板スプラインとも)', () => {
    let data = parseShapeKeys(sample(), CHECK).data;
    for (let method of [0, 1]) {
      let keys = new ShapeKeys(data, 1);
      keys.method = method;
      for (let key of data.keys) {
        keys.pose(key.yaw, key.pitch);
        data.points.forEach((point, i) => {
          if (point.anchor) return; // 目の基準点は局所の枠だけに使う
          let out = [0, 0];
          keys.move(point.group, point.source[0], point.source[1], out);
          expect(point.source[0] + out[0]).toBeCloseTo(key.targets[i][0], 6);
          expect(point.source[1] + out[1]).toBeCloseTo(key.targets[i][1], 6);
        });
      }
      keys.pose(0, 0);
      let out = [0, 0];
      keys.move('face', 432, 517, out);
      expect(Math.hypot(out[0], out[1])).toBeLessThan(1e-9);
    }
  });

  it('区分線形は、点の変位の範囲を越えない(輪郭が膨らまない)', () => {
    let data = parseShapeKeys(sample(), CHECK).data, keys = new ShapeKeys(data, 1);
    keys.pose(20, 0);
    let moves = data.points.filter(point => point.group === 'face').map(point => { let out = [0, 0]; keys.move('face', point.source[0], point.source[1], out); return out[0]; });
    for (let x = 0; x <= 1000; x += 37) for (let y = 0; y <= 1000; y += 41) {
      let out = [0, 0];
      keys.move('face', x, y, out);
      expect(out[0]).toBeGreaterThanOrEqual(Math.min(...moves) - 1e-9);
      expect(out[0]).toBeLessThanOrEqual(Math.max(...moves) + 1e-9);
    }
  });

  it('角度を連続に変えると、位置も連続に変わる(キーの境目でも飛ばない)', () => {
    let data = parseShapeKeys(sample(), CHECK).data, keys = new ShapeKeys(data, 1), at = (yaw: number) => {
      keys.pose(yaw, 3);
      let out = [0, 0];
      keys.move('face', 480, 470, out);
      return out;
    };
    for (let yaw = -20; yaw < 20; yaw += 0.5) {
      let a = at(yaw), b = at(yaw + 0.5);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(2); // 0.5° で、いちばん大きく動く点(鼻)が 1.5px
    }
    let left = at(-1e-6), right = at(1e-6);
    expect(Math.hypot(left[0] - right[0], left[1] - right[1])).toBeLessThan(1e-4);
  });

  it('局所の枠は、枠の点に合い、枠の中では1次変換。基準点は顔の面の場に入れない', () => {
    let data = parseShapeKeys(sample(), CHECK).data, keys = new ShapeKeys(data, 1);
    expect(data.points.filter(point => point.anchor).map(point => point.id)).toEqual(['eye_L_center', 'eye_L_outer', 'eye_L_inner']);
    let key = data.keys.find(item => item.yaw === 20 && item.pitch === -10);
    keys.pose(20, -10);
    for (let id of ['eye_L_outer', 'eye_L_inner', 'eye_L_center']) {
      let i = data.points.findIndex(point => point.id === id), out = [0, 0];
      keys.moveFeature('eyeL', data.points[i].source[0], data.points[i].source[1], out);
      // 目頭・目尻を結ぶ向きと直角な向きは顔の面から取るので、一直線に無い中心の点の分だけ、最小二乗の誤差が残る
      expect(Math.abs(data.points[i].source[0] + out[0] - key.targets[i][0])).toBeLessThan(0.2);
      expect(Math.abs(data.points[i].source[1] + out[1] - key.targets[i][1])).toBeLessThan(0.2);
    }
    keys.pose(15, -7);
    let a = [0, 0], b = [0, 0], c = [0, 0];
    keys.moveFeature('eyeL', 380, 380, a); keys.moveFeature('eyeL', 420, 380, b); keys.moveFeature('eyeL', 400, 380, c);
    expect((a[0] + b[0]) / 2).toBeCloseTo(c[0], 6);
    expect((a[1] + b[1]) / 2).toBeCloseTo(c[1], 6);
  });

  it('首の固定の点は動かさず、耳(3点)は1次変換で動く', () => {
    let data = parseShapeKeys(sample(), CHECK).data, keys = new ShapeKeys(data, 1);
    keys.pose(20, 10);
    let out = [0, 0];
    keys.move('neck', 420, 900, out);
    expect(Math.hypot(out[0], out[1])).toBeLessThan(1e-9);
    expect(keys.neckBase).toBe(900);
    keys.move('ear_L', 250, 400, out);
    expect(out[0]).toBeCloseTo(30, 6);
    expect(out[1]).toBeCloseTo(-10, 6);
  });

  it('耳の形を保つ: 回転は残し、縦横の比を寄せ、面積比の下限を守る', () => {
    let det = (l: number[]) => l[0] * l[3] - l[1] * l[2];
    // 横だけ 0.3 に縮む → 形を保つ 0 なら同じ、1 なら縦横同じ比率(面積は同じ)
    let squeeze = [0.3, 0, 0, 1];
    keepShape(squeeze, 0, 0).forEach((v, i) => expect(v).toBeCloseTo(squeeze[i], 6));
    let even = keepShape(squeeze, 1, 0);
    expect(even[0]).toBeCloseTo(Math.sqrt(0.3), 6);
    expect(even[3]).toBeCloseTo(Math.sqrt(0.3), 6);
    expect(det(even)).toBeCloseTo(0.3, 6);
    // 下限 0.6: 面積比が 0.6 まで戻る
    expect(det(keepShape(squeeze, 0.5, 0.6))).toBeCloseTo(0.6, 6);
    // 回転は残る(30° 回して 0.5 倍 → 形を保っても 30°)
    let a = Math.PI / 6, turned = [0.5 * Math.cos(a), -0.5 * Math.sin(a), 0.5 * Math.sin(a), 0.5 * Math.cos(a)];
    let kept = keepShape(turned, 1, 0);
    for (let i = 0; i < 4; i++) expect(kept[i]).toBeCloseTo(turned[i], 6);
  });

  it('耳の付け根は顔の場に合い、離れると耳の写し方に戻る', () => {
    let a = [5, -0.6, 0, 2, 0, 0]; // 横に 0.4 倍、右へ 5・下へ 2
    let roots = [[100, 100], [100, 200]], moves = [[10, 1], [12, 3]];
    for (let mode of [1, 2]) {
      let map = earMap(a, roots, moves, [20, 150], 100, { mode: mode, keep: 0.7, least: 0.6 }), out = [0, 0];
      roots.forEach((root, i) => {
        earMove(map, root[0], root[1], out);
        expect(out[0]).toBeCloseTo(moves[i][0], 6);
        expect(out[1]).toBeCloseTo(moves[i][1], 6);
      });
      // 付け根から reach(大きさ × 0.9)より離れた所は、付け根の差を足さない
      earMove(map, -20, 150, out);
      let l = map.l, t = map.t;
      expect(out[0]).toBeCloseTo(l[0] * -20 + l[1] * 150 + t[0] + 20, 6);
    }
    // D: 付け根を顔に合わせると半分より縮む耳は、縮めずに、いちばん外の点を耳の場の位置に置く(付け根は顔の下に隠れるので合わせない)
    let far = earMap(a, roots, [[-60, 0], [-60, 0]], [20, 150], 100, { mode: 3, keep: 1, least: 0.6 }), at = [0, 0];
    expect(far.l[0] * far.l[3] - far.l[1] * far.l[2]).toBeGreaterThanOrEqual(0.6 - 1e-9);
    earMove(far, 20, 150, at);
    expect(20 + at[0]).toBeCloseTo(0.4 * 20 + 5, 6);
    expect(far.fix.every(f => Math.hypot(f[0], f[1]) < 1e-9)).toBeTrue();
    // mode 0 は耳の場そのまま
    let plain = earMap(a, roots, moves, [20, 150], 100, { mode: 0, keep: 0.7, least: 0.6 }), out = [0, 0];
    earMove(plain, 100, 100, out);
    expect(out[0]).toBeCloseTo(5 - 60, 6);
    expect(out[1]).toBeCloseTo(2, 6);
  });

  it('耳の付け根(role が attachment)は、耳の場に入れない', () => {
    let source = sample();
    source.controlPoints.push({ id: 'ear_L_root_upper', source: [280, 380], group: 'ear_L', role: 'attachment' });
    for (let key of source.keyforms) key.targets.push([280, 380]);
    let data = parseShapeKeys(source, CHECK).data, keys = new ShapeKeys(data, 1);
    expect(data.points[data.points.length - 1].root).toBeTrue();
    expect(keys.pointsOf('ear_L').length).toBe(3);
    expect(keys.rootsOf('ear_L')).toBeNull(); // 1点だけなら使わない
    keys.pose(20, 10);
    let out = [0, 0];
    keys.move('ear_L', 250, 400, out);
    expect(out[0]).toBeCloseTo(30, 6);
  });

  it('ドロネー分割は、点を全部使い、重ならない三角形を作る', () => {
    let xs = Float64Array.from([0, 10, 10, 0, 5]), ys = Float64Array.from([0, 0, 10, 10, 5]);
    let triangles = delaunay(xs, ys);
    expect(triangles.length).toBe(4);
    let area = triangles.reduce((sum, [a, b, c]) => sum + Math.abs((xs[b] - xs[a]) * (ys[c] - ys[a]) - (xs[c] - xs[a]) * (ys[b] - ys[a])) / 2, 0);
    expect(area).toBeCloseTo(100, 6);
  });

  it('.p2d に入れた形も、同じ検査を通って読める', () => {
    let data = parseShapeKeys(sample(), CHECK).data;
    let again = parseShapeKeys(JSON.parse(JSON.stringify(data)), { width: 1000, height: 1000 });
    expect(again.error).toBeNull();
    expect(again.data.keys).toEqual(data.keys);
    expect(again.data.points).toEqual(data.points);
  });

  it('耳の付け根の参考値(provenance)を読み、付け根の点が無いときに使う。.p2d に入れても残る', () => {
    let source = sample();
    source.provenance = { r4_ear_attachment_guides_psd_px: { ear_body_L: [[260, 460], [250, 360]], ear_body_R: [[1, 2]] } };
    let read = parseShapeKeys(source, CHECK);
    expect(read.error).toBeNull();
    expect(read.data.guides).toEqual({ L: [[260, 460], [250, 360]] }); // 2点でない R は読まない
    let keys = new ShapeKeys(read.data, 1);
    expect(keys.rootsOf('ear_L')).toEqual([[250, 360], [260, 460]]); // 上から順
    expect(keys.rootsOf('ear_R')).toBeNull();
    let again = parseShapeKeys(JSON.parse(JSON.stringify(read.data)), { width: 1000, height: 1000 });
    expect(again.data.guides).toEqual(read.data.guides);
    // 参考値が無いデータは、guides を持たない(E8.1 までと同じ形)
    expect('guides' in parseShapeKeys(sample(), CHECK).data).toBeFalse();
  });

  it('奥の耳(E8.2): far を渡すとその割合で滑らせ、lock で付け根を留める', () => {
    let a = [1, 0, 0, 1, 5, 2], roots = [[100, 100], [100, 200]], moves = [[-60, 0], [-60, 0]];
    let base = { mode: 3, keep: 1, least: 0.6 };
    // far を省くと E8.1 と同じ(縮み具合で決める)
    expect(earMap(a, roots, moves, [20, 150], 100, { ...base, lock: 0, depth: 1 })).toEqual(earMap(a, roots, moves, [20, 150], 100, base));
    // far 0 は、付け根を顔に合わせたまま
    let near = earMap(a, roots, moves, [20, 150], 100, { ...base, far: 0 }), out = [0, 0];
    expect(near.far).toBe(0);
    earMove(near, 100, 100, out);
    expect(out[0]).toBeCloseTo(-60, 6);
    // far 1・lock 1 は、滑らせても付け根を顔に留める
    let locked = earMap(a, roots, moves, [20, 150], 100, { ...base, far: 1, lock: 1 });
    earMove(locked, 100, 200, out);
    expect(out[0]).toBeCloseTo(-60, 6);
    expect(out[1]).toBeCloseTo(0, 6);
    // depth を大きくすると、いちばん外の点がより顔の側へ動く
    let one = earMap(a, roots, moves, [20, 150], 100, { ...base, far: 1, depth: 1 }), two = earMap(a, roots, moves, [20, 150], 100, { ...base, far: 1, depth: 1.5 });
    let p = [0, 0], q = [0, 0];
    earMove(one, 20, 150, p); earMove(two, 20, 150, q);
    expect(Math.abs(q[0] - p[0])).toBeGreaterThan(1);
  });
});
