import { Mesh } from './puppet-gl';
import { faceDepth, makeHead, skullDepth, turn, softLimit } from './puppet-head';
import { inspectMesh } from './puppet-mesh-check';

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

  // 実際の顔の輪郭に似せて、こめかみの欠け・細い顎・左右の違い・ぎざぎざを入れた輪郭
  const contour = () => {
    let left: number[] = [], right: number[] = [];
    let shape: [number, number][] = [[0, 0.5], [0.08, 0.82], [0.2, 0.96], [0.45, 1], [0.62, 0.95], [0.76, 0.8], [0.88, 0.5], [0.95, 0.26], [1, 0.06]];
    for (let i = 0; i <= 720; i++) {
      let v = i / 720, k = shape.findIndex(item => v <= item[0]) || 1, [a, from] = shape[k - 1], [b, to] = shape[k];
      let width = (from + (to - from) * (v - a) / (b - a)) * 240, notch = 0.3 < v && v < 0.42 ? 26 : 0;
      left.push(1040 - width + notch + (i % 9) - 4);
      right.push(1040 + width * 0.96 - (i % 7) + 3);
    }
    return { left: left, right: right };
  };
  const inspect = (relief: number) => {
    let edges = contour(), shaped = makeHead({ x: 800, y: 600, w: 480, h: 720 }, edges, { relief: relief, yaw: RIGHT, pitch: DOWN });
    let visible = (x: number, y: number) => edges.left[Math.round(y - 600)] <= x && x <= edges.right[Math.round(y - 600)];
    let total = { folded: 0, smallest: Infinity };
    for (let a = -4; a <= 4; a++) {
      for (let b = -2; b <= 2; b++) {
        let mesh = new Mesh(800, 600, 480, 720, 29, 40);
        mesh.deform((x, y, out) => turn(shaped, x, y, faceDepth(shaped, x, y), RIGHT * a / 4, DOWN * b / 2, out));
        let report = inspectMesh(mesh, visible);
        expect(report.triangles).toBeGreaterThan(1000);
        total.folded += report.folded.length;
        total.smallest = Math.min(total.smallest, report.smallest);
      }
    }
    return total;
  };

  it('実際の顔に近い輪郭で、左右と上下を同時に大きく回しても、網目の三角形が裏返らず、潰れすぎない', () => {
    for (let relief of [0.8, 1, 1.4, 2, 3]) {
      let result = inspect(relief);
      expect(result.folded).toBe(0);
      expect(result.smallest).toBeGreaterThan(0.08);
    }
  });

  it('裏返りを抑えても、標準の強さでは顔の中央の立体感は減らない', () => {
    let edges = contour(), box = { x: 800, y: 600, w: 480, h: 720 };
    let free = makeHead(box, edges, { relief: 1, yaw: 0.01, pitch: 0.01 }), kept = makeHead(box, edges, { relief: 1, yaw: RIGHT, pitch: DOWN });
    expect(faceDepth(kept, 1040, 1040)).toBeGreaterThan(faceDepth(free, 1040, 1040) * 0.97);
  });

  it('裏返った三角形と、潰れた三角形を数えられる', () => {
    let mesh = new Mesh(0, 0, 30, 10, 3, 1);
    mesh.deform((x, y, out) => { out[0] = x === 20 ? 5 : x === 30 ? 6 : x; out[1] = y; });
    let report = inspectMesh(mesh);
    expect(report.triangles).toBe(6);
    expect(report.folded).toEqual([2, 3]);
    expect(report.squeezed).toEqual([4, 5]);
    expect(report.smallest).toBeCloseTo(-0.5);
  });
});

describe('動かす範囲の制限', () => {
  it('小さい動きはそのまま、端ではゆるやかに止まる', () => {
    expect(softLimit(0, 20, 28)).toBe(0);
    expect(softLimit(10, 20, 28)).toBe(10);
    expect(softLimit(-10, 20, 28)).toBe(-10);
    let last = 0, step = Infinity;
    for (let angle = 1; angle <= 40; angle++) {
      let value = softLimit(angle, 20, 28);
      expect(value).toBeGreaterThan(last);
      expect(value).toBeLessThan(20);
      expect(value - last).toBeLessThanOrEqual(step + 1e-9); // 動きは、だんだん小さくなる
      step = value - last;
      last = value;
    }
    expect(last).toBeGreaterThan(19.5);
  });

  it('範囲が最大角以上なら、これまでと同じ', () => {
    expect(softLimit(27, 28, 28)).toBe(27);
    expect(softLimit(-40, 30, 28)).toBe(-28);
    expect(softLimit(15, 0, 28)).toBe(0);
  });
});
