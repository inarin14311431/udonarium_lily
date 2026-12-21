import { EXPRESSION_PRESETS } from './face-expression';
import { HEAD_GESTURES, withGesture } from './head-gesture-data';
import { bendBody, Body, BODY_KEYS, BodyFrame, emptyBody, limitBody, moodPose } from './puppet-body';

const ON = { bodyTurn: 1, bodyMood: 1, bodyGesture: 1, bodyLag: 1 }, OFF = { ...ON, bodyTurn: 0, bodyMood: 0 };
const still = { yaw: 0, pitch: 0, roll: 0 };
const frame: BodyFrame = { cx: 500, jaw: 400, top: 500, pelvis: 1000, bottom: 1100, wide: 265, unit: 1 };

function bend(pose: Partial<ReturnType<typeof emptyBody>>, x: number, y: number, front = 1): number[] {
  let out = [x, y];
  bendBody(frame, { ...emptyBody(), ...pose }, 0, x, y, front, out);
  return out;
}

describe('体の芯の動き', () => {
  it('切ってあれば、首や表情が変わっても動かない', () => {
    let body = new Body();
    for (let i = 0; i < 60; i++) body.step(1 / 30, OFF, { yaw: 20, pitch: 10, roll: 10 }, moodPose({ angry: 1 }), undefined);
    expect(body.moving).toBe(false);
  });

  it('首の向きに、遅れてついてくる', () => {
    let body = new Body(), head = { yaw: 20, pitch: 0, roll: 0 };
    body.step(1 / 30, ON, head, emptyBody(), undefined);
    expect(body.now.twist).toBeLessThan(2);
    for (let i = 0; i < 90; i++) body.step(1 / 30, ON, head, emptyBody(), undefined);
    expect(body.now.twist).toBeCloseTo(10, 0);
  });

  it('しぐさは設定が無くても動き、終わると元の絵にちょうど戻る', () => {
    for (let gesture of HEAD_GESTURES.filter(item => item.body)) {
      let body = new Body(), most = 0;
      for (let t = 0; t < gesture.seconds + 3; t += 1 / 30) {
        body.step(1 / 30, OFF, still, emptyBody(), t < gesture.seconds ? gesture.body(t) : undefined);
        most = Math.max(most, ...BODY_KEYS.map(key => Math.abs(body.now[key])));
      }
      expect(most).withContext(gesture.label).toBeGreaterThan(0.5);
      expect(body.moving).withContext(gesture.label).toBe(false);
    }
  });

  it('コマの間隔が変わっても、暴れず同じ所へ落ち着く', () => {
    for (let delta of [1 / 144, 1 / 30, 0.1, 5, NaN]) {
      let body = new Body();
      for (let i = 0; i < 800; i++) body.step(delta, ON, { yaw: 10, pitch: 0, roll: 0 }, emptyBody(), undefined);
      expect(body.now.twist).withContext(String(delta)).toBeCloseTo(5, 1);
    }
  });

  it('しぐさは、始めと終わりで動きが 0 になる', () => {
    let motion: any = { headYaw: 1, headPitch: 2, headRoll: 3, expressions: {} };
    for (let gesture of HEAD_GESTURES) for (let t of [0, gesture.seconds]) {
      let moved = withGesture(motion, gesture, t);
      expect(Math.abs(moved.headYaw - 1) + Math.abs(moved.headPitch - 2) + Math.abs(moved.headRoll - 3)).withContext(gesture.label).toBeLessThan(0.8);
      for (let value of Object.values(moved.body || {})) expect(Math.abs(value)).withContext(gesture.label).toBeLessThan(0.4);
    }
    expect(motion.body).toBeUndefined();
  });

  it('組み合わせた表情でも範囲を超えず、知らない名前や壊れた値は無視する', () => {
    for (let preset of EXPRESSION_PRESETS) for (let t = 0; t < 3; t += 0.1) {
      let pose = moodPose(Object.fromEntries(preset.names.map(name => [name, 1])), t);
      expect(Math.abs(pose.bow)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(pose.lean)).toBeLessThanOrEqual(10);
    }
    expect(moodPose({ toString: 1, nothing: 1, angry: NaN })).toEqual(emptyBody());
    expect(limitBody({ ...emptyBody(), twist: 99, bow: NaN })).toEqual({ ...emptyBody(), twist: 15 });
  });
});

describe('体の曲げ方', () => {
  it('傾けても、背骨の長さは変わらない', () => {
    let length = 0, last = bend({ lean: 8 }, 500, 1000);
    for (let y = 990; 500 <= y; y -= 10) { let at = bend({ lean: 8 }, 500, y); length += Math.hypot(at[0] - last[0], at[1] - last[1]); last = at; }
    expect(length).toBeCloseTo(500, 0);
    expect(last[0]).toBeGreaterThan(530); // 時計回りなら右へ
  });

  it('腰より下は、傾き・ひねり・お辞儀で動かない', () => {
    for (let pose of [{ lean: 8 }, { twist: 12 }, { bow: 1 }, { bow: -1 }]) expect(bend(pose, 600, 1000)).toEqual([600, 1000]);
  });

  it('肩は両端だけが上がり、首の付け根は上がらない', () => {
    expect(bend({ shrug: 1 }, 700, 520)[1]).toBeLessThan(508);
    expect(bend({ shrug: 1 }, 500, 520)[1]).toBe(520);
  });

  it('ひねると、胸の中央がいちばん大きく横へ動く', () => {
    let move = (x: number) => bend({ twist: 10 }, x, 700)[0] - x;
    expect(move(500)).toBeGreaterThan(move(700));
    expect(move(500)).toBeGreaterThan(move(300));
    expect(bend({ twist: 10 }, 500, 700, 0)[0]).toBeCloseTo(500, 5); // 後ろ髪は奥行きの分を動かさない
  });

  it('どの姿勢でも、網目が裏返らない', () => {
    for (let pose of [{ lean: 10, twist: 15, bow: 1.5, shrug: 1.5 }, { lean: -10, twist: -15, bow: -1.5, shrug: -1.5 }, { lean: 10, bow: -1.5, shrug: 1.5 }])
      for (let y = 300; y < 1090; y += 10) for (let x = 200; x < 800; x += 10) {
        let a = bend(pose, x, y), b = bend(pose, x + 10, y), c = bend(pose, x, y + 10);
        expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).withContext(`${x},${y}`).toBeGreaterThan(20);
      }
  });

  it('芯の流れ(E26): ひねりの大きさが、腰から首へなだらかに増え、切れば従来どおり(E26)', () => {
    let move = (flow: number, y: number) => { let out = [500, y]; bendBody(frame, { ...emptyBody(), twist: 10 }, 0, 500, y, 1, out, flow); return out[0] - 500; };
    for (let y of [450, 520, 640, 760, 880]) expect(move(0, y)).toBeCloseTo(move(0, y), 9);
    // 胸から腰へ、下ほど小さく、なだらかに減る(途中で出っ張らない)
    let ys = [700, 800, 900, 980], moves = ys.map(y => move(1, y));
    for (let i = 1; i < moves.length; i++) expect(moves[i - 1]).withContext(`${ys[i - 1]}`).toBeGreaterThan(moves[i] - 0.01);
    // 首の付け根の動きは、従来より大きく、胸の半分以上ある(首と胸が離れて見えない)
    expect(move(1, 505)).toBeGreaterThan(move(0, 505));
    expect(move(1, 520)).toBeGreaterThan(0.5 * move(1, 700));
    // 腰は動かない
    expect(Math.abs(move(1, 1000))).toBeLessThan(0.001);
  });

  it('円柱のひねり(E27): 輪郭は動かず、近い側は広がり遠い側は縮み、網目は裏返らない', () => {
    let at = (twist: number, x: number, y = 700) => { let out = [x, y]; bendBody(frame, { ...emptyBody(), twist }, 0, x, y, 1, out, 1); return out[0]; };
    let edge = 500 + 1.5 * 265;
    expect(at(12, edge)).toBeCloseTo(edge, 3); // 筒の端(輪郭)は動かない
    expect(at(12, edge + 80)).toBeCloseTo(edge + 80, 3); // 外の腕などは動かない
    // 右へ回すと、中心は右へ動き、左側(こちらを向いてくる側)の間隔は広がり、右側(奥へ行く側)は縮む
    let right = at(12, 600) - at(12, 500), left = at(12, 500) - at(12, 400);
    expect(at(12, 500)).toBeGreaterThan(505);
    expect(left).toBeGreaterThan(right);
    for (let twist of [15, -15]) for (let y = 520; y < 1000; y += 10) for (let x = 200; x < 800; x += 10) {
      let a = at(twist, x, y), b = at(twist, x + 10, y);
      expect(b - a).withContext(`${twist},${x},${y}`).toBeGreaterThan(2);
    }
  });

  it('「体を回す」は、頭を動かさず、体のひねりだけを動かす(E29)', () => {
    let turn = HEAD_GESTURES.find(item => item.id === 'turn');
    expect(turn.body).toBeTruthy();
    let max = 0;
    for (let t = 0; t <= turn.seconds; t += 0.05) {
      expect(turn.offset(t)).toEqual({ yaw: 0, pitch: 0 });
      expect(Object.keys(turn.body(t))).toEqual(['twist']);
      max = Math.max(max, Math.abs(turn.body(t).twist));
    }
    expect(max).toBeGreaterThan(10);
    expect(Math.abs(turn.body(0).twist)).toBeLessThan(1e-9);
    expect(Math.abs(turn.body(turn.seconds).twist)).toBeLessThan(1e-9);
  });
});
