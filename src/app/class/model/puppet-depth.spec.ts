import { DepthBasis, DepthSpace, estimateDepth, parseDepthProfile, projectPoint } from './puppet-depth';
import { faceDepth, makeHead } from './puppet-head';
import { parseShapeKeys, ShapeKeyData, ShapeKeys } from './puppet-shape';

// 汎用の頭とは違う奥行きの、架空の顔。キーの位置は、土台の式で回した位置(＋ bend の絵らしいずれ)から作る
const HEAD = makeHead({ x: 300, y: 200, w: 400, h: 600 });
const SPACE: DepthSpace = { head: HEAD, relief: 1, yawMax: 28, pitchMax: 14, drift: 12, scale: 1 };
const DEPTHS: { [id: string]: [number, number, number, string, string] } = {
  top: [500, 210, 0.2, 'face', ''], left: [305, 450, 0.1, 'face', ''], right: [695, 450, 0.12, 'face', ''], cheekL: [330, 620, 0.3, 'face', ''], cheekR: [670, 620, 0.28, 'face', ''],
  chin: [500, 795, 0.6, 'face', ''], nose_tip: [500, 560, 0.8, 'face', ''],
  eye_L_outer: [360, 480, 0.4, 'face', 'local_feature_anchor'], eye_L_inner: [460, 490, 0.55, 'face', 'local_feature_anchor'],
  ear_a: [300, 430, -0.1, 'ear_L', ''], ear_b: [270, 500, -0.15, 'ear_L', ''], ear_c: [310, 560, 0, 'ear_L', ''],
  neck_u: [450, 760, 0, 'neck', ''], neck_l: [450, 900, 0, 'neck', 'fixed'], neck_r: [550, 900, 0, 'neck', 'fixed'],
};
function shapes(level = 0, bend = 0): ShapeKeyData {
  let ids = Object.keys(DEPTHS), keys = [];
  for (let pitch of [-10, 0, 10]) for (let yaw of [-20, 0, 20]) keys.push({
    yaw: yaw, pitch: pitch, targets: ids.map((id, i) => {
      let [x, y, z, , role] = DEPTHS[id], out = [x, y];
      if (role !== 'fixed') projectPoint({ ...SPACE, level: level }, x, y, z, yaw, pitch, out);
      let off = role === 'fixed' || !yaw && !pitch ? 0 : bend * Math.sin(i * 2.3 + yaw);
      return [out[0] + off, out[1] - off];
    }),
  });
  let read = parseShapeKeys({
    schema: 'test-kf1/1', canvas: { width: 1000, height: 1000 }, psd_sha256: 'a'.repeat(64), axes: { yaw: [-20, 0, 20], pitch: [-10, 0, 10] },
    controlPoints: ids.map(id => ({ id: id, source: DEPTHS[id].slice(0, 2), group: DEPTHS[id][3], fixed: DEPTHS[id][4] === 'fixed', role: DEPTHS[id][4] })),
    keyforms: keys, featureFrames: { eye_L: ['eye_L_outer', 'eye_L_inner'] },
  }, { width: 1000, height: 1000 });
  expect(read.error).toBeNull();
  return read.data;
}
const corner = (yaw: number, pitch: number) => !!yaw && !!pitch;
const hybrid = (data: ShapeKeyData, omit?: (yaw: number, pitch: number) => boolean) =>
  new ShapeKeys(data, 1, { basis: new DepthBasis(estimateDepth(data, SPACE, omit).profile, data, SPACE), omit: omit });

describe('キャラクター固有の奥行き(E10)', () => {
  it('回した位置から、点の奥行きと、斜めで水平を保つ割合を求める', () => {
    for (let level of [0, 1]) {
      let { profile, rms } = estimateDepth(shapes(level), SPACE);
      expect(Math.abs(profile.reference.level - level)).toBeLessThan(0.1);
      for (let point of profile.points) expect(Math.abs(point.z - DEPTHS[point.id][2])).withContext(point.id).toBeLessThan(0.05);
      expect(rms).toBeLessThan(3);
    }
  });

  it('観測の欠けと、使わない角度を飛ばして推定できる', () => {
    let data = shapes(), without = estimateDepth(data, SPACE, corner);
    for (let key of data.keys) if (corner(key.yaw, key.pitch)) key.targets = key.targets.map(() => [NaN, NaN]);
    expect(estimateDepth(data, SPACE, corner).profile).toEqual(without.profile); // 外した角度の値は、推定に入らない
    data.keys[3].targets[0] = null;
    expect(estimateDepth(data, SPACE, corner).profile.points.every(point => Number.isFinite(point.z))).toBeTrue();
  });

  it('正面では動かさず、キーの角度では制御点に一致し、固定の点は動かない', () => {
    let data = shapes(0.5, 12), keys = hybrid(data), out = [0, 0];
    keys.pose(0, 0);
    for (let [x, y] of [[500, 500], [320, 300], [640, 700]]) {
      keys.move('face', x, y, out);
      expect(Math.hypot(out[0], out[1])).toBeLessThan(1e-6);
      keys.moveFeature('eyeL', x, y, out);
      expect(Math.hypot(out[0], out[1])).toBeLessThan(1e-6);
    }
    for (let key of data.keys) {
      keys.pose(key.yaw, key.pitch);
      keys.targetsNow().forEach((at, i) => {
        expect(at[0]).toBeCloseTo(key.targets[i][0], 4);
        expect(at[1]).toBeCloseTo(key.targets[i][1], 4);
      });
      data.points.forEach((point, i) => { // 顔の面の場でも、点の上で同じ位置になる
        if (point.group !== 'face' || point.anchor) return;
        keys.move('face', point.source[0], point.source[1], out);
        expect(point.source[0] + out[0]).toBeCloseTo(key.targets[i][0], 4);
      });
    }
    keys.pose(13, -7);
    data.points.forEach((point, i) => { if (point.fixed) expect(keys.targetsNow()[i]).toEqual([point.source[0], point.source[1]]); });
  });

  it('土台の計算は、推定に使う式と同じ値になる', () => {
    let data = shapes(0.7), profile = estimateDepth(data, SPACE).profile, basis = new DepthBasis(profile, data, SPACE), out = [0, 0], same = [0, 0];
    basis.pose(17, -8);
    for (let [x, y, z] of [[350, 300, 0.1], [500, 560, 0.8], [690, 700, 0.3]]) {
      basis.move(x, y, z, out);
      projectPoint({ ...SPACE, level: profile.reference.level }, x, y, z, 17, -8, same);
      expect(x + out[0]).toBeCloseTo(same[0], 6);
      expect(y + out[1]).toBeCloseTo(same[1], 6);
    }
  });

  it('点の近くは固有の面になり、範囲の外の角度では土台も残差も止まる', () => {
    let data = shapes(), basis = new DepthBasis(estimateDepth(data, SPACE).profile, data, SPACE);
    expect(basis.depth(500, 560) - faceDepth(HEAD, 500, 560)).toBeGreaterThan(0.05);
    let keys = hybrid(data), a = [0, 0], b = [0, 0];
    keys.pose(20, 10); keys.move('face', 600, 500, a);
    keys.pose(28, 14); keys.move('face', 600, 500, b);
    expect(b).toEqual(a);
  });

  it('使わない斜めのキーは、値が変わっても結果に入らない', () => {
    let data = shapes(0, 5), changed = shapes(0, 5);
    for (let key of changed.keys) if (corner(key.yaw, key.pitch)) key.targets = key.targets.map(([x, y]) => [x + 40, y - 30]);
    let [one, two] = [data, changed].map(item => { let keys = hybrid(item, corner); keys.pose(20, 10); return keys.targetsNow(); });
    expect(one).toEqual(two);
  });

  it('合わない・壊れたデータは、理由を付けて拒否する', () => {
    let data = shapes(), text = JSON.stringify(estimateDepth(data, SPACE).profile), good = () => JSON.parse(text);
    let first = parseDepthProfile(good(), data, SPACE);
    expect(first.error).toBeNull();
    expect(parseDepthProfile(JSON.parse(JSON.stringify(first.data)), data, SPACE).data).toEqual(first.data); // 保存して読み直しても同じ
    let broken = (change: (source: any) => void) => { let source = good(); change(source); return parseDepthProfile(source, data, SPACE).error; };
    expect(broken(source => source.version = 2)).toContain('版');
    expect(broken(source => source.units = 'px')).toContain('単位');
    expect(broken(source => source.canvas = [2048, 2048])).toContain('キャンバス');
    expect(broken(source => source.provenance.psdSha256 = 'c'.repeat(64))).toContain('SHA-256');
    expect(broken(source => source.reference.projection = 'other/1')).toContain('式');
    expect(broken(source => source.reference.half = 150)).toContain('立体');
    expect(broken(source => source.reference.relief = 2)).toContain('強さ');
    expect(broken(source => source.reference.level = NaN)).toContain('level');
    expect(broken(source => source.points[1].id = source.points[0].id)).toContain('重なって');
    expect(broken(source => source.points[0].z = NaN)).toContain('奥行き');
    expect(broken(source => source.points[0].z = 1e9)).toContain('奥行き');
    expect(broken(source => source.points[0].at = [0, 0])).toContain('位置');
    expect(broken(source => source.points.pop())).toContain('ありません');
    expect(broken(source => source.points = new Array(300).fill(source.points[0]))).toContain('多すぎ');
    for (let junk of [null, 1, 'x', [], {}]) expect(parseDepthProfile(junk, data, SPACE).error).toBeTruthy();
    expect(parseDepthProfile(good(), null, SPACE).error).toContain('形状キー');
  });
});
