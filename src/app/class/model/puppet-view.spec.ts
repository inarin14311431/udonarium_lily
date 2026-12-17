import { contourShift, makeContour, parseViewMaterials, viewWeights } from './puppet-view';
import { decodePuppet, encodePuppet } from './puppet-format';

describe('視点別素材', () => {
  let source = () => ({
    format: 'p2d-view-materials-proposal', version: 1, canvas: [100, 100], coordinate_space: 'posed_canvas_before_roll_breath',
    forms: [
      { yaw: -28, pitch: 0, replace: [{ target: 'face', image: 'a.png', psd_layer: 'face_m' }] },
      { yaw: 28, pitch: 0, replace: [{ target: 'face', psd_layer: 'face_p', match: [{ from: [1, 2], to: [3, 4] }, { from: 'x' }] }] },
    ],
  });

  it('制作側の JSON を読み、壊れた対応点は捨てる', () => {
    let { data, warnings } = parseViewMaterials(source());
    expect(warnings).toEqual([]);
    expect(data.forms.map(form => form.yaw)).toEqual([-28, 28]);
    expect(data.forms[1].replace).toEqual([{ target: 'face', layer: 'face_p', match: [{ from: [1, 2], to: [3, 4] }] }]);
  });

  it('正面・上下・同じ向きの2つ目と、知らない座標系は使わない', () => {
    let item = source();
    item.forms.push({ yaw: 0, pitch: 0, replace: [] }, { yaw: 14, pitch: 0, replace: [] }, { yaw: 28, pitch: 10, replace: [] });
    let { data, warnings } = parseViewMaterials(item);
    expect(data.forms.length).toBe(2);
    expect(warnings.length).toBe(3);
    expect(parseViewMaterials({ ...source(), coordinate_space: 'other' }).data).toBeNull();
    expect(parseViewMaterials({ format: 'p2d-keyforms', forms: [] }).data).toBeNull();
  });

  it('正面では原画だけ、端では斜めの絵だけになる', () => {
    for (let blend of [true, false]) {
      expect(viewWeights(0, blend)).toEqual({ shape: 0, front: 1, side: 0 });
      expect(viewWeights(1, blend)).toEqual({ shape: 1, front: 0, side: 1 });
    }
    // 顔の面は、途中でも合計が 1(透けない)
    for (let t = 0; t <= 1; t += 0.1) expect(viewWeights(t, true).front + viewWeights(t, true).side).toBeCloseTo(1, 6);
  });

  it('輪郭の上の点は、相手の輪郭の上へ移る', () => {
    let from = makeContour([[10, 0], [10, 50]], [[30, 0], [30, 50]]), to = makeContour([[10, 0], [10, 50]], [[40, 0], [40, 50]]);
    expect(contourShift(from, to, 10, 25)).toBeCloseTo(0, 4);
    expect(contourShift(from, to, 30, 25)).toBeCloseTo(10, 4);
    expect(contourShift(from, to, 20, 25)).toBeCloseTo(5, 4);
    expect(contourShift(from, to, 99, 99)).toBeCloseTo(10, 4);
    expect(contourShift(null, to, 20, 25)).toBe(0);
    expect(makeContour([], [])).toBeNull();
  });

  it('.p2d に入れて、取り出せる', async () => {
    let canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    let image = await new Promise<Blob>(resolve => canvas.toBlob(resolve, 'image/png'));
    let place = { x: 0, y: 0, w: 2, h: 2, offset: 0, length: 0, mime: '' };
    let blob = await encodePuppet({
      name: 'a', width: 2, height: 2, layers: [{ ...place, name: 'face', role: 'face', side: '', blend: 'normal', opacity: 1 }],
      views: [{ ...place, yaw: 28, target: 'face' }],
    }, [image], [], [image]);
    let puppet = await decodePuppet(await blob.arrayBuffer());
    expect(puppet.header.layers.length).toBe(1);
    expect(puppet.views.length).toBe(1);
    expect(puppet.header.views[0].yaw).toBe(28);
  });
});
