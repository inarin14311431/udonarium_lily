import { angleWeights, KeyformData, Keyforms, parseKeyforms } from './puppet-keyform';

describe('puppet-keyform', () => {
  const data = (forms: KeyformData['forms'], spread = {}): KeyformData => ({
    format: 'p2d-keyforms', version: 1, canvas: [1000, 1000], spread: spread, forms: forms,
    points: [
      { id: 'chin', target: 'face', at: [500, 800] }, { id: 'cheek', target: 'face', at: [650, 600] },
      { id: 'eye_a', target: 'eyeL', at: [400, 500] }, { id: 'eye_b', target: 'eyeL', at: [460, 500] }, { id: 'eye_c', target: 'eyeL', at: [430, 470] },
    ],
  });
  const side = { yaw: 28, pitch: 0, offsets: { chin: [12, -4], cheek: [-9, 2], eye_a: [5, 0], eye_b: [-5, 0] } } as KeyformData['forms'][0];
  const make = (item: KeyformData) => new Keyforms(item, 1, 200, (point, x, y, yaw) => [x + yaw, y]);
  const at = (keyforms: Keyforms, target: string, x: number, y: number, yaw: number, pitch = 0) => {
    keyforms.pose(yaw, pitch);
    let out = [0, 0];
    keyforms.add(target, x, y, 1, out);
    return out;
  };

  it('正面では、どの点も動かさない', () => {
    let keyforms = make(data([side, { yaw: -28, pitch: 0, offsets: { chin: [-40, 5] } }, { yaw: 0, pitch: 14, offsets: { chin: [0, 9] } }]));
    for (let x = 300; x <= 700; x += 50) for (let y = 400; y <= 900; y += 50) expect(at(keyforms, 'face', x, y, 0)).toEqual([0, 0]);
  });

  it('登録した角度では、制御点の変位に一致する', () => {
    let keyforms = make(data([side]));
    let chin = at(keyforms, 'face', 500, 800, 28), cheek = at(keyforms, 'face', 650, 600, 28), eye = at(keyforms, 'eyeL', 400, 500, 28);
    expect(chin[0]).toBeCloseTo(12, 1); expect(chin[1]).toBeCloseTo(-4, 1);
    expect(cheek[0]).toBeCloseTo(-9, 1);
    expect(eye[0]).toBeCloseTo(5, 1);
    expect(at(keyforms, 'mouth', 500, 700, 28)).toEqual([0, 0]); // 登録のない相手は動かさない
  });

  it('目標の位置(positions)は、標準の変形との差として足す', () => {
    let keyforms = make(data([{ yaw: 28, pitch: 0, positions: { chin: [540, 790] } }]));
    let chin = at(keyforms, 'face', 500, 800, 28);
    expect(500 + 28 + chin[0]).toBeCloseTo(540, 1);
    expect(800 + chin[1]).toBeCloseTo(790, 1);
  });

  it('角度を少しずつ変えても、値も速さも急に変わらない', () => {
    let keyforms = make(data([side, { yaw: 14, pitch: 0, offsets: { chin: [20, 0] } }, { yaw: -28, pitch: 0, offsets: { chin: [-30, 0] } }, { yaw: 0, pitch: 14, offsets: { chin: [4, 8] } }]));
    for (let pitch of [0, 5]) {
      let step = 0.05, before: number = null, speed: number = null;
      for (let yaw = -27.9; yaw <= 27.9; yaw += step) {
        let now = at(keyforms, 'face', 500, 800, yaw, pitch)[0];
        if (before !== null) {
          let next = (now - before) / step;
          expect(Math.abs(now - before)).toBeLessThan(0.3);
          if (speed !== null) expect(Math.abs(next - speed)).toBeLessThan(0.1);
          speed = next;
        }
        before = now;
      }
    }
  });

  it('最大角を超えても、端の値のまま', () => {
    expect(angleWeights([-28, 0, 28], 40)).toEqual([0, 0, 1]);
    let keyforms = make(data([side]));
    expect(at(keyforms, 'face', 500, 800, 60)).toEqual(at(keyforms, 'face', 500, 800, 28));
  });

  it('斜めの form が無ければ左右と上下を足し、あればそれに一致する', () => {
    let up = { yaw: 0, pitch: 14, offsets: { chin: [0, 10] } } as KeyformData['forms'][0];
    let sum = at(make(data([side, up])), 'face', 500, 800, 28, 14);
    expect(sum[0]).toBeCloseTo(12, 1); expect(sum[1]).toBeCloseTo(6, 1);
    let both = at(make(data([side, up, { yaw: 28, pitch: 14, offsets: { chin: [3, 3] } }])), 'face', 500, 800, 28, 14);
    expect(both[0]).toBeCloseTo(3, 1); expect(both[1]).toBeCloseTo(3, 1);
  });

  it('点から離れた所は、local では動かず、whole では一緒に動く', () => {
    expect(at(make(data([side])), 'face', 500, 200, 28)).toEqual([0, 0]);
    let whole = at(make(data([{ yaw: 28, pitch: 0, offsets: { eye_a: [10, 0], eye_b: [10, 0], eye_c: [10, 0] } }])), 'eyeL', 430, 900, 28);
    expect(whole[0]).toBeCloseTo(10, 1);
  });

  it('壊れたデータは捨てて、注意書きを返す', () => {
    expect(parseKeyforms(null).data).toBeNull();
    expect(parseKeyforms({ format: 'other' }).data).toBeNull();
    let { data: read, warnings } = parseKeyforms({
      canvas: [100, 100],
      points: [{ id: 'a', target: 'face', at: [1, 2] }, { id: 'a', target: 'face', at: [3, 4] }, { id: 'b', target: 'face', at: [NaN, 1] }],
      forms: [{ yaw: 0, pitch: 0, offsets: { a: [1, 1] } }, { yaw: 28, offsets: { a: [1, 1], zzz: [1, 1] } }, { yaw: 28, offsets: {} }, { yaw: 'x' }],
    });
    expect(read.points.length).toBe(1);
    expect(read.forms.length).toBe(1);
    expect(Object.keys(read.forms[0].offsets)).toEqual(['a']);
    expect(warnings.length).toBe(6);
  });
});
