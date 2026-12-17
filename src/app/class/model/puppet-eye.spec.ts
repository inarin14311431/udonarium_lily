import { EyePicture, EyeShape, gazeTravel, inspectEye, lidOpen, pupilScale, rollEye } from './puppet-eye';
import { isHairBase } from './puppet-format';
import { LEGACY_TUNING, TUNING, tuningOf } from './puppet-tuning';
import { pickEyeVariant } from './puppet-variant';

function picture(w: number, h: number, solid: (x: number, y: number) => boolean): EyePicture {
  let data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) data[(y * w + x) * 4 + 3] = 255;
  return { width: w, height: h, data: data };
}

describe('瞳の動き', () => {
  const circle = (x: number, y: number) => Math.hypot(x - 49.5, y - 49.5) <= 50;
  const white = { x: 0, y: 0, w: 160, h: 100 }, iris = { x: 35, y: 0, w: 100, h: 100 };
  const full = picture(160, 100, () => true);
  const shape = (part: Partial<EyeShape> = {}): EyeShape => ({ white: white, iris: iris, hole: false, seam: false, cutTop: false, cutBottom: false, ...part });

  it('丸い虹彩と、まぶたの形に切れた虹彩、塗られていない白目を見分ける', () => {
    expect(inspectEye(white, iris, picture(100, 100, circle), full, white)).toEqual(shape());
    expect(inspectEye(white, iris, picture(100, 100, (x, y) => 20 < y && circle(x, y) || y <= 20), full, white).cutTop).toBe(true);
    let ring = picture(160, 100, x => x < 40 || 130 < x);
    expect(inspectEye(white, iris, picture(100, 100, circle), ring, white).hole).toBe(true);
    // 虹彩の縁の暗い線が残った白目と、縁の線の無い、上ほど暗い白目
    let paint = (tone: (x: number, y: number) => number) => {
      let result = picture(200, 100, () => true);
      for (let i = 0; i < 200 * 100; i++) result.data.fill(tone(i % 200, Math.floor(i / 200)), i * 4, i * 4 + 3);
      return result;
    };
    let wide = { x: 0, y: 0, w: 200, h: 100 }, middle = { x: 50, y: 0, w: 100, h: 100 };
    let line = paint((x, y) => Math.abs(Math.hypot(x - 100, y - 50) - 50) < 2 ? 60 : 230);
    expect(inspectEye(wide, middle, picture(100, 100, circle), line, wide).seam).toBe(true);
    expect(inspectEye(wide, middle, picture(100, 100, circle), paint((x, y) => 120 + y), wide).seam).toBe(false);
  });

  it('大きさの違う両目でも、目の幅に対して同じ割合だけ動く', () => {
    let small: EyeShape = { ...shape(), white: { x: 300, y: 0, w: 80, h: 50 }, iris: { x: 312, y: 0, w: 50, h: 50 } };
    let eyes = [shape(), small], a = gazeTravel(eyes, 0, [10, 6]), b = gazeTravel(eyes, 1, [10, 6]);
    expect(a.left / 160).toBeCloseTo(b.left / 80, 6);
    expect(a.right / 160).toBeCloseTo(b.right / 80, 6);
    expect(a.right).toBeGreaterThan(10);
  });

  it('穴が開く素材では、以前の移動量を超えない', () => {
    let travel = gazeTravel([shape({ hole: true })], 0, [10, 6]);
    expect(Math.max(travel.left, travel.right)).toBeLessThanOrEqual(10);
    expect(Math.max(travel.up, travel.down)).toBeLessThanOrEqual(6);
    expect(gazeTravel([shape({ cutTop: true })], 0, [10, 6]).down).toBeLessThanOrEqual(6);
  });

  it('正面では絵を変えず、横を向くと行き先の側ほど縮む', () => {
    for (let d of [-45, 0, 45]) expect(rollEye(d, 0, 90, 1)).toBe(d);
    expect(rollEye(0, 30, 90, 1)).toBeCloseTo(30, 6);
    expect(rollEye(20, 30, 90, 0)).toBe(50);
    let near = rollEye(0, 30, 90, 1) - rollEye(-45, 30, 90, 1), far = rollEye(45, 30, 90, 1) - rollEye(0, 30, 90, 1);
    expect(far).toBeLessThan(near);
    expect(far + near).toBeLessThan(90);
    let last = -Infinity; // 裏返らない
    for (let d = -60; d <= 60; d += 5) { let value = rollEye(d, 38, 90, 1); expect(value).toBeGreaterThan(last); last = value; }
  });

  it('瞳孔は、丸ければ均等に、縦長なら主に横へ広がる', () => {
    expect(pupilScale(0, 10, 30)).toEqual([1, 1]);
    let [x, y] = pupilScale(1, 20, 20);
    expect(x).toBe(y);
    [x, y] = pupilScale(1, 10, 30);
    expect(x - 1).toBeGreaterThan((y - 1) * 2);
    expect(pupilScale(-5, 20, 20)[0]).toBeGreaterThan(0);
  });

  it('上を見ると少し開き、下を見ると下がる。閉じた目は開かない', () => {
    expect(lidOpen(1, 0, 1)).toBe(1);
    expect(lidOpen(1, -1, 1)).toBeGreaterThan(1);
    expect(lidOpen(1, 1, 1)).toBeLessThan(1);
    expect(lidOpen(0, -1, 1)).toBe(0);
    expect(lidOpen(1, 1, 0)).toBe(1);
  });

  it('視線を外しているときは、描いた半目を使わない。閉じ目は使う', () => {
    let all = ['half', 'closed'];
    expect(pickEyeVariant(all, 0.3, 0)).toBe('half');
    expect(pickEyeVariant(all, 0.3, 0, undefined, true)).toBeNull();
    expect(pickEyeVariant(all, 0.05, 0, undefined, true)).toBe('closed');
  });
});

describe('動きの調整値', () => {
  it('何も書かなければ既定、legacy なら以前の動き、書いた項目はその上に重なる', () => {
    expect(tuningOf(undefined)).toEqual(TUNING);
    expect(tuningOf({ yawLimit: 15 }).yawLimit).toBe(15);
    let legacy = tuningOf({ tuning: { legacy: true, gazeX: 2 } });
    expect(legacy.gazeAuto).toBe(LEGACY_TUNING.gazeAuto);
    expect(legacy.gazeX).toBe(2);
    expect(tuningOf({ tuning: { gazeX: 99, hairSway: NaN } as any })).toEqual({ ...TUNING, gazeX: 4 });
  });

  it('前髪の下地の名前を見分ける', () => {
    for (let name of ['hair_front_base', '前髪/hair_bang_under', 'hair_contact_fill_L']) expect(isHairBase(name)).toBe(true);
    for (let name of ['hair_bang_contact_L', 'hair_back_cap', 'hair_bang_L_gold_mid']) expect(isHairBase(name)).toBe(false);
  });
});
