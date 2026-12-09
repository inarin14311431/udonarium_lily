// エフェクト(炎・爆発・魔法陣など)の一覧と、絵の読み込み・再生の計算。
// 一覧は配信用 Worker の effects.json。1件足すだけでエフェクトが増える。
import { EventSystem } from '../core/system';
import { ModelCatalog } from './model-catalog';

export interface EffectEntry {
  id: string;
  label: string;
  file: string;               // 'effects/〜.webp' など
  mode: 'floor' | 'stand' | 'attach';  // 床に貼る / 立てる(視点のほうを向く) / コマに付いて動く
  life: 'stay' | 'once';      // 残る / 1回再生して消える
  seconds: number;            // 1回の長さ(秒)。0 なら絵の長さに従う
  size: number;               // 置いたときの大きさ(マス)
  loop: boolean;
  blend: 'normal' | 'add';
  frames: number;             // スプライトシートのとき: コマ数・列数・毎秒のコマ数
  columns: number;
  fps: number;
  pixel: boolean;             // ドット絵: 拡大してもぼかさない
  lift: number;               // 出したときの地面からの高さ(マス)。頭の上に出す絵なら 1 など
  footY: number;              // 足元の高さ(コマの上端0・下端1)。0 なら絵から自動で求める
  floorAspect: number;        // 床に貼るとき縦をこの倍率で伸ばす(斜めから描かれた輪を円に戻す)。0 なら自動
  uploaded: boolean;          // 利用者が投稿したもの
  mine: boolean;              // このブラウザから投稿したもの(削除できる)
}

// 読み込んで小さくした絵。動く画像は1コマずつ取り出してある
export interface EffectFrames {
  bitmaps: ImageBitmap[];
  ends: number[];             // 各コマの終わりの時刻(秒、絵の本来の長さで数える)
  total: number;              // 絵の本来の長さ(秒)
  duration: number;           // 1回の長さ(秒)。entry.seconds があればそれ
  size: number;               // 描く正方形の一辺(px)
  url: string;                // コマに分けられないとき(ImageDecoder がない環境)の画像
  box: { x0: number, y0: number, x1: number, y1: number }; // 全コマで絵がある範囲(コマの幅・高さを1とする)
}

const FILE = /^effects\/[A-Za-z0-9][A-Za-z0-9_.-]*\.(webp|png|gif|apng)$/i;
const CACHE_NAME = 'udonarium-models';
const MAX_SIDE = 512;
const MAX_BYTES = 48 * 1000 * 1000; // 1つの絵を展開したときの上限
const MAX_FRAMES = 240;

export class EffectCatalog {
  private static _instance: EffectCatalog;
  static get instance(): EffectCatalog {
    if (!EffectCatalog._instance) EffectCatalog._instance = new EffectCatalog();
    return EffectCatalog._instance;
  }

  entries: EffectEntry[] = [];
  private loading: Map<string, Promise<EffectFrames>> = new Map();

  // モデル一覧が取れたら(合言葉が合ったら)、エフェクトの一覧も取る
  listen() {
    EventSystem.register(this).on('MODEL_CATALOG_UPDATED', () => {
      if (ModelCatalog.instance.state === 'ready') this.load();
    });
    if (ModelCatalog.instance.state === 'ready') this.load();
  }

  find(id: string): EffectEntry {
    return this.entries.find(entry => entry.id === id) || null;
  }

  // 発言の「@名前」で呼ぶときの名前(表示名か id)
  findByName(name: string): EffectEntry {
    let word = name.toLowerCase();
    return this.entries.find(entry => entry.label.toLowerCase() === word)
      || this.entries.find(entry => entry.id.toLowerCase() === word) || null;
  }

  private async load() {
    let catalog = ModelCatalog.instance;
    try {
      let response = await fetch(catalog.assetUrl('effects.json'), { headers: catalog.requestHeaders, cache: 'no-store' });
      // effects.json を置いていなければ、エフェクトなし
      let list = response.ok ? await response.json() : [];
      this.entries = (Array.isArray(list) ? list : [])
        .filter(entry => entry && typeof entry.id === 'string' && typeof entry.file === 'string' && FILE.test(entry.file))
        .map(entry => ({
          id: entry.id,
          label: String(entry.label || entry.id),
          file: entry.file,
          mode: entry.mode === 'floor' || entry.mode === 'attach' ? entry.mode : 'stand',
          life: entry.life === 'once' ? 'once' : 'stay',
          seconds: positive(entry.seconds, 0),
          size: positive(entry.size, 1),
          loop: entry.loop !== false && entry.life !== 'once',
          blend: entry.blend === 'add' ? 'add' : 'normal',
          frames: Math.floor(positive(entry.frames, 0)),
          columns: Math.floor(positive(entry.columns, 0)),
          fps: positive(entry.fps, 12),
          pixel: entry.pixel === true,
          lift: Math.min(10, positive(entry.lift, 0)),
          footY: Math.min(1, positive(entry.footY, 0)),
          floorAspect: Math.min(4, positive(entry.floorAspect, 0)),
          uploaded: entry.uploaded === true,
          mine: entry.mine === true,
        }));
      this.loading.clear();
    } catch (reason) {
      console.warn(reason);
      this.entries = [];
    }
    EventSystem.trigger('EFFECT_CATALOG_UPDATED', {});
  }

  // 絵を取得してコマに分ける(同じ絵は1回だけ)
  frames(entry: EffectEntry): Promise<EffectFrames> {
    let promise = this.loading.get(entry.file);
    if (!promise) {
      promise = this.read(entry);
      this.loading.set(entry.file, promise);
      promise.catch(() => this.loading.delete(entry.file));
    }
    return promise;
  }

  private async read(entry: EffectEntry): Promise<EffectFrames> {
    let catalog = ModelCatalog.instance;
    let url = catalog.assetUrl(entry.file);
    let cache: Cache = null;
    let response: Response = null;
    try {
      cache = await window.caches.open(CACHE_NAME);
      response = await cache.match(url);
    } catch (reason) {
      console.warn(reason);
    }
    if (!response) {
      response = await fetch(url, { headers: catalog.requestHeaders });
      if (!response.ok) throw new Error(`download failed ${response.status}`);
      if (cache) cache.put(url, response.clone()).catch(reason => console.warn(reason));
    }
    let type = mimeType(entry.file);
    let blob = new Blob([await response.arrayBuffer()], { type: type });
    return entry.frames > 1 && entry.columns > 0 ? await readSheet(entry, blob) : await readAnimation(entry, blob, type);
  }
}

function positive(value: any, fallback: number): number {
  return typeof value === 'number' && isFinite(value) && 0 < value ? value : fallback;
}

function mimeType(file: string): string {
  let extension = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
  return extension === 'gif' ? 'image/gif' : extension === 'webp' ? 'image/webp' : 'image/png';
}

// コマ数が多いときは小さくして、展開したときの大きさに上限を設ける
function scaleFor(width: number, height: number, count: number): number {
  return Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_BYTES / (4 * count * width * height)));
}

function build(entry: EffectEntry, bitmaps: ImageBitmap[], delays: number[]): EffectFrames {
  let ends: number[] = [];
  let total = 0;
  for (let delay of delays) ends.push(total += delay);
  let size = bitmaps.reduce((max, bitmap) => Math.max(max, bitmap.width, bitmap.height), 1);
  return { bitmaps: bitmaps, ends: ends, total: total, duration: entry.seconds > 0 ? entry.seconds : total, size: size, url: '', box: paintedBox(bitmaps) };
}

// 全コマを通して、絵が描かれている範囲を調べる(足元や輪の大きさを合わせるため。読み込みのとき1回だけ)
function paintedBox(bitmaps: ImageBitmap[]): { x0: number, y0: number, x1: number, y1: number } {
  let whole = { x0: 0, y0: 0, x1: 1, y1: 1 };
  if (!bitmaps.length || typeof document === 'undefined') return whole;
  try {
    let width = bitmaps[0].width;
    let height = bitmaps[0].height;
    let k = Math.min(1, 128 / Math.max(width, height));
    let w = Math.max(1, Math.round(width * k));
    let h = Math.max(1, Math.round(height * k));
    let canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    let context = canvas.getContext('2d', { willReadFrequently: true });
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let bitmap of bitmaps) {
      context.clearRect(0, 0, w, h);
      context.drawImage(bitmap, 0, 0, w, h);
      let data = context.getImageData(0, 0, w, h).data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (data[(y * w + x) * 4 + 3] < 24) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return x1 < 0 ? whole : { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h };
  } catch (reason) {
    return whole;
  }
}

async function readSheet(entry: EffectEntry, blob: Blob): Promise<EffectFrames> {
  let sheet = await createImageBitmap(blob);
  let rows = Math.ceil(entry.frames / entry.columns);
  let width = Math.floor(sheet.width / entry.columns);
  let height = Math.floor(sheet.height / rows);
  let scale = scaleFor(width, height, entry.frames);
  let bitmaps: ImageBitmap[] = [];
  for (let i = 0; i < Math.min(entry.frames, MAX_FRAMES); i++) {
    bitmaps.push(await createImageBitmap(sheet, (i % entry.columns) * width, Math.floor(i / entry.columns) * height, width, height, {
      resizeWidth: Math.max(1, Math.round(width * scale)), resizeHeight: Math.max(1, Math.round(height * scale)), resizeQuality: 'medium'
    }));
  }
  sheet.close();
  return build(entry, bitmaps, bitmaps.map(() => 1 / entry.fps));
}

async function readAnimation(entry: EffectEntry, blob: Blob, type: string): Promise<EffectFrames> {
  let Decoder = (window as any).ImageDecoder;
  if (!Decoder) {
    // コマに分けられない環境では、ブラウザに動かしてもらう(再生の時刻は合わない)
    return { bitmaps: [], ends: [], total: 0, duration: entry.seconds > 0 ? entry.seconds : 1, size: 0, url: URL.createObjectURL(blob), box: { x0: 0, y0: 0, x1: 1, y1: 1 } };
  }
  let decoder = new Decoder({ data: await blob.arrayBuffer(), type: type });
  await decoder.tracks.ready;
  let count = Math.min(decoder.tracks.selectedTrack.frameCount, MAX_FRAMES);
  let bitmaps: ImageBitmap[] = [];
  let delays: number[] = [];
  let scale = 1;
  for (let i = 0; i < count; i++) {
    let { image } = await decoder.decode({ frameIndex: i, completeFramesOnly: true });
    if (i === 0) scale = scaleFor(image.displayWidth, image.displayHeight, count);
    bitmaps.push(await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.displayWidth * scale)), resizeHeight: Math.max(1, Math.round(image.displayHeight * scale)), resizeQuality: 'medium'
    }));
    delays.push(image.duration > 0 ? image.duration / 1e6 : 0.1);
    image.close();
  }
  decoder.close();
  return build(entry, bitmaps, delays);
}

// 時刻(秒)から、描くコマの番号を求める
export function frameAt(frames: EffectFrames, entry: EffectEntry, elapsed: number, persistent = false): number {
  if (!frames.bitmaps.length) return 0;
  let duration = Math.max(0.05, frames.duration);
  let time = entry.loop || persistent ? elapsed % duration : Math.min(elapsed, duration - 0.001);
  let target = time / duration * frames.total;
  let index = frames.ends.findIndex(end => target < end);
  return index < 0 ? frames.bitmaps.length - 1 : index;
}

// 表示中のエフェクトを1つの requestAnimationFrame でまとめて描く
export interface EffectPlayer {
  draw(): void;
}

export class EffectTicker {
  private static players: Set<EffectPlayer> = new Set();
  private static handle = 0;

  static add(player: EffectPlayer) {
    EffectTicker.players.add(player);
    if (!EffectTicker.handle) EffectTicker.handle = requestAnimationFrame(EffectTicker.tick);
  }

  static remove(player: EffectPlayer) {
    EffectTicker.players.delete(player);
  }

  private static tick = () => {
    EffectTicker.handle = 0;
    EffectTicker.players.forEach(player => player.draw());
    if (EffectTicker.players.size) EffectTicker.handle = requestAnimationFrame(EffectTicker.tick);
  };
}
