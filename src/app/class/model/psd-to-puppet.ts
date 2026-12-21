// PSD(パーツ分けした立ち絵)を .p2d にする。ブラウザの中だけで行い、PSD そのものは送らない。
// ag-psd は大きいので、使うときだけ読み込む。
import { blendOf, defaultGroup, encodePuppet, PuppetLayer, PuppetMask, PuppetRole, roleOf, variantOf, isHairBase } from './puppet-format';
import { overrideFor, PuppetManifest, resolveNames } from './puppet-manifest';
import { isHandPiece } from './puppet-arm';
import { PuppetViewMaterial } from './puppet-view';
import { PuppetPictures, visiblePicture } from './puppet-window';

export interface PuppetConversion {
  blob: Blob;
  name: string;
  width: number;
  height: number;
  layers: { name: string, role: string, side: string }[];
  warnings: string[];
  preview: Blob; // 重ねた見た目(確認用)
}

const MAX_SIDE = 2048; // 大きすぎる PSD は縮める

// 目の差分を描くとき、置き換えるもの(replace_ids が無いときの既定。同じ側の目)
const EYE_PARTS = new Set<PuppetRole>(['eyeWhite', 'iris', 'pupil', 'eyeHighlight', 'lashUpper', 'lashLower', 'crease']);
// 口の差分を描くとき、置き換えるもの
const MOUTH_PARTS = new Set<PuppetRole>(['lipUpper', 'lipLower', 'teethUpper', 'teethLower', 'tongue', 'mouthInside']);

export async function convertPsd(file: File, name: string, manifest: PuppetManifest = null): Promise<PuppetConversion> {
  let { readPsd } = await import('ag-psd');
  let psd = readPsd(await file.arrayBuffer(), { useImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  let scale = Math.min(1, MAX_SIDE / Math.max(psd.width, psd.height));
  let width = Math.round(psd.width * scale);
  let height = Math.round(psd.height * scale);

  // フォルダの中も平らにする。非表示のレイヤーは、表情差分(mouth__a など)だけ読む。
  // PSD の規格では、ag-psd の children は先頭が最背面(奥から手前)。ところが、ツールで書き出した PSD には
  // 手前から奥の順に書いたものがあるので、顔と髪・体などの前後関係から、どちらの並びかを判定して合わせる
  let reversed = isFrontFirst(flattenPsdLayers(psd.children, false));
  let flat = flattenPsdLayers(psd.children, reversed);
  if (!flat.length) throw new Error('絵の入ったレイヤーがありません');

  let layers: PuppetLayer[] = [];
  let images: Blob[] = [];
  let warnings: string[] = [];
  if (manifest) warnings.push(...manifest.warnings);
  if (reversed) warnings.push('レイヤーが手前から奥の順に並んでいたので、奥から手前の順に直して読みました');
  let pictures: HTMLCanvasElement[] = [];
  let masks: PuppetMask[] = [];
  let maskPictures: HTMLCanvasElement[] = [];
  let maskKeys = new Map<string, number>(); // 同じ中身のマスクは1枚にまとめる
  let places = new Map<any, number>();      // PSD のレイヤー → layers の番号
  for (let item of flat) {
    let cut = cutOut(item.layer, scale);
    if (!cut) continue;
    let { canvas, x, y } = cut;
    images.push(await toImage(canvas));
    pictures.push(canvas);
    let blend = blendOf(item.layer.blendMode);
    let { role, side } = roleOf(item.name);
    let override = overrideFor(manifest, item.name);
    let layer: PuppetLayer = {
      name: item.name, role: override?.role ?? role, side: override?.side ?? side, blend: blend, opacity: item.opacity,
      x: x, y: y, w: canvas.width, h: canvas.height, offset: 0, length: 0, mime: '',
    };
    if (item.hidden || override?.hidden) layer.hidden = true;
    let group = override?.group ?? defaultGroup(layer.role);
    if (group !== defaultGroup(layer.role)) layer.group = group;
    let variant = variantOf(item.name);
    if (variant || override?.variantOf) {
      layer.variantOf = override?.variantOf ?? variant?.family;
      layer.variant = override?.variant ?? variant?.variant;
    }
    if (override?.depth) layer.depth = override.depth;
    if (override?.root) layer.root = { x: override.root.x * scale, y: override.root.y * scale };
    if (override?.mouth) {
      let resize = (value: any) => Array.isArray(value) ? value.map((point: number[]) => [point[0] * scale, point[1] * scale]) : value;
      layer.mouth = Object.fromEntries(Object.entries(override.mouth).map(([key, value]) => [key, resize(value)]));
    }
    if (override?.follow !== undefined) layer.follow = override.follow;
    let sway = override?.sway ?? (isHairBase(item.name) ? 'common' : undefined);
    if (sway) layer.sway = sway;
    if (item.masked) warnings.push(`${item.name}: フォルダのマスクには対応していません(マスクなしで読みました)`);
    let mask = readMask(item.layer, scale);
    if (mask) {
      let known = maskKeys.get(mask.key);
      if (known === undefined) {
        maskKeys.set(mask.key, known = masks.length);
        masks.push({ ...mask.place, offset: 0, length: 0, mime: '' });
        maskPictures.push(mask.canvas);
      }
      layer.mask = known;
    }
    places.set(item.layer, layers.length);
    layers.push(layer);
  }

  // クリッピング先。PSD と同じく、同じフォルダの中で、すぐ奥にある「クリッピングでないレイヤー」
  for (let item of flat) {
    let index = places.get(item.layer);
    if (index === undefined || !item.layer.clipping) continue;
    let base = places.get(item.base);
    if (base === undefined) warnings.push(`${item.name}: クリッピング先のレイヤーが見つからないので、そのまま描きます`);
    else layers[index].clip = base;
  }
  let masked = layers.filter(layer => layer.mask !== undefined);
  if (masked.length) warnings.push(`レイヤーマスクを ${masked.length} 枚のレイヤーから読みました(絵には焼き込まず、描くときに掛けます)`);
  let clipped = layers.filter(layer => layer.clip !== undefined);
  if (clipped.length) warnings.push(`クリッピングを ${clipped.length} 枚読みました(${clipped.map(layer => `${layer.name} → ${layers[layer.clip].name}`).join('、')})`);

  // 口の差分が置き換えるレイヤー。replace_ids があればそれに従い、無ければ唇・歯・舌・口内の全部
  let names = layers.map(layer => layer.name);
  for (let layer of layers) {
    if (layer.role !== 'mouthShape' && layer.role !== 'eyeShape') continue;
    let ids = overrideFor(manifest, layer.name)?.replaces;
    if (ids) {
      let resolved = resolveNames(ids, names);
      layer.replaces = resolved.names;
      if (resolved.missing.length) warnings.push(`${layer.name} の replace_ids に、見つからないレイヤーがあります: ${resolved.missing.join('、')}`);
    } else {
      let parts = layer.role === 'eyeShape' ? EYE_PARTS : MOUTH_PARTS;
      layer.replaces = layers.filter(other => !other.hidden && parts.has(other.role)
        && (layer.role === 'mouthShape' || other.side === layer.side)).map(other => other.name);
    }
  }
  // 体を回した絵(〜__turn_R / 〜__turn_L)が置き換える、正面のレイヤー(E30)。replace_ids の名前を、実際のレイヤー名にする
  // 名前が 〜__turn_R / 〜__turn_R24 のものは、回した絵。向き・角度・入れ替え方・描く順(E31)も、ここで決める(manifest の turn などが優先)
  for (let layer of layers) {
    let found = /__turn_([LR])(\d*)$/.exec(layer.name);
    if (!found) continue;
    let override = overrideFor(manifest, layer.name);
    let direction = override?.turn?.direction ?? found[1] as 'R' | 'L';
    let degrees = override?.turn?.degrees ?? (found[2] ? Number(found[2]) : undefined);
    layer.turn = { direction: direction, ...(degrees ? { degrees: degrees } : {}), ...(override?.fullReplace !== undefined ? { full: override.fullReplace } : {}), ...(override?.drawAbove ? { above: override.drawAbove } : {}), ...(override?.drawBelow ? { below: override.drawBelow } : {}) };
    let ids = override?.replaces;
    if (!ids) continue;
    let resolved = resolveNames(ids, names);
    layer.replaces = resolved.names;
    if (resolved.missing.length) warnings.push(`${layer.name} の replace_ids に、見つからないレイヤーがあります: ${resolved.missing.join('、')}`);
  }
  let eyes = layers.filter(layer => layer.role === 'eyeShape');
  if (eyes.length) warnings.push(`目の差分を ${eyes.length} 枚読みました(${eyes.map(layer => layer.name.split('/').pop()).join('、')})。閉じ目・半目・笑い目で切り替えます`);
  let shapes = layers.filter(layer => layer.role === 'mouthShape');
  if (shapes.length) {
    let found = shapes.map(layer => layer.variant).join('、');
    warnings.push(`口の差分を ${shapes.length} 枚読みました(${found})。口の開きに応じて、間をつなぎながら動かします`);
    if (!shapes.some(layer => layer.variant === 'closed')) warnings.push('口の差分に closed(閉口)がありません。口を閉じたときは曲線の口を使います');
  }

  let bases = layers.filter(layer => layer.sway === 'common' && !layer.hidden);
  if (bases.length) {
    warnings.push(`前髪の下地として読みました: ${bases.map(layer => layer.name.split('/').pop()).join('、')}(毛束ごとには揺らしません)`);
    let strands = layers.filter(layer => layer.role === 'hairFront' && layer.sway !== 'common' && !layer.hidden);
    for (let base of bases) {
      let covered = strands.filter(strand => layers.indexOf(strand) < layers.indexOf(base));
      if (covered.length) warnings.push(`${base.name}: 下地が、毛束 ${covered[0].name}${1 < covered.length ? ` など ${covered.length} 枚` : ''}より手前にあります。PSD で、前髪の毛束の奥へ移してください`);
    }
  }

  let has = (role: string) => layers.some(layer => layer.role === role);
  if (!has('face')) warnings.push('顔のレイヤー(名前に「顔」)が見つかりません。顔の動きが小さくなります');
  if (!has('eyeWhite')) warnings.push('白目のレイヤーがないので、まばたきは上まつ毛を下ろすだけになります');
  if (!has('lipUpper') && !has('lipLower')) warnings.push('唇のレイヤーがないので、口は動きません');

  // 視点別の素材。PSD の中では非表示の、ふつうのレイヤー。表示・役割の判定には混ぜない
  let views: PuppetViewMaterial[] = [], viewImages: Blob[] = [];
  let toPuppet = manifest?.views?.canvas ? width / manifest.views.canvas[0] : scale;
  for (let form of manifest?.views?.forms || []) {
    for (let item of form.replace) {
      let found = findLayer(psd.children, item.layer), cut = found && cutOut(found, scale);
      let target = names.find(candidate => candidate === item.target || candidate.split('/').pop() === item.target);
      if (!cut || !target) { warnings.push(`視点別素材「${item.layer}」は、${cut ? `置き換え先 ${item.target} が` : 'PSD に'}見つからないので使いません`); continue; }
      let at = (point: [number, number]): [number, number] => [point[0] * toPuppet, point[1] * toPuppet];
      views.push({
        yaw: form.yaw, target: target, x: cut.x, y: cut.y, w: cut.canvas.width, h: cut.canvas.height, offset: 0, length: 0, mime: '',
        ...(item.match.length ? { match: item.match.map(pair => ({ from: at(pair.from), to: at(pair.to) })) } : {}),
      });
      viewImages.push(await toImage(cut.canvas));
    }
  }
  if (views.length) warnings.push(`視点別素材を ${views.length} 枚読みました(${views.map(view => `左右 ${view.yaw}: ${view.target}`).join('、')})。研究用です`);

  let header = {
    ...(views.length ? { views: views } : {}),
    name: name, width: width, height: height, layers: layers, masks: masks,
    ...(manifest?.config ? { config: manifest.config } : {}), ...(manifest?.keyforms ? { keyforms: manifest.keyforms } : {}), ...(manifest?.bodyTurn ? { bodyTurn: manifest.bodyTurn } : {}),
  };
  // マスクは、WebP の圧縮で縁がにじまないよう PNG にする
  let maskImages = await Promise.all(maskPictures.map(canvas => new Promise<Blob>(resolve => canvas.toBlob(resolve, 'image/png'))));
  let blob = await encodePuppet(header, images, maskImages, viewImages);
  let preview = drawPreview(width, height, { layers: layers, images: pictures, masks: masks, maskImages: maskPictures });
  return {
    blob: blob, name: name, width: width, height: height, warnings: warnings, preview: await toImage(preview),
    layers: layers.map(layer => ({ name: layer.name, role: layer.role, side: layer.side })),
  };
}

// レイヤーの絵の、不透明な範囲だけを切り出す。大きい PSD は縮める。x, y は置く位置
function cutOut(layer: any, scale: number): { canvas: HTMLCanvasElement, x: number, y: number } {
  let source = layer.imageData as ImageData;
  let trimmed = source && trim(source);
  if (!trimmed) return null;
  let left = (layer.left || 0) + trimmed.x, top = (layer.top || 0) + trimmed.y;
  let x = Math.floor(left * scale), y = Math.floor(top * scale);
  let canvas = document.createElement('canvas');
  canvas.width = trimmed.w;
  canvas.height = trimmed.h;
  canvas.getContext('2d').putImageData(source, -trimmed.x, -trimmed.y);
  if (scale < 1) {
    let small = document.createElement('canvas');
    small.width = Math.max(1, Math.ceil((left + trimmed.w) * scale) - x);
    small.height = Math.max(1, Math.ceil((top + trimmed.h) * scale) - y);
    let context = small.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(canvas, 0, 0, small.width, small.height);
    canvas = small;
  }
  return { canvas: canvas, x: x, y: y };
}

function findLayer(children: any[], name: string): any {
  for (let layer of children || []) {
    let found = layer.children ? findLayer(layer.children, name) : layer.name === name ? layer : null;
    if (found) return found;
  }
  return null;
}

// 重ねた見た目
function drawPreview(width: number, height: number, source: PuppetPictures): HTMLCanvasElement {
  let scale = Math.min(1, 480 / Math.max(width, height));
  let canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  let context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  source.layers.forEach((layer, index) => {
    if (layer.hidden) return;
    context.globalAlpha = layer.opacity;
    context.globalCompositeOperation = layer.blend === 'multiply' ? 'multiply' : layer.blend === 'add' ? 'lighter' : layer.blend === 'screen' ? 'screen' : 'source-over';
    context.drawImage(visiblePicture(source, index), layer.x * scale, layer.y * scale, layer.w * scale, layer.h * scale);
  });
  return canvas;
}

// レイヤーマスクを、透明度がマスクの濃さの絵にする。ag-psd が返すレイヤーの絵には、マスクは掛かっていない
function readMask(layer: any, scale: number): { key: string, canvas: HTMLCanvasElement, place: { x: number, y: number, w: number, h: number, outside: number } } {
  let mask = layer.mask;
  if (!mask || mask.disabled) return null;
  let image = mask.imageData as ImageData, outside = mask.defaultColor ? 1 : 0;
  let left = (mask.left || 0) + (mask.positionRelativeToLayer ? layer.left || 0 : 0);
  let top = (mask.top || 0) + (mask.positionRelativeToLayer ? layer.top || 0 : 0);
  if (!image?.width || !image.height) return null;
  let full = document.createElement('canvas');
  full.width = image.width;
  full.height = image.height;
  let context = full.getContext('2d');
  let shape = context.createImageData(image.width, image.height);
  let hash = 2166136261;
  for (let i = 0; i < shape.data.length; i += 4) {
    shape.data[i] = shape.data[i + 1] = shape.data[i + 2] = 255;
    shape.data[i + 3] = image.data[i]; // マスクは白黒の絵として入っている
    hash = Math.imul(hash ^ image.data[i], 16777619);
  }
  context.putImageData(shape, 0, 0);
  let x = Math.floor(left * scale), y = Math.floor(top * scale);
  let w = Math.max(1, Math.ceil((left + image.width) * scale) - x), h = Math.max(1, Math.ceil((top + image.height) * scale) - y);
  let canvas = full;
  if (scale < 1) {
    canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    let small = canvas.getContext('2d');
    small.imageSmoothingQuality = 'high';
    small.drawImage(full, 0, 0, w, h);
  }
  return { key: [x, y, w, h, outside, hash].join(), canvas: canvas, place: { x: x, y: y, w: w, h: h, outside: outside } };
}

export interface FlatLayer {
  layer: any; name: string; opacity: number; hidden: boolean;
  base?: any;       // クリッピング先の PSD のレイヤー
  masked?: boolean; // マスクのついたフォルダの中にある
}

// フォルダの中も階層ごとに平らにする。reverse なら、各階層の並びを反転して奥から手前の順にする。非表示のレイヤーは使わない(表情差分を除く)
export function flattenPsdLayers(children: any[], reverse: boolean): FlatLayer[] {
  let flat: FlatLayer[] = [];
  let walk = (items: any[], prefix: string, opacity: number, masked: boolean) => {
    let list = [...(items || [])];
    if (reverse) list.reverse();
    let base: any = null;
    for (let layer of list) {
      if (!layer.clipping) base = layer;
      let label = prefix ? `${prefix}/${layer.name || ''}` : layer.name || '';
      // 非表示のレイヤーは使わない。ただし mouth__a のような表情差分と、wave_sleeve_L のような手のポーズの部品は、非表示のまま読む
      if (layer.hidden && (layer.children || !variantOf(label) && !isHandPiece(label))) continue;
      let alpha = opacity * (layer.opacity ?? 1);
      if (layer.children) walk(layer.children, label, alpha, masked || !!(layer.mask && !layer.mask.disabled));
      else if (layer.imageData && layer.imageData.width && layer.imageData.height) {
        flat.push({
          layer: layer, name: label, opacity: layer.hidden ? 1 : alpha, hidden: !!layer.hidden,
          ...(layer.clipping && base ? { base: base } : {}), ...(masked ? { masked: true } : {}),
        });
      }
    }
  };
  walk(children, '', 1, false);
  return flat;
}

// 手前にあるはずのもの(前髪・目・眉・唇など)が、奥にあるはずのもの(後ろ髪・首・体など)より先に並んでいれば、手前から奥の順
const BACK_ROLES = new Set(['hairBack', 'neck', 'body']);
const FRONT_ROLES = new Set(['hairFront', 'hairHighlight', 'brow', 'lashUpper', 'iris', 'eyeHighlight', 'lipUpper', 'hat']);

export function isFrontFirst(flat: { name: string }[]): boolean {
  let back: number[] = [], front: number[] = [];
  flat.forEach((item, index) => {
    // 体を回した絵(〜__turn_R24)と補完(〜__cover)は、まとめて上に足されるので、順の判定に使わない(数が多いと、判定が逆になる)
    if (/__(turn_[LR]\d*|cover)$/.test(item.name)) return;
    let role = roleOf(item.name).role;
    if (BACK_ROLES.has(role)) back.push(index);
    else if (FRONT_ROLES.has(role)) front.push(index);
  });
  if (!back.length || !front.length) return false;
  let middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  return middle(front) < middle(back); // 手前のものが先 = 手前から奥
}

// 不透明な範囲(少しでも色のある範囲)
function trim(image: ImageData): { x: number, y: number, w: number, h: number } {
  let { width, height, data } = image;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    let row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (maxX < x) maxX = x;
        if (y < minY) minY = y;
        maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

// WebP にできるブラウザでは WebP(小さい)、できなければ PNG
function toImage(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(webp => {
      if (webp && webp.type === 'image/webp') return resolve(webp);
      canvas.toBlob(png => png ? resolve(png) : reject(new Error('画像にできません')), 'image/png');
    }, 'image/webp', 0.92);
  });
}
