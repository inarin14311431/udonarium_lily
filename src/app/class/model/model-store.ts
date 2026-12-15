import { EventSystem } from '../core/system';
import { ModelCatalog } from './model-catalog';
import type { LoadedModel } from './model-engine';

// figure: 盤面のコマ用(テクスチャを縮小) / full: 元の解像度(顔のアップ用。段階2で使う)
export type ModelQuality = 'figure' | 'full';

export interface ModelRecord {
  state: 'waiting' | 'loading' | 'ready' | 'error';
  progress: number; // 0〜100
  message: string;
  model: LoadedModel;
}

const CACHE_NAME = 'udonarium-models';
const MAX_TEXTURE_SIZE: { [quality in ModelQuality]: number } = { figure: 1024, full: 0 };

// VRM と置物(GLB)の取得・保存・読み込み。描画は model-engine が行う。
// 同じモデルを何体置いても、取得と読み込みは1回にまとめる。
export class ModelStore {
  private static _instance: ModelStore;
  static get instance(): ModelStore {
    if (!ModelStore._instance) ModelStore._instance = new ModelStore();
    return ModelStore._instance;
  }

  private records: Map<string, ModelRecord> = new Map();

  private constructor() {
    // 一覧が取れ直したら、失敗していた分をもう一度試せるようにする
    EventSystem.register(this).on('MODEL_CATALOG_UPDATED', () => {
      if (ModelCatalog.instance.state !== 'ready') return;
      for (let [key, record] of Array.from(this.records)) {
        if (record.state === 'waiting' || record.state === 'error') this.records.delete(key);
      }
      this.notify('');
    });
  }

  // 元の解像度(full)はメモリを多く使うので、使う窓の数を数えて、なくなったら解放する
  private users: Map<string, number> = new Map();

  retain(id: string) {
    this.users.set(id, this.userCount(id) + 1);
  }

  release(id: string) {
    let count = this.userCount(id) - 1;
    if (0 < count) {
      this.users.set(id, count);
      return;
    }
    this.users.delete(id);
    let key = `full:${id}`;
    let record = this.records.get(key);
    if (!record) return;
    this.records.delete(key);
    if (record.model) {
      let model = record.model;
      record.model = null;
      record.state = 'waiting';
      import('./model-engine').then(engine => engine.disposeModel(model));
    }
  }

  private userCount(id: string): number {
    return this.users.get(id) || 0;
  }

  // 読み込み済みのものがあれば返す(読み込みは始めない)
  peek(id: string): ModelRecord {
    return [this.records.get(`figure:${id}`), this.records.get(`full:${id}`)].find(record => record?.state === 'ready') || null;
  }

  // 現在の状態を返し、まだなら読み込みを始める
  request(id: string, quality: ModelQuality = 'figure'): ModelRecord {
    let key = `${quality}:${id}`;
    let record = this.records.get(key);
    if (record) return record;

    let catalog = ModelCatalog.instance;
    record = { state: 'waiting', progress: 0, message: catalog.message || 'モデル一覧を待っています', model: null };
    if (catalog.state !== 'ready') return record;

    this.records.set(key, record);
    let entry = catalog.find(id);
    if (!entry) {
      record.state = 'error';
      record.message = catalog.guest ? '合言葉が必要なモデルです' : '登録されていないモデルです';
      return record;
    }
    record.state = 'loading';
    record.message = '';
    let file = quality === 'full' && entry.hqFile ? entry.hqFile : entry.file;
    this.load(id, record, catalog.fileUrl(file), file === entry.file ? entry.size : 0, quality, entry.kind === 'prop');
    return record;
  }

  private async load(id: string, record: ModelRecord, url: string, expectedSize: number, quality: ModelQuality, prop: boolean) {
    try {
      let data = await this.download(url, expectedSize, percent => {
        record.progress = percent;
        this.notify(id);
      });
      record.progress = 100;
      this.notify(id);
      let engine = await import('./model-engine');
      let model = await engine.parseModel(data, MAX_TEXTURE_SIZE[quality], prop);
      // 読み込み中に窓が閉じられた場合は、すぐ捨てる
      if (this.records.get(`${quality}:${id}`) !== record) return engine.disposeModel(model);
      record.model = model;
      record.state = 'ready';
    } catch (reason) {
      console.warn(reason);
      record.state = 'error';
      record.message = 'モデルを読み込めません';
    }
    this.notify(id);
  }

  // 2Dの顔(puppet-store)も同じ保存先を使う
  async download(url: string, expectedSize: number, onProgress: (percent: number) => void): Promise<ArrayBuffer> {
    let cache: Cache = null;
    try {
      cache = await window.caches.open(CACHE_NAME);
      let cached = await cache.match(url);
      if (cached) return await cached.arrayBuffer();
    } catch (reason) {
      console.warn(reason); // 保存できない環境では毎回取得する
    }

    let response = await fetch(url, { headers: ModelCatalog.instance.requestHeaders });
    if (!response.ok) throw new Error(`download failed ${response.status}`);

    let total = Number(response.headers.get('Content-Length')) || expectedSize || 0;
    let chunks: Uint8Array<ArrayBuffer>[] = [];
    let received = 0;
    let lastPercent = -1;
    let reader = response.body.getReader();
    for (;;) {
      let { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      let percent = total ? Math.min(99, Math.floor(received * 100 / total)) : 0;
      if (lastPercent + 5 <= percent) {
        lastPercent = percent;
        onProgress(percent);
      }
    }

    let blob = new Blob(chunks);
    if (cache) {
      try {
        await cache.put(url, new Response(blob));
      } catch (reason) {
        console.warn(reason);
      }
    }
    return await blob.arrayBuffer();
  }

  private notify(id: string) {
    EventSystem.trigger('MODEL_STATE_CHANGED', { id: id });
  }
}
