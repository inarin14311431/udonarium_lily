// レイヤーを「どこだけ見せるか」(PSD のレイヤーマスクとクリッピング)を、1枚の絵にまとめる。
// 絵そのものには焼き込まない。瞳を動かしたときに、マスクの外に描き足してある所が見えるようにするため。
import { PuppetLayer, PuppetMask } from './puppet-format';

type Picture = ImageBitmap | HTMLCanvasElement;
export interface PuppetPictures { layers: PuppetLayer[]; images: Picture[]; masks: PuppetMask[]; maskImages: Picture[]; }
export interface LayerWindow { canvas: HTMLCanvasElement; x: number; y: number; }

// 見せる範囲(透明度が見せる濃さ)。マスクもクリッピングも無ければ null。margin: レイヤーの外側に余分に取る幅(瞳が動く分)
export function layerWindow(source: PuppetPictures, index: number, margin = 0): LayerWindow {
  let layer = source.layers[index];
  let base = source.layers[layer.clip] && layer.clip !== index ? layer.clip : -1;
  if (!source.masks?.[layer.mask] && base < 0) return null;
  margin = Math.ceil(margin);
  let window = { canvas: blank(layer.w + margin * 2, layer.h + margin * 2), x: layer.x - margin, y: layer.y - margin };
  let context = window.canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, window.canvas.width, window.canvas.height);
  context.globalCompositeOperation = 'destination-in';
  applyMask(context, source, layer.mask, window);
  if (0 <= base) {
    // クリッピング先の絵の内側だけ。先の絵にマスクがあれば、それも掛ける
    let shape = blank(window.canvas.width, window.canvas.height), shapeContext = shape.getContext('2d');
    shapeContext.drawImage(source.images[base], source.layers[base].x - window.x, source.layers[base].y - window.y);
    shapeContext.globalCompositeOperation = 'destination-in';
    applyMask(shapeContext, source, source.layers[base].mask, window);
    context.drawImage(shape, 0, 0);
  }
  return window;
}

// マスクとクリッピングを掛けた、見えるとおりの絵(確認用の合成や、輪郭を測るのに使う)
export function visiblePicture(source: PuppetPictures, index: number): Picture {
  let window = layerWindow(source, index);
  if (!window) return source.images[index];
  let layer = source.layers[index], canvas = blank(layer.w, layer.h), context = canvas.getContext('2d');
  context.drawImage(source.images[index], 0, 0);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(window.canvas, window.x - layer.x, window.y - layer.y);
  return canvas;
}

function applyMask(context: CanvasRenderingContext2D, source: PuppetPictures, index: number, window: LayerWindow) {
  let mask = source.masks?.[index];
  if (!mask) return;
  let shape = blank(window.canvas.width, window.canvas.height), shapeContext = shape.getContext('2d');
  if (mask.outside) {
    shapeContext.fillStyle = '#fff';
    shapeContext.fillRect(0, 0, shape.width, shape.height);
    shapeContext.clearRect(mask.x - window.x, mask.y - window.y, mask.w, mask.h);
  }
  shapeContext.drawImage(source.maskImages[index], mask.x - window.x, mask.y - window.y);
  context.drawImage(shape, 0, 0);
}

function blank(width: number, height: number): HTMLCanvasElement {
  let canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  return canvas;
}
