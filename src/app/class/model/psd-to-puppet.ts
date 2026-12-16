// PSD(パーツ分けした立ち絵)を .p2d にする。ブラウザの中だけで行い、PSD そのものは送らない。
// ag-psd は大きいので、使うときだけ読み込む。
import { blendOf, encodePuppet, PuppetLayer, roleOf } from './puppet-format';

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

export async function convertPsd(file: File, name: string): Promise<PuppetConversion> {
  let { readPsd } = await import('ag-psd');
  let psd = readPsd(await file.arrayBuffer(), { useImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  let scale = Math.min(1, MAX_SIDE / Math.max(psd.width, psd.height));
  let width = Math.round(psd.width * scale);
  let height = Math.round(psd.height * scale);

  // フォルダの中も平らにする。非表示のレイヤーは使わない。
  // PSD の規格では、ag-psd の children は先頭が最背面(奥から手前)。ところが、ツールで書き出した PSD には
  // 手前から奥の順に書いたものがあるので、顔と髪・体などの前後関係から、どちらの並びかを判定して合わせる
  let reversed = isFrontFirst(flattenPsdLayers(psd.children, false));
  let flat = flattenPsdLayers(psd.children, reversed);
  if (!flat.length) throw new Error('絵の入ったレイヤーがありません');

  let layers: PuppetLayer[] = [];
  let images: Blob[] = [];
  let warnings: string[] = [];
  if (reversed) warnings.push('レイヤーが手前から奥の順に並んでいたので、奥から手前の順に直して読みました');
  let previewScale = Math.min(1, 480 / Math.max(width, height));
  let preview = document.createElement('canvas');
  preview.width = Math.round(width * previewScale);
  preview.height = Math.round(height * previewScale);
  let previewContext = preview.getContext('2d');
  previewContext.imageSmoothingQuality = 'high';
  for (let item of flat) {
    let source = item.layer.imageData as ImageData;
    let trimmed = trim(source);
    if (!trimmed) continue;
    let left = (item.layer.left || 0) + trimmed.x;
    let top = (item.layer.top || 0) + trimmed.y;
    let x = Math.floor(left * scale);
    let y = Math.floor(top * scale);
    let w = Math.max(1, Math.ceil((left + trimmed.w) * scale) - x);
    let h = Math.max(1, Math.ceil((top + trimmed.h) * scale) - y);

    let canvas = document.createElement('canvas');
    canvas.width = trimmed.w;
    canvas.height = trimmed.h;
    canvas.getContext('2d').putImageData(source, -trimmed.x, -trimmed.y);
    if (scale < 1) {
      let small = document.createElement('canvas');
      small.width = w;
      small.height = h;
      let context = small.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(canvas, 0, 0, w, h);
      canvas = small;
    }
    images.push(await toImage(canvas));
    let blend = blendOf(item.layer.blendMode);
    previewContext.globalAlpha = item.opacity;
    previewContext.globalCompositeOperation = blend === 'multiply' ? 'multiply' : blend === 'add' ? 'lighter' : blend === 'screen' ? 'screen' : 'source-over';
    previewContext.drawImage(canvas, x * previewScale, y * previewScale, canvas.width * previewScale, canvas.height * previewScale);
    let { role, side } = roleOf(item.name);
    layers.push({
      name: item.name, role: role, side: side, blend: blend, opacity: item.opacity,
      x: x, y: y, w: canvas.width, h: canvas.height, offset: 0, length: 0, mime: '',
    });
  }

  let has = (role: string) => layers.some(layer => layer.role === role);
  if (!has('face')) warnings.push('顔のレイヤー(名前に「顔」)が見つかりません。顔の動きが小さくなります');
  if (!has('eyeWhite')) warnings.push('白目のレイヤーがないので、まばたきは上まつ毛を下ろすだけになります');
  if (!has('lipUpper') && !has('lipLower')) warnings.push('唇のレイヤーがないので、口は動きません');

  let blob = await encodePuppet({ name: name, width: width, height: height, layers: layers }, images);
  return {
    blob: blob, name: name, width: width, height: height, warnings: warnings, preview: await toImage(preview),
    layers: layers.map(layer => ({ name: layer.name, role: layer.role, side: layer.side })),
  };
}

// フォルダの中も階層ごとに平らにする。reverse なら、各階層の並びを反転して奥から手前の順にする。非表示のレイヤーは使わない
export function flattenPsdLayers(children: any[], reverse: boolean): { layer: any, name: string, opacity: number }[] {
  let flat: { layer: any, name: string, opacity: number }[] = [];
  let walk = (items: any[], prefix: string, opacity: number) => {
    let list = [...(items || [])];
    if (reverse) list.reverse();
    for (let layer of list) {
      if (layer.hidden) continue;
      let label = prefix ? `${prefix}/${layer.name || ''}` : layer.name || '';
      let alpha = opacity * (layer.opacity ?? 1);
      if (layer.children) walk(layer.children, label, alpha);
      else if (layer.imageData && layer.imageData.width && layer.imageData.height) flat.push({ layer: layer, name: label, opacity: alpha });
    }
  };
  walk(children, '', 1);
  return flat;
}

// 手前にあるはずのもの(前髪・目・眉・唇など)が、奥にあるはずのもの(後ろ髪・首・体など)より先に並んでいれば、手前から奥の順
const BACK_ROLES = new Set(['hairBack', 'neck', 'body']);
const FRONT_ROLES = new Set(['hairFront', 'hairHighlight', 'brow', 'lashUpper', 'iris', 'eyeHighlight', 'lipUpper', 'hat']);

export function isFrontFirst(flat: { name: string }[]): boolean {
  let back: number[] = [], front: number[] = [];
  flat.forEach((item, index) => {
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
