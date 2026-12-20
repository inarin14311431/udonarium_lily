import { HEAD_GESTURES } from './head-gesture-data';
import { armAngles, armJoints, armPartOf, Arms, bendArm, ARM_LIMIT, handJoints } from './puppet-arm';
import { PuppetLayer } from './puppet-format';

const layer = (name: string, side: string, box: number[], root?: number[]) => ({
  name: name, role: 'body', side: side, x: box[0], y: box[1], w: box[2], h: box[3], root: root && { x: root[0], y: root[1] } }) as PuppetLayer;
const set = () => [
  layer('arm_lower_L', 'L', [100, 500, 100, 490], [150, 550]), layer('arm_upper_L', 'L', [100, 200, 100, 380], [160, 250]),
  layer('body/arm_lower_R', 'R', [700, 500, 100, 490], [750, 550]), layer('body/arm_upper_R', 'R', [700, 200, 100, 380], [740, 250]),
  layer('garment_body', '', [200, 200, 500, 800]),
];
const none = { swing: 0, trail: 0, float: 0 };

describe('腕の動き', () => {
  it('上腕と前腕を名前で見分け、腕でないものは選ばない', () => {
    for (let [name, part] of [['arm_upper_L', 'upper'], ['体/前腕_L', 'lower'], ['forearm_L', 'lower'], ['garment_body', ''], ['armor_L', ''], ['ribbon_L', '']]) {
      expect(armPartOf(layer(name, 'L', [0, 0, 1, 1]))).withContext(name).toBe(part as any);
    }
    expect(armPartOf(layer('arm_upper', '', [0, 0, 1, 1]))).toBe('');
  });

  it('回る中心が無い腕は動かさない', () => {
    let layers = set();
    expect(armJoints(layers, 1000).size).toBe(4);
    delete layers[0].root;
    expect([...armJoints(layers, 1000).keys()].map(item => item.side)).toEqual(['R', 'R']);
  });

  it('角度 0 では動かず、関節の点は離れない', () => {
    let layers = set(), joints = armJoints(layers, 1000), lower = joints.get(layers[0]), upper = joints.get(layers[1]);
    let out = [120, 900];
    bendArm(lower, { upper: 0, lower: 0 }, 120, 900, out);
    expect(out[0]).toBeCloseTo(120, 9); expect(out[1]).toBeCloseTo(900, 9);
    let a = [150, 550], b = [150, 550];
    bendArm(upper, { upper: 12, lower: -20 }, 150, 550, a);
    bendArm(lower, { upper: 12, lower: -20 }, 150, 550, b);
    expect(a[0]).toBeCloseTo(b[0], 6); expect(a[1]).toBeCloseTo(b[1], 6);
  });

  it('armOut は左右とも外へ開き、elbowIn は内へ曲げる', () => {
    let layers = set(), joints = armJoints(layers, 2000);
    for (let [index, sign] of [[0, -1], [2, 1]]) {
      let joint = joints.get(layers[index]), { x, y } = joint.elbow, open = [x, y], fold = [x, y + 300];
      bendArm(joint, armAngles(joint.side, 10, 0, none), x, y, open);
      bendArm(joint, armAngles(joint.side, 0, 10, none), x, y + 300, fold);
      expect(Math.sign(open[0] - x)).toBe(sign);
      expect(Math.sign(fold[0] - x)).toBe(-sign);
    }
  });

  it('絵の下端で切れた袖口は、どの角度でも浮かない', () => {
    let layers = set(), joint = armJoints(layers, 992).get(layers[0]);
    expect(joint.cut).toBe(990);
    for (let upper of [-8, 0, 15]) for (let lower of [-15, 0, 20]) for (let x of [100, 150, 200]) {
      let out = [x, joint.cut];
      bendArm(joint, { upper: upper, lower: lower }, x, joint.cut, out);
      expect(out[1]).withContext(`${upper} ${lower}`).toBeGreaterThanOrEqual(joint.cut - 1e-6);
    }
    expect(armJoints(layers, 2000).get(layers[0]).cut).toBe(0);
  });

  it('角度は範囲を超えない', () => {
    for (let side of ['L', 'R'] as const) for (let value of [-999, 999]) {
      let out = side === 'L' ? 1 : -1, angles = armAngles(side, value, value, { swing: value, trail: value, float: value });
      for (let key of ['upper', 'lower'] as const) {
        expect(angles[key] * out).toBeGreaterThanOrEqual(ARM_LIMIT[key][0]);
        expect(angles[key] * out).toBeLessThanOrEqual(ARM_LIMIT[key][1]);
      }
    }
  });

  it('体の動きに遅れて揺れ、止まるとちょうど 0 に戻る。強さ 0 では動かない', () => {
    for (let delta of [1 / 144, 1 / 30, 0.1]) {
      let arms = new Arms(), most = 0;
      for (let t = 0; t < 12; t += delta) { arms.step(delta, 1, t < 0.5 ? -10 : 0, 0, t < 0.5 ? 10 : 0); most = Math.max(most, Math.abs(arms.swing)); }
      expect(most).toBeGreaterThan(0.5);
      expect(most).toBeLessThan(5);
      expect(arms.moving).withContext(String(delta)).toBe(false);
    }
    let off = new Arms();
    for (let i = 0; i < 30; i++) off.step(1 / 30, 0, -10, 5, 10);
    expect(off.moving).toBe(false);
  });
});

describe('手のポーズ(E15)', () => {
  const wave = () => Object.assign(layer('arm_lower_L__wave', 'L', [80, 100, 120, 460]), { hidden: true });

  it('非表示の絵だけを手のポーズとして選び、普通の腕には数えない', () => {
    let layers = [...set(), wave()], joints = armJoints(layers, 1000), hands = handJoints(layers, joints);
    expect(joints.size).toBe(4);
    expect([...hands.keys()].map(item => item.name)).toEqual(['arm_lower_L__wave']);
    expect([...hands.values()][0].elbow).toEqual({ x: 150, y: 550 });
    expect(handJoints([wave()], new Map()).size).toBe(0);
  });

  it('手を振るしぐさは、入れ替えの前後で手の絵を出さず、途中は 3 往復する', () => {
    let gesture = HEAD_GESTURES.find(item => item.id === 'wave'), turns = 0, before = 0;
    for (let t of [0, 0.1, gesture.seconds - 0.1, gesture.seconds]) expect(gesture.hand(t).show).toBe(0);
    for (let t = 0.5; t < 2.5; t += 0.01) {
      let { show, turn } = gesture.hand(t);
      expect(show).toBe(1);
      expect(Math.abs(turn)).toBeLessThan(15);
      if (before && Math.sign(turn) !== Math.sign(before)) turns++;
      before = turn;
    }
    expect(turns).toBeGreaterThanOrEqual(5);
    for (let t of [0, gesture.seconds]) for (let value of [gesture.hand(t).upper, gesture.hand(t).lift]) expect(value).toBeCloseTo(0, 5);
  });
});
