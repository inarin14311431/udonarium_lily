import { EventSystem } from '../core/system';
import { ModelCatalog } from './model-catalog';
import { ModelStore } from './model-store';
import { decodePuppet } from './puppet-format';
import { PuppetRenderer } from './puppet-renderer';

export interface PuppetRecord {
  state: 'waiting' | 'loading' | 'ready' | 'error';
  progress: number; // 0〜100
  message: string;
  renderer: PuppetRenderer;
}

// 2Dの顔(.p2d)の取得と読み込み。顔ウィンドウごとに描画の状態(髪の揺れ)を持つので、描画器は窓ごとに作る
export class PuppetStore {
  private static _instance: PuppetStore;
  static get instance(): PuppetStore {
    if (!PuppetStore._instance) PuppetStore._instance = new PuppetStore();
    return PuppetStore._instance;
  }

  private data: Map<string, Promise<ArrayBuffer>> = new Map();

  private constructor() {
    EventSystem.register(this).on('MODEL_CATALOG_UPDATED', () => {
      if (ModelCatalog.instance.state === 'ready') this.data.clear();
    });
  }

  // 窓ごとの記録を作り、読み込みを始める
  open(id: string): PuppetRecord {
    let record: PuppetRecord = { state: 'waiting', progress: 0, message: '', renderer: null };
    let catalog = ModelCatalog.instance;
    if (catalog.state !== 'ready') {
      record.message = catalog.message || '一覧を待っています';
      return record;
    }
    let entry = catalog.find(id);
    if (!entry || entry.kind !== 'face2d') {
      record.state = 'error';
      record.message = catalog.guest ? '合言葉が必要な2Dの顔です' : '登録されていない2Dの顔です';
      return record;
    }
    record.state = 'loading';
    this.load(id, entry.file, entry.size, record);
    return record;
  }

  private async load(id: string, file: string, size: number, record: PuppetRecord) {
    try {
      let key = file;
      let request = this.data.get(key);
      if (!request) {
        request = ModelStore.instance.download(ModelCatalog.instance.fileUrl(file), size || 0, percent => {
          record.progress = percent;
          EventSystem.trigger('MODEL_STATE_CHANGED', { id: id });
        });
        this.data.set(key, request);
        request.catch(() => this.data.delete(key));
      }
      let puppet = await decodePuppet(await request);
      record.renderer = new PuppetRenderer(puppet);
      record.state = 'ready';
      record.progress = 100;
    } catch (reason) {
      console.warn(reason);
      record.state = 'error';
      record.message = '2Dの顔を読み込めません';
    }
    EventSystem.trigger('MODEL_STATE_CHANGED', { id: id });
  }
}
