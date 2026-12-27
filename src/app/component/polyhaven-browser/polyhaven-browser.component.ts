import { ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { ModelCatalog } from '@udonarium/model/model-catalog';


// カテゴリの日本語名(既知の全カテゴリ。未知のものは英語のまま)
const CATEGORY_JA: { [key: string]: string } = {
  'props': '小物', 'nature': '自然', 'industrial': '工業', 'furniture': '家具',
  'decorative': '装飾', 'tools': '工具', 'containers': '入れ物', 'plants': '植物',
  'rocks': '岩', 'seating': '椅子・ソファ', 'electronics': '電子機器', 'ground cover': '地面の植物',
  'lighting': '照明', 'table': 'テーブル', 'structures': '建造物', 'appliances': '家電',
  'trees': '木', 'food': '食べ物', 'shelves': '棚', 'rigged': 'リグ付き', 'dishes': '食器',
  'buildings': '建物', 'office': 'オフィス', 'vases': '花瓶', 'wall decoration': '壁飾り',
  'flowers': '花', 'potted plants': '鉢植え', 'instrument': '楽器', 'ships': '船',
  'grass': '草', 'bed': 'ベッド', 'books': '本', 'weapons': '武器', 'firearms': '銃器',
  'succulent': '多肉植物', 'creature': '生き物',
  'collection: project_lighthouse': 'コレクション：灯台', 'collection: the_shed': 'コレクション：小屋',
  'collection: hidden_alley': 'コレクション：路地裏', 'collection: smugglers_cove': 'コレクション：密輸者の入り江',
  'collection: namaqualand': 'コレクション：ナマクアランド', 'collection: verdant_trail': 'コレクション：緑の小道',
  'collection: pine_forest': 'コレクション：松林', 'collection: moon': 'コレクション：月',
};
// オブジェクト名の単語辞書(訳せる単語だけ置き換え、残りは英語のまま)
export const WORD_JA: { [key: string]: string } = {
  wooden: '木製', wood: '木', table: 'テーブル', vintage: 'ヴィンテージ', chair: '椅子',
  metal: '金属', tree: '木', plastic: 'プラスチック', rock: '岩', brass: '真鍮',
  frame: '額縁', industrial: '工業用', painted: '塗装', box: '箱', vase: '花瓶',
  set: 'セット', chinese: '中国風', coast: '海岸', rocks: '岩', food: '食べ物',
  stool: 'スツール', lamp: 'ランプ', coffee: 'コーヒー', cabinet: 'キャビネット',
  picture: '絵', moon: '月', crate: '木箱', small: '小', cleaner: 'クリーナー',
  ceramic: '陶器', boulder: '巨石', statue: '彫像', quiver: '矢筒', medium: '中',
  plant: '植物', old: '古い', chandelier: 'シャンデリア', gothic: 'ゴシック',
  sofa: 'ソファ', clock: '時計', round: '丸い', pot: '壺', hanging: '吊り下げ',
  can: '缶', rusted: '錆びた', cliff: '崖', dead: '枯れた', fire: '火', flower: '花',
  wall: '壁', modern: 'モダン', shelves: '棚', shrub: '低木', barrel: '樽',
  camera: 'カメラ', cart: 'カート', drill: 'ドリル', lantern: 'ランタン',
  wrench: 'レンチ', board: '板', ship: '船', large: '大', sapling: '苗木',
  garden: '庭', street: '街灯', ornate: '装飾的', torch: '松明', pine: '松',
  planter: 'プランター', portable: '携帯', rollershutter: 'シャッター', arm: 'アーム',
  classic: 'クラシック', console: 'コンソール', bed: 'ベッド', antique: 'アンティーク',
  worn: '使い込んだ', outdoor: '屋外', garage: 'ガレージ', workshop: '作業場',
  fancy: '高級', green: '緑', weathered: '風化した', leaf: '葉', forest: '森',
  storage: '収納', utility: '実用', dirty: '汚れた', bush: '茂み', leaves: '葉',
  traditional: '伝統的', desert: '砂漠', landscape: '風景', aged: '年季の入った',
  maritime: '海事', farm: '農場', geology: '地質', greenhouse: '温室',
  construction: '建設', stones: '石', jungle: 'ジャングル', urban: '都市',
  coastal: '沿岸', bark: '樹皮', weapon: '武器', dry: '乾いた', art: '芸術',
  trunk: '幹', container: 'コンテナ', cooking: '調理', colonial: 'コロニアル',
  field: '野原', seaside: '海辺', shore: '岸', ocean: '海', woodland: '林',
  victorian: 'ヴィクトリア風', leather: '革', warehouse: '倉庫', shelf: '棚',
  desk: '机', door: 'ドア', window: '窓', bottle: '瓶', glass: 'ガラス',
  book: '本', books: '本', candle: 'ろうそく', mirror: '鏡', rug: 'ラグ',
  carpet: 'カーペット', curtain: 'カーテン', kitchen: '台所', bathroom: '浴室',
  toilet: 'トイレ', sink: '流し', stove: 'コンロ', oven: 'オーブン',
  fridge: '冷蔵庫', refrigerator: '冷蔵庫', television: 'テレビ', tv: 'テレビ',
  radio: 'ラジオ', phone: '電話', computer: 'パソコン', keyboard: 'キーボード',
  monitor: 'モニター', speaker: 'スピーカー', guitar: 'ギター', piano: 'ピアノ',
  drum: '太鼓', sword: '剣', shield: '盾', axe: '斧', hammer: 'ハンマー',
  knife: 'ナイフ', gun: '銃', rifle: 'ライフル', pistol: '拳銃', cannon: '大砲',
  anchor: '錨', wheel: '車輪', tire: 'タイヤ', car: '車', truck: 'トラック',
  bicycle: '自転車', boat: 'ボート', lighthouse: '灯台', bridge: '橋',
  tower: '塔', castle: '城', house: '家', hut: '小屋', tent: 'テント',
  fence: '柵', gate: '門', ladder: 'はしご', stairs: '階段', pillar: '柱',
  column: '柱', arch: 'アーチ', fountain: '噴水', bench: 'ベンチ',
  basket: 'かご', bag: '袋', sack: '麻袋', bucket: 'バケツ', jug: '水差し',
  bowl: '鉢', plate: '皿', cup: 'カップ', mug: 'マグカップ', teapot: '急須',
  kettle: 'やかん', pan: '鍋', pot2: '鍋', fruit: '果物', apple: 'りんご',
  bread: 'パン', cheese: 'チーズ', pumpkin: 'かぼちゃ', mushroom: 'きのこ',
  cactus: 'サボテン', fern: 'シダ', palm: 'ヤシ', bamboo: '竹', branch: '枝',
  log: '丸太', stump: '切り株', stone: '石', pebble: '小石', sand: '砂',
  snow: '雪', ice: '氷', crystal: '水晶', skull: '頭蓋骨', bone: '骨',
  dragon: '龍', lion: 'ライオン', horse: '馬', cat: '猫', dog: '犬', bird: '鳥',
  fish: '魚', frog: '蛙', snake: '蛇', spider: '蜘蛛', butterfly: '蝶',
  red: '赤', blue: '青', black: '黒', white: '白', gold: '金', silver: '銀',
  copper: '銅', iron: '鉄', steel: '鋼', marble: '大理石', concrete: 'コンクリート',
  brick: 'レンガ', broken: '壊れた', damaged: '傷んだ', empty: '空の',
  full: '満ちた', open: '開いた', closed: '閉じた', long: '長い', short: '短い',
  tall: '高い', low: '低い', high: '高い', wide: '広い', narrow: '狭い',
  modular: 'モジュール式', folding: '折りたたみ', electric: '電動',
  gas: 'ガス', oil: '油', water: '水', wine: 'ワイン', beer: 'ビール',
  milk: '牛乳', tea: 'お茶', soup: 'スープ', cake: 'ケーキ', egg: '卵',
};
export function jaName(name: string): string {
  return name.split(/(\s+|-)/).map(part => WORD_JA[part.toLowerCase()] || part).join('');
}

interface PolyHavenAsset {
  jaName: string;
  id: string;
  name: string;
  categories: string[];
  tags: string[];
  dimensions: number[]; // mm (x, y, z=高さ)
  thumb: string;
}

// Poly Haven (CC0) のモデルを選んで置物(GLB)として登録する画面。
// glTF + テクスチャを取得し、このブラウザの中で GLB に変換してから送る。
@Component({
    selector: 'polyhaven-browser',
    templateUrl: './polyhaven-browser.component.html',
    styleUrls: ['./polyhaven-browser.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PolyHavenBrowserComponent implements OnInit {
  assets: PolyHavenAsset[] = [];
  categories: string[] = [];
  category = '';
  query = '';
  loading = false;
  selected: PolyHavenAsset = null;
  height = 1;
  turn = 0;
  busy = false;
  progress = -1;
  message = '';
  failed = false;

  constructor(private changeDetector: ChangeDetectorRef) { }

  ngOnInit() { this.load(); }

  get filtered(): PolyHavenAsset[] {
    let query = this.query.trim().toLowerCase();
    return this.assets.filter(asset =>
      (!this.category || asset.categories.includes(this.category)) &&
      (!query || asset.name.toLowerCase().includes(query) || asset.id.toLowerCase().includes(query)
        || asset.jaName.includes(query)
        || asset.categories.some(c => (CATEGORY_JA[c] || '').includes(query))
        || asset.tags.some(tag => tag.toLowerCase().includes(query) || (WORD_JA[tag.toLowerCase()] || '').includes(query))));
  }

  private async load() {
    this.loading = true;
    try {
      let response = await fetch('https://api.polyhaven.com/assets?type=models');
      if (!response.ok) throw new Error('一覧を取得できませんでした');
      let data = await response.json();
      this.assets = Object.keys(data).map(id => ({
        id: id,
        name: data[id].name || id,
        jaName: jaName(data[id].name || id),
        categories: data[id].categories || [],
        tags: data[id].tags || [],
        dimensions: data[id].dimensions || [],
        thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256`,
      })).sort((a, b) => a.name.localeCompare(b.name));
      let set = new Set<string>();
      this.assets.forEach(asset => asset.categories.forEach(c => set.add(c)));
      this.categories = Array.from(set).sort();
    } catch (reason) {
      this.fail('Poly Havenの一覧を取得できませんでした: ' + String(reason?.message || reason));
    } finally {
      this.loading = false;
      this.changeDetector.markForCheck();
    }
  }

  categoryLabel(category: string): string { return CATEGORY_JA[category] || category; }

  select(asset: PolyHavenAsset) {
    this.selected = asset;
    this.message = '';
    this.failed = false;
    // 実寸の高さ(m)をそのままマスの目安にする
    let meters = asset.dimensions[2] ? asset.dimensions[2] / 1000 : 1;
    this.height = Math.min(10, Math.max(0.1, Math.round(meters * 10) / 10));
  }

  async importSelected() {
    if (!this.selected || this.busy) return;
    this.busy = true;
    this.failed = false;
    this.message = 'ダウンロードして変換しています…';
    this.changeDetector.markForCheck();
    try {
      let file = await this.convertToGlb(this.selected);
      if (30 * 1024 * 1024 < file.size) throw new Error('変換後が大きすぎます(30MBまで)');
      this.message = '登録しています…';
      this.progress = 0;
      this.changeDetector.markForCheck();
      await ModelCatalog.instance.upload('prop', file,
        { name: this.selected.jaName.slice(0, 40), height: this.height, turn: this.turn },
        ratio => { this.progress = ratio; this.changeDetector.markForCheck(); });
      this.message = `「${this.selected.jaName}」を置物として登録しました。みんなの一覧にも出ます(72時間で自動削除されます)`;
    } catch (reason) {
      console.warn(reason);
      this.fail('取り込めませんでした: ' + String(reason?.message || reason));
    } finally {
      this.busy = false;
      this.progress = -1;
      this.changeDetector.markForCheck();
    }
  }

  private async convertToGlb(asset: PolyHavenAsset): Promise<File> {
    let response = await fetch(`https://api.polyhaven.com/files/${encodeURIComponent(asset.id)}`);
    if (!response.ok) throw new Error('ファイル一覧を取得できませんでした');
    let files = await response.json();
    let gltf = files?.gltf?.['1k']?.gltf || files?.gltf?.['2k']?.gltf || files?.gltf?.['4k']?.gltf;
    if (!gltf) throw new Error('glTF形式がありません');

    // 付属ファイル(テクスチャ・bin)を先に取得して blob URL に差し替える
    let blobs = new Map<string, string>();
    let include = gltf.include || {};
    for (let path of Object.keys(include)) {
      let res = await fetch(include[path].url);
      if (!res.ok) throw new Error(`${path} を取得できませんでした`);
      blobs.set(path, URL.createObjectURL(await res.blob()));
    }
    try {
      let THREE = await import('three');
      let { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      let { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
      let manager = new THREE.LoadingManager();
      manager.setURLModifier(url => {
        for (let [path, blob] of blobs) if (url.endsWith(path)) return blob;
        return url;
      });
      let loader = new GLTFLoader(manager);
      let loaded = await loader.loadAsync(gltf.url);
      let exporter = new GLTFExporter();
      let result = await exporter.parseAsync(loaded.scene, { binary: true });
      return new File([result as ArrayBuffer], asset.id + '.glb', { type: 'model/gltf-binary' });
    } finally {
      blobs.forEach(blob => URL.revokeObjectURL(blob));
    }
  }

  private fail(message: string) {
    this.message = message;
    this.failed = true;
  }
}
