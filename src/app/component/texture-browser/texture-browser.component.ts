import { ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { ImageStorage } from '@udonarium/core/file-storage/image-storage';
import { WORD_JA, jaName } from 'component/polyhaven-browser/polyhaven-browser.component';

// テクスチャカテゴリの日本語名(未知のものは英語のまま)
const CATEGORY_JA: { [key: string]: string } = {
  'outdoor': '屋外', 'man made': '人工物', 'floor': '床', 'wall': '壁',
  'natural': '自然', 'wood': '木', 'plaster-concrete': '漆喰・コンクリート',
  'terrain': '地形', 'rock': '岩', 'dirty': '汚れた', 'brick': 'レンガ',
  'concrete': 'コンクリート', 'indoor': '屋内', 'sand': '砂',
  'raw wood': '無垢材', 'clean': 'きれい', 'fabric': '布',
  'cobblestone': '石畳', 'road': '道路', 'plaster': '漆喰',
  'aerial': '航空写真風', 'metal': '金属', 'bark': '樹皮',
  'roofing': '屋根', 'asphalt': 'アスファルト', 'tiles': 'タイル',
  'gravel': '砂利', 'sandstone': '砂岩', 'snow': '雪', 'cotton': '綿',
  'leather': '革', 'denim': 'デニム', 'wool': 'ウール', 'fur': '毛皮',
  'industrial': '工業', 'carpet': 'カーペット', 'food': '食べ物',
  'collection: moon': 'コレクション：月',
  'collection: verdant_trail': 'コレクション：緑の小道',
  'collection: pine_forest': 'コレクション：松林',
  'collection: the_shed': 'コレクション：小屋',
  'collection: namaqualand': 'コレクション：ナマクアランド',
};

interface TextureAsset {
  jaName: string;
  id: string;
  name: string;
  categories: string[];
  tags: string[];
  thumb: string;
}

// Poly Haven (CC0) のテクスチャを選んで画像として取り込む画面。
// 色マップ(Diffuse)1枚を取得し、既存の画像一覧(ImageStorage)に追加する。
// 追加後はマップマスクやテーブル背景などの画像選択から使え、
// 通常の画像と同じく参加者へP2P共有される(サーバ登録ではない)。
@Component({
    selector: 'texture-browser',
    templateUrl: './texture-browser.component.html',
    styleUrls: ['./texture-browser.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class TextureBrowserComponent implements OnInit {
  assets: TextureAsset[] = [];
  categories: string[] = [];
  category = '';
  query = '';
  loading = false;
  selected: TextureAsset = null;
  resolution = '1k';
  busy = false;
  message = '';
  failed = false;

  constructor(private changeDetector: ChangeDetectorRef) { }

  ngOnInit() { this.load(); }

  get filtered(): TextureAsset[] {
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
      let response = await fetch('https://api.polyhaven.com/assets?type=textures');
      if (!response.ok) throw new Error('一覧を取得できませんでした');
      let data = await response.json();
      this.assets = Object.keys(data).map(id => ({
        id: id,
        name: data[id].name || id,
        jaName: jaName(data[id].name || id),
        categories: data[id].categories || [],
        tags: data[id].tags || [],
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

  select(asset: TextureAsset) {
    this.selected = asset;
    this.message = '';
    this.failed = false;
  }

  async importSelected() {
    if (!this.selected || this.busy) return;
    this.busy = true;
    this.failed = false;
    this.message = 'ダウンロードしています…';
    this.changeDetector.markForCheck();
    try {
      let response = await fetch(`https://api.polyhaven.com/files/${encodeURIComponent(this.selected.id)}`);
      if (!response.ok) throw new Error('ファイル一覧を取得できませんでした');
      let files = await response.json();
      let diffuse = files?.Diffuse?.[this.resolution]?.jpg
        || files?.Diffuse?.['1k']?.jpg || files?.Diffuse?.['2k']?.jpg;
      if (!diffuse?.url) throw new Error('色マップ(Diffuse)がありません');
      let imageResponse = await fetch(diffuse.url);
      if (!imageResponse.ok) throw new Error('テクスチャを取得できませんでした');
      let blob = await imageResponse.blob();
      let file = new File([blob], this.selected.id + '.jpg', { type: 'image/jpeg' });
      await ImageStorage.instance.addAsync(file);
      this.message = `「${this.selected.jaName}」を画像一覧に追加しました。マップマスクやテーブル背景の画像選択から使えます`;
    } catch (reason) {
      console.warn(reason);
      this.fail('取り込めませんでした: ' + String(reason?.message || reason));
    } finally {
      this.busy = false;
      this.changeDetector.markForCheck();
    }
  }

  private fail(message: string) {
    this.message = message;
    this.failed = true;
  }
}
