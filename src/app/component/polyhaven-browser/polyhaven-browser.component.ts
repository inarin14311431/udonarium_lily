import { ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { ModelCatalog } from '@udonarium/model/model-catalog';

interface PolyHavenAsset {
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
        || asset.tags.some(tag => tag.toLowerCase().includes(query))));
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
        { name: this.selected.name.slice(0, 40), height: this.height, turn: this.turn },
        ratio => { this.progress = ratio; this.changeDetector.markForCheck(); });
      this.message = `「${this.selected.name}」を置物として登録しました。みんなの一覧にも出ます`;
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
