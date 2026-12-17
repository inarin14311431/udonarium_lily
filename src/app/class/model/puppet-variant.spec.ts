import { pickMouthVariant, pickEyeVariant, holdVariant, ORIGINAL_MOUTH } from './puppet-variant';
import { variantOf, roleOf, defaultGroup } from './puppet-format';
import { parseManifest, resolveNames } from './puppet-manifest';

describe('口の差分', () => {
  const all = ['closed', 'slight_open', 'wide_open', 'a', 'i', 'u', 'e', 'o'];
  it('開き0は閉口、笑顔のときは原画の口', () => {
    expect(pickMouthVariant(all, {}, 0, 0)).toBe('closed');
    expect(pickMouthVariant(all, {}, 0, 0.8)).toBe(ORIGINAL_MOUTH);
  });
  it('開きに応じて切り替える', () => {
    expect(pickMouthVariant(all, {}, 0.25, 0)).toBe('slight_open');
    expect(pickMouthVariant(all, {}, 0.6, 0)).toBe('a');
    expect(pickMouthVariant(all, {}, 0.9, 0)).toBe('wide_open');
    expect(pickMouthVariant(all, { ih: 0.8 }, 0.3, 0)).toBe('i');
  });
  it('差分が無ければ曲線の口(null)', () => {
    expect(pickMouthVariant([], {}, 0.5, 0)).toBeNull();
    expect(pickMouthVariant(['a'], {}, 0, 0)).toBeNull();
  });
  it('短い間は切り替えない', () => {
    let state = { current: 'a', since: 1 };
    expect(holdVariant(state, 'i', 1.02)).toBe('a');
    expect(holdVariant(state, 'i', 1.2)).toBe('i');
  });
});

describe('役割とグループ', () => {
  it('差分の名前を読む', () => {
    expect(variantOf('mouth__a')).toEqual({ family: 'mouth', variant: 'a' });
    expect(roleOf('mouth__a').role).toBe('mouthShape');
    expect(roleOf('eye_R__closed').role).toBe('eyeShape');
  });
  it('首元のガード・金具は体、首の肌だけが首', () => {
    expect(defaultGroup(roleOf('neck_guard').role)).toBe('body');
    expect(defaultGroup(roleOf('neck_hardware').role)).toBe('body');
    expect(defaultGroup(roleOf('neck_skin').role)).toBe('neck');
    expect(defaultGroup(roleOf('garment_body').role)).toBe('body');
    expect(defaultGroup(roleOf('hair_bang_L').role)).toBe('head');
  });
  it('manifest を読む', () => {
    let manifest = parseManifest([{ id: 'mouth__a', replace_ids: ['mouth_lip_upper'], group: 'head' }]);
    expect(manifest.layers['mouth__a'].replaces).toEqual(['mouth_lip_upper']);
    expect(resolveNames(['mouth_lip_upper', 'x'], ['f/mouth_lip_upper']).missing).toEqual(['x']);
  });
});

describe('目の差分', () => {
  const all = ['half', 'closed', 'smile_closed'];
  it('開いているときは曲線の目', () => {
    expect(pickEyeVariant(all, 1, 0)).toBeNull();
    expect(pickEyeVariant(all, 0.6, 0)).toBeNull();
  });
  it('閉じ・半目・笑い目を選ぶ', () => {
    expect(pickEyeVariant(all, 0, 0)).toBe('closed');
    expect(pickEyeVariant(all, 0.3, 0)).toBe('half');
    expect(pickEyeVariant(all, 0, 1)).toBe('smile_closed');
  });
  it('差分が無ければ null', () => {
    expect(pickEyeVariant([], 0, 0)).toBeNull();
    expect(pickEyeVariant(['half'], 0, 0)).toBeNull();
  });
});
