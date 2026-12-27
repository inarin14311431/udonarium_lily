import { ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { ModelCatalog } from '@udonarium/model/model-catalog';
import { WORD_JA, jaName } from 'component/polyhaven-browser/polyhaven-browser.component';

// Poly Pizza の公式APIはキー必須で、サイトの検索JSONはCORSが効かないため、
// CC0のみを集めたカタログ(assets/polypizza-cc0.json)を同梱して検索する。
// GLB本体は static.poly.pizza から直接取得できる(CORS許可あり)。
interface PolyPizzaAsset {
  id: string;
  title: string;
  jaName: string;
  creator: string;
  preview: string;
  tags: string[];
}

const TAG_JA: { [key: string]: string } = {
  table: 'テーブル・机', chair: '椅子', sofa: 'ソファ', bed: 'ベッド', lamp: '照明',
  desk: '机', shelf: '棚', door: 'ドア', window: '窓', house: '家', building: '建物',
  castle: '城', tower: '塔', bridge: '橋', tree: '木', plant: '植物', flower: '花',
  rock: '岩・石', stone: '石', car: '車', truck: 'トラック', boat: '船', ship: '船',
  plane: '飛行機', train: '電車', bicycle: '自転車', animal: '動物', cat: '猫',
  dog: '犬', horse: '馬', bird: '鳥', fish: '魚', dragon: '龍', robot: 'ロボット',
  character: 'キャラクター', food: '食べ物', fruit: '果物', bottle: '瓶', cup: 'カップ',
  book: '本', sword: '剣', shield: '盾', axe: '斧', hammer: 'ハンマー', gun: '銃',
  cannon: '大砲', barrel: '樽', box: '箱', crate: '木箱', basket: 'かご', bag: '袋',
  key: '鍵', coin: 'コイン', gem: '宝石', crystal: '水晶', mushroom: 'きのこ',
  cactus: 'サボテン', snow: '雪', fire: '火', torch: '松明', lantern: 'ランタン',
  fence: '柵', gate: '門', ladder: 'はしご', stairs: '階段', fountain: '噴水',
  bench: 'ベンチ', statue: '彫像', skull: '頭蓋骨', egg: '卵', pumpkin: 'かぼちゃ',
  apple: 'りんご', cheese: 'チーズ', coffee: 'コーヒー', guitar: 'ギター',
  piano: 'ピアノ', camera: 'カメラ', phone: '電話', computer: 'パソコン',
  clock: '時計', mirror: '鏡', kitchen: '台所', bathroom: '浴室', toilet: 'トイレ',
  vase: '花瓶', candle: 'ろうそく', anchor: '錨', wheel: '車輪', tent: 'テント',
  lighthouse: '灯台', farm: '農場', church: '教会', temple: '寺院・神殿',
  island: '島', mountain: '山', cave: '洞窟', cloud: '雲', moon: '月', star: '星',
  planet: '惑星', rocket: 'ロケット', knight: '騎士', wizard: '魔法使い',
  pirate: '海賊', zombie: 'ゾンビ', skeleton: '骸骨', ghost: '幽霊',
  monster: 'モンスター', dinosaur: '恐竜', shark: 'サメ', whale: 'クジラ',
  elephant: '象', lion: 'ライオン', tiger: '虎', bear: '熊', wolf: '狼',
  fox: '狐', rabbit: 'うさぎ', frog: '蛙', snake: '蛇', spider: '蜘蛛',
  butterfly: '蝶', bee: '蜂',
};

@Component({
    selector: 'polypizza-browser',
    templateUrl: './polypizza-browser.component.html',
    styleUrls: ['./polypizza-browser.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PolyPizzaBrowserComponent implements OnInit {
  assets: PolyPizzaAsset[] = [];
  tags: string[] = [];
  tag = '';
  query = '';
  loading = false;
  selected: PolyPizzaAsset = null;
  height = 1;
  turn = 0;
  busy = false;
  progress = -1;
  message = '';
  failed = false;

  constructor(private changeDetector: ChangeDetectorRef) { }

  ngOnInit() { this.load(); }

  get filtered(): PolyPizzaAsset[] {
    let query = this.query.trim().toLowerCase();
    return this.assets.filter(asset =>
      (!this.tag || asset.tags.includes(this.tag)) &&
      (!query || asset.title.toLowerCase().includes(query) || asset.jaName.includes(query)
        || asset.creator.toLowerCase().includes(query)
        || asset.tags.some(t => t.includes(query) || (TAG_JA[t] || '').includes(query) || (WORD_JA[t] || '').includes(query))));
  }

  private async load() {
    this.loading = true;
    try {
      let response = await fetch('assets/polypizza-cc0.json');
      if (!response.ok) throw new Error('カタログを取得できませんでした');
      let data = await response.json();
      this.assets = data.map((item: any) => ({ ...item, jaName: jaName(item.title) }))
        .sort((a: PolyPizzaAsset, b: PolyPizzaAsset) => a.title.localeCompare(b.title));
      let set = new Set<string>();
      this.assets.forEach(asset => asset.tags.forEach(t => set.add(t)));
      this.tags = Array.from(set).sort();
    } catch (reason) {
      this.fail('Poly Pizzaの一覧を取得できませんでした: ' + String(reason?.message || reason));
    } finally {
      this.loading = false;
      this.changeDetector.markForCheck();
    }
  }

  tagLabel(tag: string): string { return TAG_JA[tag] || WORD_JA[tag] || tag; }

  select(asset: PolyPizzaAsset) {
    this.selected = asset;
    this.message = '';
    this.failed = false;
    this.height = 1;
  }

  async importSelected() {
    if (!this.selected || this.busy) return;
    this.busy = true;
    this.failed = false;
    this.message = 'ダウンロードしています…';
    this.changeDetector.markForCheck();
    try {
      // プレビュー画像と同じIDのGLBがCDNにある
      let glbUrl = this.selected.preview.replace(/\.(webp|jpg|png)$/i, '.glb');
      let response = await fetch(glbUrl);
      if (!response.ok) throw new Error('GLBを取得できませんでした');
      let blob = await response.blob();
      if (30 * 1024 * 1024 < blob.size) throw new Error('大きすぎます(30MBまで)');
      let file = new File([blob], this.selected.id + '.glb', { type: 'model/gltf-binary' });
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

  private fail(message: string) {
    this.message = message;
    this.failed = true;
  }
}
