import { flattenPsdLayers } from './psd-to-puppet';

// ag-psd の children は手前から奥の順。flattenPsdLayers は描画順(奥から手前)に直す
function layer(name: string, extra: any = {}): any {
  return { name: name, imageData: { width: 1, height: 1 }, ...extra };
}

describe('psd-to-puppet flattenPsdLayers', () => {
  it('最前面が先頭の並びを、奥から手前の描画順に反転する', () => {
    // PSD パネルでは 前髪 が最前面、後ろ髪 が最奥
    let flat = flattenPsdLayers([layer('前髪'), layer('顔'), layer('後ろ髪')]);
    expect(flat.map(item => item.name)).toEqual(['後ろ髪', '顔', '前髪']);
  });

  it('フォルダの中も階層ごとに反転し、フォルダの位置は保つ', () => {
    let flat = flattenPsdLayers([
      layer('前髪'),
      { name: '目', children: [layer('上まつ毛'), layer('虹彩'), layer('白目')] },
      layer('顔'),
      layer('後ろ髪'),
    ]);
    expect(flat.map(item => item.name)).toEqual(['後ろ髪', '顔', '目/白目', '目/虹彩', '目/上まつ毛', '前髪']);
  });

  it('非表示のレイヤーとフォルダは使わない', () => {
    let flat = flattenPsdLayers([
      layer('前髪'),
      { name: '隠し', hidden: true, children: [layer('顔')] },
      layer('後ろ髪', { hidden: true }),
      layer('体'),
    ]);
    expect(flat.map(item => item.name)).toEqual(['体', '前髪']);
  });

  it('フォルダの不透明度を中のレイヤーに掛ける', () => {
    let flat = flattenPsdLayers([
      { name: '頬', opacity: 0.5, children: [layer('チーク', { opacity: 0.4 })] },
    ]);
    expect(flat.length).toBe(1);
    expect(flat[0].opacity).toBeCloseTo(0.2);
  });

  it('絵のないレイヤーは除く', () => {
    let flat = flattenPsdLayers([layer('前髪'), { name: '空' }, layer('後ろ髪')]);
    expect(flat.map(item => item.name)).toEqual(['後ろ髪', '前髪']);
  });
});
