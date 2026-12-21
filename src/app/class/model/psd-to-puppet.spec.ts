import { flattenPsdLayers, isFrontFirst } from './psd-to-puppet';

function layer(name: string, extra: any = {}): any {
  return { name: name, imageData: { width: 1, height: 1 }, ...extra };
}

describe('psd-to-puppet のレイヤーの並び', () => {
  // ag-psd の children は、規格どおりなら先頭が最背面
  it('奥から手前の並びは、そのままの順にする', () => {
    let children = [layer('torso'), layer('face'), layer('hair_back'), layer('bang_center')];
    expect(isFrontFirst(flattenPsdLayers(children, false))).toBe(false);
  });

  it('前髪・目が体・後ろ髪より先に並んでいれば、手前から奥の並びと判定する', () => {
    let children = [layer('bang_center'), layer('iris_L'), layer('face'), layer('neck'), layer('hair_back_L'), layer('torso')];
    expect(isFrontFirst(flattenPsdLayers(children, false))).toBe(true);
    expect(flattenPsdLayers(children, true).map(item => item.name)).toEqual(['torso', 'hair_back_L', 'neck', 'face', 'iris_L', 'bang_center']);
  });

  it('体を回した絵・補完が上にまとめて足されても、並びの判定は変わらない(E31)', () => {
    let turned = ['neck_skin__turn_R24', 'arm_lower_L__turn_R24', 'arm_upper_L__turn_R24', 'garment_chest__turn_R24', 'neck_guard__turn_R', 'garment_body__cover', 'arm_upper_R__cover', 'arm_upper_L__cover'];
    let children = [...turned, ...turned, layer('bang_center'), layer('iris_L'), layer('face'), layer('neck'), layer('hair_back_L'), layer('torso')].map(item => typeof item === 'string' ? layer(item) : item);
    expect(isFrontFirst(flattenPsdLayers(children, false))).toBe(true);
  });

  it('判定できる部位が片方しかなければ、反転しない', () => {
    expect(isFrontFirst(flattenPsdLayers([layer('bang_center'), layer('iris_L')], false))).toBe(false);
  });

  it('反転するときは、フォルダの中も階層ごとに反転する', () => {
    let flat = flattenPsdLayers([
      layer('前髪'),
      { name: 'パーツ', children: [layer('上まつ毛'), layer('虹彩'), layer('白目')] },
      layer('顔'),
    ], true);
    expect(flat.map(item => item.name)).toEqual(['顔', 'パーツ/白目', 'パーツ/虹彩', 'パーツ/上まつ毛', '前髪']);
  });

  it('非表示のレイヤーは使わず、フォルダの不透明度を中に掛ける', () => {
    let flat = flattenPsdLayers([
      layer('後ろ髪', { hidden: true }),
      { name: '頬', opacity: 0.5, children: [layer('チーク', { opacity: 0.4 })] },
    ], false);
    expect(flat.length).toBe(1);
    expect(flat[0].opacity).toBeCloseTo(0.2);
  });

  it('クリッピング先は、同じフォルダの、すぐ奥にあるクリッピングでないレイヤー', () => {
    let image = { width: 1, height: 1 };
    let cavity: any = { name: 'cavity', imageData: image }, teeth: any = { name: 'teeth', clipping: true, imageData: image }, tongue: any = { name: 'tongue', clipping: true, imageData: image };
    let flat = flattenPsdLayers([{ name: 'face', imageData: image }, cavity, teeth, tongue], false);
    expect(flat.map(item => item.base?.name)).toEqual([undefined, undefined, 'cavity', 'cavity']);
    let reversed = flattenPsdLayers([tongue, teeth, cavity, { name: 'face', imageData: image }], true);
    expect(reversed.map(item => item.base?.name)).toEqual([undefined, undefined, 'cavity', 'cavity']);
  });
});
