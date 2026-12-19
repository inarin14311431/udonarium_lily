import { encodePuppet, decodePuppet, PuppetLayer, readPuppetHeader, replaceHeader, roleOf } from './puppet-format';
import { parseManifest } from './puppet-manifest';
import { layerWindow, visiblePicture } from './puppet-window';

describe('puppet-format の役割の判定', () => {
  const expectRoles = (cases: { [name: string]: string }) => {
    for (let name of Object.keys(cases)) expect(`${name}: ${roleOf(name).role}`).toBe(`${name}: ${cases[name]}`);
  };

  it('毛束の呼び名(cheek・flip・cap)を、頬・唇・帽子と間違えない', () => {
    expectRoles({
      hair_back_cap: 'hairBack', hair_side_L_cheek_gold: 'hairSide', hair_side_L_cheek_tip: 'hairSide', hair_side_R_cheek_silver: 'hairSide',
      hair_side_L_flip_cream: 'hairSide', hair_side_L_flip_gold: 'hairSide', hair_side_R_upper_flip: 'hairSide',
      hair_side_R_mid_flip: 'hairSide', hair_side_R_low_flip: 'hairSide',
    });
    expect(roleOf('hair_side_L_cheek_gold').side).toBe('L');
    expect(roleOf('hair_side_R_low_flip').side).toBe('R');
    expect(roleOf('体/髪/hair_side_R_low_flip')).toEqual({ role: 'hairSide', side: 'R' });
  });

  it('語の途中に含まれるだけの lip・ear・cap などは、役割とみなさない', () => {
    expectRoles({ clip: 'body', heart_mark: 'body', gear: 'body', cape: 'body', chest: 'body', surface: 'body', brown_coat: 'body' });
  });

  it('これまでの名前の判定は変わらない', () => {
    expectRoles({
      '前髪': 'hairFront', '後ろ髪': 'hairBack', '横髪_L': 'hairSide', '前髪の影': 'hairShadow', hair_highlight: 'hairHighlight',
      face_skin: 'face', '頬_L': 'blush', cheek_R: 'blush', UpperLip: 'lipUpper', lower_lip: 'lipLower', mouth_lip_upper: 'lipUpper',
      Eyelash_L: 'lashUpper', eyebrow_R: 'brow', ear_L: 'ear', hat: 'hat', cap: 'hat', neck_skin: 'neck', chin: 'neck', '顎': 'neck',
      side_L_front: 'hairSide', mouth__a: 'mouthShape', eye_R__closed: 'eyeShape', garment_hood: 'body', neck_guard: 'body',
    });
  });

  it('manifest に書いた役割が優先される。hair_side のような書き方も受け取る', () => {
    let manifest = parseManifest({ layers: [{ id: 'clip', role: 'hairSide' }, { id: 'b', role: 'hair_back' }, { id: 'c', role: 'garment' }] });
    expect(manifest.layers['clip'].role).toBe('hairSide');
    expect(manifest.layers['b'].role).toBe('hairBack');
    expect(manifest.layers['c'].role).toBeUndefined();
  });
});

describe('puppet-format のマスクとクリッピング', () => {
  // 左半分だけ見せるマスクのついた絵と、丸ではなく右半分だけの土台に重ねたクリッピングの絵
  const box = (w: number, h: number, paint: (context: CanvasRenderingContext2D) => void) => {
    let canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    paint(canvas.getContext('2d'));
    return canvas;
  };
  const full = (color: string) => box(10, 10, context => { context.fillStyle = color; context.fillRect(0, 0, 10, 10); });
  const layer = (name: string, extra: Partial<PuppetLayer>): PuppetLayer =>
    ({ name: name, role: 'eyeWhite', side: 'L', blend: 'normal', opacity: 1, x: 20, y: 30, w: 10, h: 10, offset: 0, length: 0, mime: '', ...extra });
  const alpha = (picture: any, x: number, y: number) => {
    let canvas = box(picture.width, picture.height, context => context.drawImage(picture, 0, 0));
    return canvas.getContext('2d').getImageData(x, y, 1, 1).data[3];
  };
  const source = () => ({
    layers: [layer('white', { mask: 0 }), layer('base', { x: 25, role: 'mouthInside' }), layer('tongue', { clip: 1, role: 'tongue' }), layer('plain', {})],
    images: [full('#fff'), full('#800'), full('#f88'), full('#0f0')],
    masks: [{ x: 20, y: 30, w: 5, h: 10, outside: 0, offset: 0, length: 0, mime: '' }],
    maskImages: [box(5, 10, context => { context.fillStyle = '#fff'; context.fillRect(0, 0, 5, 10); })],
  });

  it('マスクは絵に焼き込まず、見せる範囲として掛ける', () => {
    let item = source();
    expect(alpha(item.images[0], 8, 5)).toBe(255); // 描き足しは残っている
    let shown = visiblePicture(item, 0);
    expect(alpha(shown, 2, 5)).toBe(255);
    expect(alpha(shown, 8, 5)).toBe(0);
  });

  it('範囲の外を見せるマスク(outside 1)も扱う', () => {
    let item = source();
    item.masks[0] = { ...item.masks[0], outside: 1 };
    item.maskImages[0] = box(5, 10, () => { /* 全部隠す */ });
    let shown = visiblePicture(item, 0);
    expect(alpha(shown, 2, 5)).toBe(0);
    expect(alpha(shown, 8, 5)).toBe(255);
  });

  it('クリッピングは、先のレイヤーの内側だけを見せる', () => {
    let shown = visiblePicture(source(), 2);
    expect(alpha(shown, 2, 5)).toBe(0);
    expect(alpha(shown, 7, 5)).toBe(255);
  });

  it('マスクもクリッピングも無ければ、元の絵をそのまま使う', () => {
    let item = source();
    expect(layerWindow(item, 3)).toBeNull();
    expect(visiblePicture(item, 3)).toBe(item.images[3]);
  });

  it('マスクを .p2d に入れて読み戻せる。設定だけの差し替えもできる', async () => {
    let item = source();
    let blob = (canvas: HTMLCanvasElement) => new Promise<Blob>(resolve => canvas.toBlob(resolve, 'image/png'));
    let packed = await encodePuppet({ name: 'a', width: 64, height: 64, layers: item.layers, masks: item.masks },
      await Promise.all(item.images.map(blob)), await Promise.all(item.maskImages.map(blob)));
    let keyforms: any = { format: 'p2d-keyforms', version: 1, canvas: [64, 64], points: [], forms: [] };
    let puppet = await decodePuppet(await replaceHeader(await packed.arrayBuffer(), { keyforms: keyforms }).arrayBuffer());
    expect(puppet.masks.length).toBe(1);
    expect(puppet.masks[0].width).toBe(5);
    expect(puppet.images.length).toBe(4);
    expect(puppet.header.layers[2].clip).toBe(1);
    expect(puppet.header.keyforms).toEqual(keyforms);
  });

  it('固有の奥行きと節の数(E10)を入れて読み戻せる。undefined を渡すと、入っていた奥行きが消える', async () => {
    let image = await new Promise<Blob>(resolve => full('#fff').toBlob(resolve, 'image/png'));
    let data = await (await encodePuppet({ name: 'a', width: 64, height: 64, layers: [layer('a', { bone: { stiff: 0.5, joints: 7 } })] }, [image])).arrayBuffer();
    expect('depth' in readPuppetHeader(data).header).toBeFalse();
    let depth: any = { format: 'p2d-depth', version: 1, points: [] };
    let packed = await replaceHeader(data, { depth: depth, config: { lab: { shapes: true, hybrid: true } } }).arrayBuffer();
    let header = (await decodePuppet(packed)).header;
    expect(header.depth).toEqual(depth);
    expect(header.config.lab).toEqual({ shapes: true, hybrid: true });
    expect(header.layers[0].bone).toEqual({ stiff: 0.5, joints: 7 });
    expect('depth' in readPuppetHeader(await replaceHeader(packed, { depth: undefined }).arrayBuffer()).header).toBeFalse();
  });

  it('マスクの無い、これまでの .p2d も読める', async () => {
    let image = await new Promise<Blob>(resolve => full('#fff').toBlob(resolve, 'image/png'));
    let data = await (await encodePuppet({ name: 'old', width: 64, height: 64, layers: [layer('a', {})] }, [image])).arrayBuffer();
    expect(readPuppetHeader(data).header.masks).toBeUndefined();
    let puppet = await decodePuppet(data);
    expect(puppet.images.length).toBe(1);
    expect(puppet.masks).toEqual([]);
  });
});
