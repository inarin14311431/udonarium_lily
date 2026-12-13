import { EventSystem } from '../core/system';

export interface ModelEntry {
  id: string;
  name: string;
  file: string;
  size?: number;
  hqFile?: string;
  kind?: 'prop' | 'face2d'; // 置物(骨のない GLB) / 2Dの顔(.p2d。顔ウィンドウだけで使う)。省略時は VRM
  height?: number; // 置物の高さ(マス)
  turn?: number;   // 置物の向きの補正(度)
  uploaded?: boolean; // 利用者が投稿したもの
  mine?: boolean;     // このブラウザから投稿したもの(削除できる)
}

export type UploadKind = 'model' | 'prop' | 'effect' | 'action' | 'face2d';

// disabled: models.url が未設定 / locked: 合言葉が未入力か違う
export type ModelCatalogState = 'disabled' | 'locked' | 'loading' | 'ready' | 'error';

const KEY_STORAGE = 'udonarium-model-key';
const OWNER_STORAGE = 'udonarium-upload-owner';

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
  guest = false; // 合言葉なし(または違う)で、公開されているものだけを使っている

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

  isFace2d(id: string): boolean {
    return this.find(id)?.kind === 'face2d';
  }

  fileUrl(file: string): string {
    return `${this.baseUrl}/files/${file.split('/').map(encodeURIComponent).join('/')}`;
  }

  // モデル以外の配信物(actions.json など)
  assetUrl(path: string): string {
    return `${this.baseUrl}/${path}`;
  }

  get requestHeaders(): { [name: string]: string } {
    let headers: { [name: string]: string } = { 'X-Owner-Token': this.ownerToken };
    if (this.accessKey && !this.guest) headers['X-Model-Key'] = encodeURIComponent(this.accessKey);
    return headers;
  }

  // 投稿者の目印。このブラウザにだけ保存する乱数(消すと、前に投稿したものを自分では消せなくなる)
  private get ownerToken(): string {
    try {
      let token = window.localStorage.getItem(OWNER_STORAGE);
      if (!token || token.length < 16) {
        let bytes = crypto.getRandomValues(new Uint8Array(24));
        token = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
        window.localStorage.setItem(OWNER_STORAGE, token);
      }
      return token;
    } catch (e) {
      console.warn(e);
      return this.fallbackToken;
    }
  }
  private fallbackToken = Math.random().toString(36).slice(2).padEnd(16, '0');

  // 自分のファイルを投稿する。成功すると一覧を読み直す。失敗は理由の文を reject で返す
  upload(kind: UploadKind, file: File, meta: { [key: string]: any }, onProgress?: (ratio: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let request = new XMLHttpRequest();
      request.open('POST', `${this.baseUrl}/upload?kind=${kind}`);
      for (let [name, value] of Object.entries(this.requestHeaders)) request.setRequestHeader(name, value);
      request.setRequestHeader('X-Upload-Meta', encodeURIComponent(JSON.stringify(meta)));
      request.upload.onprogress = event => { if (event.lengthComputable) onProgress?.(event.loaded / event.total); };
      request.onerror = () => reject('サーバーに接続できません');
      request.onload = () => {
        if (request.status === 201) {
          this.load();
          resolve();
        } else {
          reject(request.status === 401 ? '合言葉が違います' : request.responseText || `アップロードに失敗しました(${request.status})`);
        }
      };
      request.send(file);
    });
  }

  async removeUpload(id: string): Promise<void> {
    let response = await fetch(`${this.baseUrl}/uploads/${encodeURIComponent(id)}`, { method: 'DELETE', headers: this.requestHeaders });
    if (!response.ok && response.status !== 404) throw await response.text() || `削除できませんでした(${response.status})`;
    await this.load();
  }

  async load(): Promise<void> {
    if (!this.isEnabled) return;
    let generation = ++this.generation;
    this.guest = !this.accessKey;
    this.update('loading', 'モデル一覧を読み込んでいます');

    try {
      let response = await fetch(`${this.baseUrl}/models.json`, { headers: this.requestHeaders, cache: 'no-store' });
      if (generation !== this.generation) return;
      let rejected = false;
      if (response.status === 401 && !this.guest) {
        // 合言葉が違っても、公開されているものは使えるようにする
        rejected = true;
        this.guest = true;
        response = await fetch(`${this.baseUrl}/models.json`, { headers: this.requestHeaders, cache: 'no-store' });
        if (generation !== this.generation) return;
      }
      if (response.status === 401) return this.update('locked', rejected ? '合言葉が違います' : '合言葉を入力してください');
      if (!response.ok) return this.update('error', `モデル一覧を読み込めません(${response.status})`);

      let list = await response.json();
      if (generation !== this.generation) return;
      if (!Array.isArray(list)) return this.update('error', 'モデル一覧の形式が違います');
      this.entries = list.filter(entry => entry && typeof entry.id === 'string' && typeof entry.file === 'string')
        .map(entry => ({
          ...entry,
          name: String(entry.name || entry.id),
          kind: entry.kind === 'prop' || entry.kind === 'face2d' ? entry.kind : undefined,
          height: 0 < Number(entry.height) ? Number(entry.height) : 1,
          turn: Number(entry.turn) || 0,
          uploaded: entry.uploaded === true,
          mine: entry.mine === true,
        }));
      if (this.guest && !this.entries.length) return this.update('locked', rejected ? '合言葉が違います' : '合言葉を入力してください');
      let notice = (rejected ? '合言葉が違います。' : '') + '公開されているものだけを表示しています';
      this.update('ready', this.guest ? notice : '');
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
