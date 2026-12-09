import { EventSystem } from '../core/system';

export interface ModelEntry {
  id: string;
  name: string;
  file: string;
  size?: number;
  hqFile?: string;
  kind?: 'prop';   // 置物(骨のない GLB)。省略時は VRM
  height?: number; // 置物の高さ(マス)
  turn?: number;   // 置物の向きの補正(度)
}

// disabled: models.url が未設定 / locked: 合言葉が未入力か違う
export type ModelCatalogState = 'disabled' | 'locked' | 'loading' | 'ready' | 'error';

const KEY_STORAGE = 'udonarium-model-key';

// R2 に登録済みのモデル一覧(配信用 Worker の models.json)
export class ModelCatalog {
  private static _instance: ModelCatalog;
  static get instance(): ModelCatalog {
    if (!ModelCatalog._instance) ModelCatalog._instance = new ModelCatalog();
    return ModelCatalog._instance;
  }

  state: ModelCatalogState = 'disabled';
  message = '';
  entries: ModelEntry[] = [];

  private baseUrl = '';
  private accessKey = '';
  private generation = 0;

  private constructor() { }

  get isEnabled(): boolean { return 0 < this.baseUrl.length; }

  configure(url: string) {
    this.baseUrl = (url || '').replace(/\/+$/, '');
    if (!this.isEnabled) return;
    try {
      this.accessKey = window.localStorage.getItem(KEY_STORAGE) || '';
    } catch (e) {
      console.warn(e);
    }
    this.load();
  }

  // 合言葉はこのブラウザにだけ保存する(部屋のデータには入れない)
  setAccessKey(key: string) {
    this.accessKey = key.trim();
    try {
      window.localStorage.setItem(KEY_STORAGE, this.accessKey);
    } catch (e) {
      console.warn(e);
    }
    this.load();
  }

  find(id: string): ModelEntry {
    return this.entries.find(entry => entry.id === id) || null;
  }

  isProp(id: string): boolean {
    return this.find(id)?.kind === 'prop';
  }

  fileUrl(file: string): string {
    return `${this.baseUrl}/files/${file.split('/').map(encodeURIComponent).join('/')}`;
  }

  // モデル以外の配信物(actions.json など)
  assetUrl(path: string): string {
    return `${this.baseUrl}/${path}`;
  }

  get requestHeaders(): { [name: string]: string } {
    return { 'X-Model-Key': encodeURIComponent(this.accessKey) };
  }

  async load(): Promise<void> {
    if (!this.isEnabled) return;
    let generation = ++this.generation;
    if (!this.accessKey) return this.update('locked', '合言葉を入力してください');
    this.update('loading', 'モデル一覧を読み込んでいます');

    try {
      let response = await fetch(`${this.baseUrl}/models.json`, { headers: this.requestHeaders, cache: 'no-store' });
      if (generation !== this.generation) return;
      if (response.status === 401) return this.update('locked', '合言葉が違います');
      if (!response.ok) return this.update('error', `モデル一覧を読み込めません(${response.status})`);

      let list = await response.json();
      if (generation !== this.generation) return;
      if (!Array.isArray(list)) return this.update('error', 'モデル一覧の形式が違います');
      this.entries = list.filter(entry => entry && typeof entry.id === 'string' && typeof entry.file === 'string')
        .map(entry => ({
          ...entry,
          name: String(entry.name || entry.id),
          kind: entry.kind === 'prop' ? 'prop' : undefined,
          height: 0 < Number(entry.height) ? Number(entry.height) : 1,
          turn: Number(entry.turn) || 0,
        }));
      this.update('ready', '');
    } catch (reason) {
      console.warn(reason);
      if (generation === this.generation) this.update('error', 'モデル一覧のサーバーに接続できません');
    }
  }

  private update(state: ModelCatalogState, message: string) {
    this.state = state;
    this.message = message;
    EventSystem.trigger('MODEL_CATALOG_UPDATED', {});
  }
}
