import { HEAD_GESTURES } from './head-gesture-data';
import { armAngles, armJoints, armPartOf, Arms, bendArm, ARM_LIMIT, handJoints, HandPhysics } from './puppet-arm';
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

  it('手首(E16): 手の絵は手首で曲がる。ひじ側は動かず、指先だけが余計に回る', () => {
    let layers = [...set(), wave()], hand = [...handJoints(layers, armJoints(layers, 1000)).values()][0], still = { upper: 0, lower: 0 };
    expect(hand.wrist.length).toBeGreaterThan(0);
    let move = (x: number, y: number, wrist: number) => { let out = [x, y]; bendArm(hand, { ...still, wrist }, x, y, out); return out; };
    let near = move(100, 540, 30), tip = move(100, 110, 30), plain = move(100, 110, 0);
    expect(near).toEqual([100, 540]); // 手首の手前(ひじ側)は動かない
    expect(Math.hypot(tip[0] - plain[0], tip[1] - plain[1])).toBeGreaterThan(20); // 指先は大きく動く
    expect(move(100, 110, 0)).toEqual([100, 110]); // 手首が 0 なら何もしない
  });

  it('手を振るしぐさは、入れ替えの前後で手の絵を出さず、途中は 3 往復する', () => {
    let gesture = HEAD_GESTURES.find(item => item.id === 'wave'), turns = 0, before = 0;
    for (let t of [0, 0.1, gesture.seconds - 0.1, gesture.seconds]) expect(gesture.hand(t).show).toBe(0);
    for (let t = 0.6; t < 2.9; t += 0.01) {
      let { show, turn } = gesture.hand(t);
      expect(show).toBe(1);
      expect(Math.abs(turn)).toBeLessThan(15);
      if (before && Math.sign(turn) !== Math.sign(before)) turns++;
      before = turn;
    }
    expect(turns).toBeGreaterThanOrEqual(5);
    for (let t of [0, gesture.seconds]) for (let value of [gesture.hand(t).upper, gesture.hand(t).lift]) expect(value).toBeCloseTo(0, 5);
  });

  it('手を振るしぐさ(E16): 絵の入れ替えは向きがほぼ重なる所で行い、腕は跳ばず、振りはだんだん小さくなって手は肘より遅れる', () => {
    let gesture = HEAD_GESTURES.find(item => item.id === 'wave'), frame = 1 / 30, steps = [], mismatch = [], peaks = [];
    // 前腕の向き(真下が 0°、外へ上がるほど大きい)。手の絵は 180 - turn、普通の前腕は lift * 14
    let direction = (t: number) => { let { show, turn, lift } = gesture.hand(t); return show >= 0.5 ? 180 - turn : lift * 14; };
    for (let t = frame; t <= gesture.seconds; t += frame) {
      steps.push(Math.abs(direction(t) - direction(t - frame)));
      if ((gesture.hand(t).show - 0.5) * (gesture.hand(t - frame).show - 0.5) < 0) mismatch.push(Math.abs(180 - gesture.hand(t).turn - gesture.hand(t).lift * 14));
    }
    expect(Math.max(...steps)).toBeLessThan(45); // 以前は 1 コマで 140° ほど跳んでいた
    expect(mismatch.length).toBe(2);
    for (let value of mismatch) expect(value).toBeLessThan(25); // 以前は 130° ほどずれていた
    for (let t = 0.6; t < 2.8; t += 0.005) {
      let before = gesture.hand(t - 0.005).turn, now = gesture.hand(t).turn, after = gesture.hand(t + 0.005).turn;
      if (now > before && now >= after && 0 < now) peaks.push(now);
    }
    expect(peaks.length).toBe(3);
    expect(peaks[0]).toBeGreaterThan(peaks[1]);
    expect(peaks[1]).toBeGreaterThan(peaks[2]);
    // 上腕の振りの山より、手の振りの山のほうが遅れる
    let top = (read: (t: number) => number) => { let best = 0.6; for (let t = 0.6; t < 1.4; t += 0.005) if (read(t) > read(best)) best = t; return best; };
    expect(top(t => gesture.hand(t).turn) - top(t => gesture.hand(t).upper)).toBeGreaterThan(0.04);
    // 肩はほとんど動かない(E25): 肩のすくめ・体の傾き・沈みは、ごくわずか
    let bodies = []; for (let t = 0; t < 3.7; t += 0.01) bodies.push(gesture.body(t));
    expect(Math.max(...bodies.map(body => Math.abs(body.shrug)))).toBeLessThan(0.12);
    expect(Math.max(...bodies.map(body => Math.abs(body.lean)))).toBeLessThan(0.8);
    expect(Math.max(...bodies.map(body => Math.abs(body.drop)))).toBeLessThan(1);
    // 手首は前腕に遅れる: 前腕が速く振り上がる間は、手が外へ遅れて曲がり、止まった所では曲がらない
    expect(Math.max(...[0.2, 0.22, 0.25, 0.28].map(t => gesture.hand(t).wrist))).toBeGreaterThan(15);
    expect(Math.abs(gesture.hand(0.1).wrist) + Math.abs(gesture.hand(gesture.seconds).wrist)).toBeLessThan(1e-6);
  });
});

describe('分けた手のポーズ(E17)', () => {
  const hid = (name: string, box: number[], root: number[]) => Object.assign(layer(name, 'L', box, root), { hidden: true });
  const pieces = () => [hid('wave_elbow_L', [80, 450, 120, 100], [150, 550]), hid('wave_sleeve_L', [80, 150, 120, 400], [150, 550]),
    hid('wave_hand_L', [90, 50, 80, 120], [140, 200]), hid('wave_cuff_L', [100, 180, 60, 40], [150, 215])];
  const old = () => Object.assign(layer('arm_lower_L__wave', 'L', [80, 100, 120, 460]), { hidden: true });
  const still = { upper: 0, lower: 0 };

  it('4 枚そろえば分けた絵を使い、同じ名前の 1 枚の絵は使わない。そろわなければ 1 枚の絵のまま', () => {
    let layers = [...set(), old(), ...pieces()], hands = handJoints(layers, armJoints(layers, 1000));
    expect([...hands.keys()].map(item => item.name).sort()).toEqual(['wave_cuff_L', 'wave_elbow_L', 'wave_hand_L', 'wave_sleeve_L']);
    expect([...hands.values()].every(joint => joint.handName === 'wave')).toBeTrue();
    let few = [...set(), old(), ...pieces().slice(0, 3)];
    expect([...handJoints(few, armJoints(few, 1000)).keys()].map(item => item.name)).toEqual(['arm_lower_L__wave']);
  });

  it('角度 0 では動かない。接合部の点は、隣り合う部品のどちらで動かしても離れない', () => {
    let layers = [...set(), ...pieces()], hands = handJoints(layers, armJoints(layers, 1000));
    let joint = (name: string) => hands.get(layers.find(item => item.name === name));
    let move = (name: string, p: number[], angles: any) => { let out = [...p]; bendArm(joint(name), angles, p[0], p[1], out); return out; };
    let zero = move('wave_hand_L', [130, 100], still);
    expect(zero[0]).toBeCloseTo(130, 9); expect(zero[1]).toBeCloseTo(100, 9);
    let angles = { upper: 8, lower: -25, wrist: -30 };
    for (let [a, b, p] of [['wave_hand_L', 'wave_cuff_L', [140, 200]], ['wave_cuff_L', 'wave_sleeve_L', [150, 215]], ['wave_sleeve_L', 'wave_elbow_L', [150, 550]]] as [string, string, number[]][]) {
      let x = move(a, p, angles), y = move(b, p, angles);
      expect(Math.hypot(x[0] - y[0], x[1] - y[1])).withContext(a + '-' + b).toBeLessThan(0.5); // 手とカフスの支点は同じ点を指す
    }
    // 手首の角度は手だけを大きく回し、袖は回さない
    let tip = [130, 60], withWrist = move('wave_hand_L', tip, { ...still, wrist: 30 }), sleeve = move('wave_sleeve_L', [130, 400], { ...still, wrist: 30 });
    expect(Math.hypot(withWrist[0] - tip[0], withWrist[1] - tip[1])).toBeGreaterThan(20);
    expect(sleeve).toEqual([130, 400]);
  });
});

describe('上げた上腕の絵がある手のポーズ(E18)', () => {
  const hid = (name: string, box: number[], root: number[]) => Object.assign(layer(name, 'L', box, root), { hidden: true });
  // ライラ R18 の位置
  const layers = () => [layer('arm_lower_L', 'L', [509, 1345, 280, 641], [657, 1419]), layer('arm_upper_L', 'L', [526, 889, 338, 553], [707, 979]),
    layer('garment_body', '', [200, 200, 1500, 1800]),
    hid('arm_upper_L__wave', [257, 880, 596, 485], [707, 979]), hid('wave_elbow_L', [241, 1121, 221, 194], [338, 1223]), hid('wave_sleeve_L', [239, 754, 236, 490], [338, 1223]),
    hid('wave_hand_L', [290, 466, 208, 292], [370, 727]), hid('wave_cuff_L', [317, 725, 111, 55], [370, 774])];
  const bearing = (a: number[], b: number[]) => Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI;

  it('上げた形から、普通の腕へ戻す回転と、前腕を倒す回転を、絵の位置から求める', () => {
    let all = layers(), hands = handJoints(all, armJoints(all, 2048));
    expect(hands.size).toBe(5);
    let piece = hands.get(all.find(item => item.name === 'wave_sleeve_L')).piece;
    expect(piece.drawn).toBeGreaterThan(45); expect(piece.drawn).toBeLessThan(56);
    expect(piece.flat).toBeLessThan(-120); expect(piece.flat).toBeGreaterThan(-145);
  });

  it('raise=1・fold=0 では描いたままで、raise=0・fold=1 では普通の腕と同じ位置・向きになる', () => {
    let all = layers(), hands = handJoints(all, armJoints(all, 2048));
    let move = (name: string, p: number[], angles: any) => { let out = [...p]; bendArm(hands.get(all.find(item => item.name === name)), { upper: 0, lower: 0, ...angles }, p[0], p[1], out); return out; };
    let same = move('wave_cuff_L', [370, 774], { raise: 1, fold: 0 });
    expect(same[0]).toBeCloseTo(370, 6); expect(same[1]).toBeCloseTo(774, 6);
    let hang = { raise: 0, fold: 1 }, elbow = move('wave_sleeve_L', [338, 1223], hang), cuff = move('wave_sleeve_L', [370, 774], hang);
    expect(Math.hypot(elbow[0] - 657, elbow[1] - 1419)).toBeLessThan(20); // 普通の腕の肘の位置
    expect(Math.abs(bearing(elbow, cuff) - bearing([657, 1419], [649, 1986]))).toBeLessThan(3); // 普通の前腕と同じ向き(真下)
    // 肘のなめらかな曲げ(E19): 上腕側の点は肘で曲がらず、前腕側の点は全部曲がり、肘の近くは途中まで曲がる
    let bent = (p: number[]) => { let out = [...p]; bendArm(hands.get(all.find(item => item.name === 'wave_sleeve_L')), { upper: 0, lower: 0, raise: 1, fold: 1 }, p[0], p[1], out); return Math.atan2(out[0] - 338, -(out[1] - 1223)) - Math.atan2(p[0] - 338, -(p[1] - 1223)); };
    let far = bent([338 + 0.834 * 300, 1223 - 0.552 * 300]), near = bent([338 + 0.834 * 20 - 0.5 * 20, 1223 - 0.552 * 20 - 20]), tip = bent([370, 774]);
    expect(Math.abs(far)).toBeLessThan(0.05); // 上腕の上の点
    expect(Math.abs(tip)).toBeGreaterThan(2); // 前腕の先の点(約 133° を曲げる)
    expect(Math.abs(near)).toBeLessThan(Math.abs(tip) * 0.9); // 肘の近くは、途中まで
    // 肩のなめらかな曲げ(E20): 胴の側の点は上げても動かず、腕の側の点は全部動き、間は途中まで動く
    let lifted = (p: number[]) => { let out = [...p]; bendArm(hands.get(all.find(item => item.name === 'arm_upper_L__wave')), { upper: 0, lower: 0, raise: 0, fold: 0 }, p[0], p[1], out); return Math.hypot(out[0] - p[0], out[1] - p[1]); };
    expect(lifted([707 + 140, 979 - 20])).toBeLessThan(lifted([707, 979]) + 1); // 胴の側の点は、肩の点以下しか動かない
    expect(lifted([707, 979])).toBeLessThan(1e-6); // 肩の点そのものは動かない
    expect(lifted([707 - 50, 979 + 440])).toBeGreaterThan(300); // 腕の側(肘のあたり)は大きく動く
    // 部品のつなぎ目は、どの組み合わせでも離れない
    let angles = { raise: 0.6, fold: 0.4, swing: 10, wrist: 20 };
    for (let [a, b, p] of [['wave_hand_L', 'wave_cuff_L', [370, 727]], ['wave_cuff_L', 'wave_sleeve_L', [370, 774]], ['wave_sleeve_L', 'wave_elbow_L', [338, 1223]], ['wave_elbow_L', 'arm_upper_L__wave', [338, 1223]]] as [string, string, number[]][]) {
      let x = move(a, p, angles), y = move(b, p, angles);
      expect(Math.hypot(x[0] - y[0], x[1] - y[1])).withContext(a + '-' + b).toBeLessThan(0.5);
    }
  });
});

describe('手を振る動き: 上げた上腕の絵(E18)', () => {
  const hand = HEAD_GESTURES.find(item => item.id === 'wave').hand;
  it('肩から上がり(行き過ぎて戻る)、少し遅れて前腕が立ち、終わりに下がった腕へ戻る', () => {
    expect(hand(0).raise).toBeCloseTo(0, 6);
    expect(hand(0.2).fold).toBeGreaterThan(0.8);
    let peak = Math.max(...Array.from({ length: 40 }, (_, i) => hand(0.2 + i * 0.015).raise));
    expect(peak).toBeGreaterThan(1); expect(peak).toBeLessThan(1.12); // 約 7% 行き過ぎる
    // 肘は、腕が上がる半分までに曲がっている(肘が伸びたまま腕が横へ突き出ない)
    let firstBelow = (key: 'raise' | 'fold', level: number) => { for (let t = 0.1; t < 1; t += 0.01) if ((key === 'raise' ? hand(t).raise > level : hand(t).fold < level)) return t; };
    expect(firstBelow('fold', 0.5)).toBeLessThanOrEqual(firstBelow('raise', 0.5));
    expect(hand(2.99 + 0.1).fold).toBeLessThan(0.3); // 下ろすときは、腕が下がってから肘が伸びる
    expect(Math.abs(hand(1.8).raise - 1)).toBeLessThan(0.05); expect(Math.abs(hand(1.8).fold)).toBeLessThan(0.1);
    let end = hand(3.69); expect(end.raise).toBeCloseTo(0, 1); expect(end.fold).toBeCloseTo(1, 1);
  });
});

describe('手振りの疑似物理(E22)', () => {
  let wave = HEAD_GESTURES.find(gesture => gesture.id === 'wave').hand;
  let run = (strength: number, sleeve: number, until: number) => {
    let p = new HandPhysics(), rows: { raise: number, goal: number, sway: number, kick: number }[] = [];
    for (let t = 0.2; t <= until; t += 1 / 60) { p.step(1 / 60, wave(t), strength, sleeve, -133); rows.push({ raise: p.raise, goal: wave(t).raise, sway: p.sway, kick: p.kick }); }
    return rows;
  };
  it('力 0 では目標の値のまま、袖も動かない', () => {
    for (let row of run(0, 0, 1.5)) { expect(row.raise).toBeCloseTo(row.goal, 6); expect(row.sway).toBe(0); }
  });
  it('力 1 では目標より遅れてついてきて、袖は前腕の動きの逆へ振れる', () => {
    let rows = run(1, 1, 1.5), lagging = rows.slice(0, 40).some(row => row.raise < row.goal - 0.05);
    expect(lagging).toBe(true);
    expect(rows.some(row => Math.abs(row.sway) > 1)).toBe(true);
    expect(rows.every(row => Number.isFinite(row.raise) && Math.abs(row.sway) < 8)).toBe(true);
    expect(Math.max(...rows.map(row => row.kick))).toBeGreaterThan(1); // 腕を上げる速さが、髪へ渡る
  });
  it('終わるとリセットで 0 に戻る', () => {
    let p = new HandPhysics(); p.step(1 / 60, wave(0.4), 1, 1, -133); p.reset();
    expect(p.raise + p.fold + p.sway + p.kick).toBe(0);
  });
});
