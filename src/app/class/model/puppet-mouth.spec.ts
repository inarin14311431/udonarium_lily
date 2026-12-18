import { baseMesh, bendShape, blendShape, COLUMNS, curveShape, follow, inspectMouth, MouthInput, MouthKey, mouthWeights, placeKeys, teethMesh, textureWeights } from './puppet-mouth';
import { parseManifest } from './puppet-manifest';

type Color = [number, number, number];
const LINE: Color = [60, 15, 25], WHITE: Color = [250, 245, 245], DARK: Color = [110, 35, 50], TONGUE: Color = [255, 160, 165];

// 笑った弧の口。depth が開きの深さ(0 なら線だけ)。fang は牙の長さ
function draw(width: number, depth: number, fang = 14) {
  let height = 20 + depth + 10, data = new Uint8ClampedArray(width * height * 4);
  for (let x = 0; x < width; x++) {
    let t = x / (width - 1) * 2 - 1, arc = 1 - t * t, top = 4 + arc * 10, bottom = top + 4 + depth * arc;
    for (let y = Math.ceil(top); y < bottom; y++) {
      let down = y - top, up = bottom - y, color = DARK;
      let near = Math.min(Math.abs(x - width * 0.22), Math.abs(x - width * 0.78)), teeth = Math.max(5, fang - near * 2);
      if (down < 2 || up <= 2) color = LINE;
      else if (depth && down < teeth && Math.abs(t) < 0.8) color = WHITE;
      else if (depth && up < 7 && Math.abs(t) < 0.5) color = WHITE;
      else if (depth && up < 7 + depth * 0.4 && Math.abs(t) < 0.6) color = TONGUE;
      data.set([...color, 255], (y * width + x) * 4);
    }
  }
  return { width: width, height: height, data: data };
}

const input = (part: Partial<MouthInput> = {}): MouthInput => ({ aa: 0, ih: 0, ou: 0, ee: 0, oh: 0, open: 0, smile: 0, form: 0, ...part });
const sum = (weights: Map<MouthKey, number>) => [...weights.values()].reduce((total, value) => total + value, 0);

describe('口の差分の連続補間', () => {
  let keys: MouthKey[];
  beforeEach(() => {
    let key = (name: string, width: number, depth: number) => inspectMouth(name, draw(width, depth), { x: 200 - width / 2, y: 300 }, 1.5);
    keys = [key('closed', 120, 0), key('slight_open', 120, 25), key('a', 120, 70), key('wide_open', 130, 80), key('u', 60, 45), key('original', 124, 60)];
    placeKeys(keys);
  });
  const named = (name: string) => keys.find(key => key.name === name);

  it('絵から、口角・開き・歯・舌を読み取る', () => {
    let wide = named('wide_open'), middle = COLUMNS / 2;
    expect(wide.hollow).toBeTrue();
    expect(named('closed').hollow).toBeFalse();
    expect(wide.xs[0]).toBeCloseTo(135, 0);
    expect(wide.xs[COLUMNS]).toBeCloseTo(265, 0);
    expect(wide.gap).toBeGreaterThan(75);
    expect(wide.teeth[middle]).toBeGreaterThan(4);
    expect(wide.teeth[middle]).toBeLessThan(10);
    expect(wide.lower[middle]).toBeGreaterThan(2);
    expect(wide.tongue[middle]).toBeGreaterThan(20);
    expect(Math.max(...wide.teeth)).toBeGreaterThan(wide.teeth[middle] * 1.5); // 牙
    expect(inspectMouth('a', { width: 10, height: 10, data: new Uint8ClampedArray(400) }, { x: 0, y: 0 }, 1)).toBeNull();
  });

  it('開きの順に位置を割り当てる', () => {
    expect(named('closed').open).toBe(0);
    expect(named('wide_open').open).toBe(1);
    expect(named('slight_open').open).toBeGreaterThan(0.1);
    expect(named('slight_open').open).toBeLessThan(named('a').open);
    expect(named('u').open).toBeNull();
    placeKeys(keys, { slight_open: { open: 0.5 } });
    expect(named('slight_open').open).toBe(0.5);
  });

  it('重みの合計は 1 で、開きに応じて途切れずに変わる', () => {
    let before = blendShape(mouthWeights(keys, input())).gap;
    expect(before).toBeCloseTo(named('closed').gap, 3);
    for (let i = 1; i <= 100; i++) {
      let weights = mouthWeights(keys, input({ aa: i / 100 })), gap = blendShape(weights).gap;
      expect(sum(weights)).toBeCloseTo(1, 6);
      expect(gap).toBeGreaterThanOrEqual(before - 0.01);
      expect(gap - before).toBeLessThan(2.5);
      before = gap;
    }
    for (let mix of [{ ou: 1 }, { ou: 1, aa: 1 }, { ih: 1, oh: 0.5 }, { smile: 1, aa: 0.4 }, { ou: 0.4, open: 0.5 }]) expect(sum(mouthWeights(keys, input(mix)))).toBeCloseTo(1, 6);
    expect(mouthWeights(keys, input({ ou: 1 })).get(named('u'))).toBeCloseTo(1, 6);
    expect(mouthWeights(keys, input({ smile: 1 })).get(named('original'))).toBeCloseTo(1, 6);
  });

  it('見本そのものの形では、絵を動かさない', () => {
    for (let key of keys) {
      let shape = blendShape(new Map([[key, 1]])), list = textureWeights(new Map([[key, 1]]));
      for (let mesh of [baseMesh(shape, [key], [list[0].base], 1.5), teethMesh(shape, [key], [1])]) {
        let front = mesh.at.length === (COLUMNS + 1) * 4;
        for (let i = 0; i < mesh.at.length; i += 2) {
          let c = front ? i / 2 % (COLUMNS + 1) : Math.min(COLUMNS, Math.max(0, i / 2 % (COLUMNS + 3) - 1));
          if (front && !(key.hollow && key.teeth[c] > key.rimTop[c])) continue; // 歯の無い列は面積が無い
          if (!front && key.top[c] + key.rimTop[c] < mesh.at[i + 1] && mesh.at[i + 1] < key.top[c] + key.teeth[c]) continue; // 上の歯に隠れる所
          expect(mesh.from[0][i] * key.w + key.x).toBeCloseTo(mesh.at[i], 2);
          expect(mesh.from[0][i + 1] * key.h + key.y).toBeCloseTo(mesh.at[i + 1], 2);
        }
      }
    }
  });

  it('どの途中の形でも、網目が裏返らず、歯は口の外へ出ない', () => {
    for (let aa = 0; aa <= 1; aa += 0.05) for (let ou of [0, 0.5, 1]) for (let corner of [-1, 0, 1]) {
      let weights = mouthWeights(keys, input({ aa: aa, ou: ou })), shape = bendShape(blendShape(weights), corner, 1, 1.5);
      let list = textureWeights(weights), used = list.map(item => item.key);
      let mesh = baseMesh(shape, used, list.map(item => item.base), 1.5), width = COLUMNS + 3;
      for (let i = width; i < mesh.at.length / 2; i++) expect(mesh.at[i * 2 + 1]).toBeGreaterThanOrEqual(mesh.at[(i - width) * 2 + 1] - 0.001);
      for (let i = 0; i < mesh.at.length / 2; i++) expect(mesh.amount.reduce((total, amount) => total + amount[i], 0)).toBeCloseTo(1, 4);
      let teeth = teethMesh(shape, used, list.map(item => item.teeth));
      for (let c = 0; c <= COLUMNS; c++) expect(teeth.at[(COLUMNS + 1 + c) * 2 + 1]).toBeLessThanOrEqual(shape.bottom[c] + 0.001);
    }
  });

  it('への字は真ん中が上がり端が下がる。困り口は片側が上がり片側が下がる。0 なら変えない', () => {
    let closed = blendShape(new Map([[named('closed'), 1]]));
    expect(curveShape(closed, 0, 0, 1.5)).toBe(closed);
    let frown = curveShape(closed, 1, 0, 1.5), mid = COLUMNS / 2;
    expect(frown.top[mid] - closed.top[mid]).toBeLessThan(0);
    expect(frown.top[0] - closed.top[0]).toBeGreaterThan(0);
    expect(frown.top[COLUMNS] - closed.top[COLUMNS]).toBeGreaterThan(0);
    let wave = curveShape(closed, 0, 1, 1.5), left = Math.round(COLUMNS * 0.2), right = COLUMNS - left;
    expect(wave.top[left] - closed.top[left]).toBeGreaterThan(0); // 向かって左が下がる
    expect(wave.top[right] - closed.top[right]).toBeLessThan(0);
    expect(wave.top[mid]).toBeCloseTo(closed.top[mid], 3);
    expect(wave.xs).toEqual(closed.xs);
  });

  it('片側の口角だけ上げる。反対の端は少しだけ下げる', () => {
    let closed = blendShape(new Map([[named('closed'), 1]]));
    let right = curveShape(closed, 0, 0, 1.5, 1), left = curveShape(closed, 0, 0, 1.5, -1);
    expect(right.top[COLUMNS] - closed.top[COLUMNS]).toBeLessThan(-5); // 向かって右の端が上がる
    expect(right.top[0] - closed.top[0]).toBeGreaterThan(0);
    expect(right.top[0] - closed.top[0]).toBeLessThan(closed.top[COLUMNS] - right.top[COLUMNS]);
    expect(right.xs[COLUMNS]).toBeGreaterThan(closed.xs[COLUMNS]);
    expect(right.xs[0]).toBeCloseTo(closed.xs[0], 3);
    expect(left.top[0] - closed.top[0]).toBeLessThan(-5);
    expect(left.top[COLUMNS] - closed.top[COLUMNS]).toBeGreaterThan(0);
  });

  it('閉じていく途中で、上の歯は縮めずに隠す', () => {
    let slight = named('slight_open'), closed = named('closed');
    let shape = blendShape(new Map([[slight, 0.4], [closed, 0.6]]));
    expect(shape.teeth[COLUMNS / 2]).toBeCloseTo(slight.teeth[COLUMNS / 2], 3);
    expect(shape.tongue[COLUMNS / 2]).toBeLessThan(slight.tongue[COLUMNS / 2]);
    expect(teethMesh(blendShape(new Map([[closed, 1]])), [closed], [0]).any).toBeFalse();
  });

  it('入力の追いつき方: 開くのは速く、小さな揺れは抑える', () => {
    let run = (from: number, to: number, seconds: number) => { let value = from; for (let t = 0; t < seconds - 1e-6; t += 1 / 60) value = follow(value, to, 1 / 60, 0.02, 0.035, 0.04); return value; };
    expect(run(0, 1, 0.05)).toBeGreaterThan(0.75);
    expect(run(1, 0, 0.15)).toBeLessThan(0.1);
    expect(Math.abs(follow(0.3, 0.32, 1 / 60, 0.02, 0.035, 0.04) - 0.3)).toBeLessThan(0.006);
    expect(run(0.3, 0.32, 2)).toBeCloseTo(0.32, 2); // 抑えても、最後には追いつく
    expect(follow(NaN, 0.5, 1 / 60, 0.02, 0.035, 0.04)).toBe(0.5);
  });

  it('manifest で形を補える', () => {
    let manifest = parseManifest({ layers: [{ id: 'mouth__a', mouth: { open: 2, corners: [[1, 2], [3, 4]], tongue: false, upper: [[1, 2]], color: 'red' } }] });
    expect(manifest.layers['mouth__a'].mouth).toEqual({ open: 1, corners: [[1, 2], [3, 4]], tongue: false });
    expect(manifest.warnings.length).toBe(1);
    let key = inspectMouth('a', draw(120, 70), { x: 0, y: 0 }, 1.5, { teeth_upper: false, corners: [[10, 10], [110, 10]] });
    expect(Math.max(...key.teeth)).toBe(0);
    expect(key.xs[0]).toBe(10);
  });
});
