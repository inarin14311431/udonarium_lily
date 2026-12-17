import { faceDepth, makeHead, skullDepth, turn } from './puppet-head';

describe('puppet-head', () => {
  const head = makeHead({ x: 800, y: 600, w: 480, h: 720 });
  const RIGHT = 28 * Math.PI / 180, DOWN = 14 * Math.PI / 180;
  const move = (x: number, y: number, yaw: number, pitch = 0, z = faceDepth(head, x, y)) => {
    let out = [0, 0];
    turn(head, x, y, z, yaw, pitch, out);
    return out;
  };

  it('正面では絵を動かさない', () => {
    for (let x = 780; x <= 1300; x += 40) {
      for (let y = 600; y <= 1320; y += 40) {
        let [px, py] = move(x, y, 0);
        expect(px).toBeCloseTo(x, 3);
        expect(py).toBeCloseTo(y, 3);
      }
    }
  });

  it('いちばん大きく回しても、面が裏返らない', () => {
    for (let yaw of [RIGHT, -RIGHT]) {
      for (let pitch of [DOWN, 0, -DOWN]) {
        for (let y = 600; y <= 1320; y += 20) {
          for (let x = 780; x < 1300; x += 10) expect(move(x + 10, y, yaw, pitch)[0]).toBeGreaterThan(move(x, y, yaw, pitch)[0]);
        }
        for (let x = 800; x <= 1280; x += 20) {
          for (let y = 600; y < 1320; y += 10) expect(move(x, y + 10, yaw, pitch)[1]).toBeGreaterThan(move(x, y, yaw, pitch)[1]);
        }
      }
    }
  });

  it('右を向くと、奥の頬は縮み、顎は輪郭より大きく右へ動く', () => {
    let far = move(1240, 1000, RIGHT)[0] - move(1140, 1000, RIGHT)[0];
    let near = move(940, 1000, RIGHT)[0] - move(840, 1000, RIGHT)[0];
    expect(far).toBeLessThan(near * 0.8);
    let chin = move(1040, 1310, RIGHT)[0] - 1040;
    let cheek = move(1275, 1000, RIGHT)[0] - 1275;
    expect(chin).toBeGreaterThan(cheek + 40);
  });

  it('髪の面は、中央が手前で端が奥', () => {
    expect(skullDepth(head, 1040, 800)).toBeGreaterThan(skullDepth(head, 1250, 800));
  });
});
