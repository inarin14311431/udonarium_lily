// アクション(VRMA モーション)の一覧と、いま再生しているもの(three.js を読み込まない部分)。
// 一覧は配信用 Worker の actions.json。1件足すだけでアクションが増える。
import type { VRMAnimation } from '@pixiv/three-vrm-animation';
import { EventSystem } from '../core/system';
import { ModelCatalog } from './model-catalog';

export interface ActionEntry {
  id: string;
  label: string;
  file: string;           // 'actions/〜.vrma'
  end: 'hold' | 'return'; // 終わったら最後の姿勢で止める / 立ち姿に戻る
  figure: boolean;        // 盤面のコマでも再生する
  models: string[];       // 使えるモデルの id('*' は全部)
  gesture: string;        // 手のジェスチャーに割り当てる場合の名前
  view: 'full' | 'upper'; // 顔ウィンドウの構図
  uploaded?: boolean;     // 利用者が投稿したもの
  mine?: boolean;         // このブラウザから投稿したもの(削除できる)
}

export interface ActionData {
  animation: VRMAnimation;
  rise: number;   // 腰が立ち姿より上がる量(腰の高さに対する割合)
  travel: number; // 腰が水平に離れる量(同上)
}

export interface ActionLayer {
  entry: ActionEntry;
  data: ActionData;
  weight: number; // 0〜1
  time: number;   // 再生位置(秒)
}

const FILE = /^actions\/[A-Za-z0-9][A-Za-z0-9_.-]*\.vrma$/;
const CACHE_NAME = 'udonarium-models';

export class ActionCatalog {
  private static _instance: ActionCatalog;
  static get instance(): ActionCatalog {
    if (!ActionCatalog._instance) ActionCatalog._instance = new ActionCatalog();
    return ActionCatalog._instance;
  }

  entries: ActionEntry[] = [];
  private loading: Map<string, Promise<ActionData>> = new Map();

  // モデル一覧が取れたら(合言葉が合ったら)、アクションの一覧も取る
  listen() {
    EventSystem.register(this).on('MODEL_CATALOG_UPDATED', () => {
      if (ModelCatalog.instance.state === 'ready') this.load();
    });
    if (ModelCatalog.instance.state === 'ready') this.load();
  }

  find(id: string): ActionEntry {
    return this.entries.find(entry => entry.id === id) || null;
  }

  availableFor(modelId: string): ActionEntry[] {
    if (ModelCatalog.instance.isProp(modelId)) return [];
    return this.entries.filter(entry => entry.models.includes('*') || entry.models.includes(modelId));
  }

  private async load() {
    let catalog = ModelCatalog.instance;
    try {
      let response = await fetch(catalog.assetUrl('actions.json'), { headers: catalog.requestHeaders, cache: 'no-store' });
      // actions.json を置いていなければ、アクションなし
      let list = response.ok ? await response.json() : [];
      this.entries = (Array.isArray(list) ? list : [])
        .filter(entry => entry && typeof entry.id === 'string' && FILE.test(entry.file))
        .map(entry => ({
          id: entry.id,
          label: String(entry.label || entry.id),
          file: entry.file,
          end: entry.end === 'hold' ? 'hold' : 'return',
          figure: entry.figure !== false,
          models: Array.isArray(entry.models) ? entry.models : ['*'],
          gesture: typeof entry.gesture === 'string' ? entry.gesture : '',
          view: entry.view === 'upper' ? 'upper' : 'full',
          uploaded: entry.uploaded === true,
          mine: entry.mine === true,
        }));
      this.loading.clear();
    } catch (reason) {
      console.warn(reason);
      this.entries = [];
    }
    EventSystem.trigger('ACTION_CATALOG_UPDATED', {});
  }

  // モーションを取得して読み込む(1回だけ)
  data(entry: ActionEntry): Promise<ActionData> {
    let promise = this.loading.get(entry.file);
    if (!promise) {
      promise = this.read(entry.file);
      this.loading.set(entry.file, promise);
      promise.catch(() => this.loading.delete(entry.file));
    }
    return promise;
  }

  private async read(file: string): Promise<ActionData> {
    let catalog = ModelCatalog.instance;
    let url = catalog.assetUrl(file);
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
    let engine = await import('./action-engine');
    let animation = await engine.parseAnimation(await response.arrayBuffer());
    return { animation: animation, ...measure(animation) };
  }
}

function measure(animation: VRMAnimation): { rise: number, travel: number } {
  let values = animation.humanoidTracks.translation.get('hips')?.values || [];
  let height = animation.restHipsPosition.y || 1;
  let rise = 0;
  let travel = 0;
  for (let i = 0; i + 2 < values.length; i += 3) {
    rise = Math.max(rise, (values[i + 1] - height) / height);
    travel = Math.max(travel, Math.hypot(values[i], values[i + 2]) / height);
  }
  return { rise: rise, travel: travel };
}

const FADE_IN = 0.3; // 秒
const FADE_OUT = 0.4;

interface Playing { entry: ActionEntry; data: ActionData; startedAt: number; endsAt: number; }

// 切り替えるときは、前のアクションを下に残したまま次を重ねてつなぐ
export class ActionSource {
  private static playing: Map<string, Playing[]> = new Map();
  private static requests: Map<string, number> = new Map(); // 読み込み中にやめたことを見分ける

  static async start(characterIdentifier: string, id: string) {
    let entry = ActionCatalog.instance.find(id);
    if (!entry) return;
    let request = ActionSource.next(characterIdentifier);
    let data: ActionData;
    try {
      data = await ActionCatalog.instance.data(entry);
    } catch (reason) {
      console.warn(reason);
      return;
    }
    if (ActionSource.requests.get(characterIdentifier) !== request) return;
    let now = performance.now();
    let endsAt = entry.end === 'hold' ? Infinity : now + data.animation.duration * 1000;
    let previous = (ActionSource.playing.get(characterIdentifier) || []).slice(-1);
    ActionSource.playing.set(characterIdentifier, [...previous, { entry: entry, data: data, startedAt: now, endsAt: endsAt }]);
    EventSystem.trigger('FIGURE_LIVE', { id: characterIdentifier });
  }

  static stop(characterIdentifier: string) {
    ActionSource.next(characterIdentifier);
    let list = ActionSource.playing.get(characterIdentifier);
    if (!list) return;
    let now = performance.now();
    // 下に残していた前のアクションは消して、いまのものから戻す
    let last = list[list.length - 1];
    last.endsAt = Math.min(last.endsAt, now);
    ActionSource.playing.set(characterIdentifier, [last]);
  }

  private static next(characterIdentifier: string): number {
    let request = (ActionSource.requests.get(characterIdentifier) || 0) + 1;
    ActionSource.requests.set(characterIdentifier, request);
    return request;
  }

  // 出している(戻している途中でない)アクションの id
  static current(characterIdentifier: string): string {
    let last = ActionSource.playing.get(characterIdentifier)?.slice(-1)[0];
    return last && performance.now() < last.endsAt ? last.entry.id : '';
  }

  // 動いている(描き直しが必要)か。最後の姿勢で止まっている間は false
  static isMoving(characterIdentifier: string): boolean {
    let now = performance.now();
    return ActionSource.layers(characterIdentifier).length > 0 && ActionSource.playing.get(characterIdentifier).some(item => {
      let seconds = (now - item.startedAt) / 1000;
      return seconds < Math.max(FADE_IN, item.data.animation.duration) + 0.1 || item.endsAt <= now;
    });
  }

  static layers(characterIdentifier: string): ActionLayer[] {
    let list = ActionSource.playing.get(characterIdentifier);
    if (!list) return [];
    let now = performance.now();
    list = list.filter(item => now < item.endsAt + FADE_OUT * 1000);
    // 次のアクションが出きったら、前のものは捨てる
    if (1 < list.length && FADE_IN * 1000 <= now - list[list.length - 1].startedAt) list = list.slice(-1);
    if (!list.length) {
      ActionSource.playing.delete(characterIdentifier);
      return [];
    }
    ActionSource.playing.set(characterIdentifier, list);

    return list.map((item, index) => {
      let seconds = (now - item.startedAt) / 1000;
      let fadeIn = Math.min(1, seconds / FADE_IN);
      let fadeOut = now < item.endsAt || index < list.length - 1 ? 1 : 1 - (now - item.endsAt) / 1000 / FADE_OUT;
      let weight = Math.max(0, fadeIn * fadeOut);
      return {
        entry: item.entry, data: item.data, weight: weight * weight * (3 - 2 * weight),
        time: Math.min(seconds, item.data.animation.duration),
      };
    });
  }
}
