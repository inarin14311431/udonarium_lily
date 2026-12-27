import { ChangeDetectorRef, Component, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { ModelCatalog } from '@udonarium/model/model-catalog';
import { WORD_JA, jaName } from 'component/polyhaven-browser/polyhaven-browser.component';

// NVIDIA SimReady Assets の非公式GLB版(Hugging Face: codepawl/simready-glb)。
// ライセンスはCC BY 4.0なので、パネル内に固定クレジットを表示する。
// 一覧は同梱カタログ(assets/simready-ccby.json)で検索し、
// GLB本体とサムネイルは Hugging Face から直接取得する(CORS許可あり)。
// GLBは meshopt 圧縮だが、置物エンジン(prop-engine)がデコーダを持つ。
const HF_BASE = 'https://huggingface.co/datasets/codepawl/simready-glb/resolve/main';

interface SimReadyAsset {
  id: string;
  cat: string;
  size: number; // MB
  title: string;
  jaName: string;
}

const CATEGORY_JA: { [key: string]: string } = {
  food: '食べ物', kitchenware: '台所用品', box: '箱', handTool: '手工具',
  consumable: '消耗品', paint: '塗料', bodyPart: '人体パーツ', pallet: 'パレット',
  equipment: '機器', serviceTool: '整備工具', engineComponent: 'エンジン部品',
  container: '容器', instrument: '計器・楽器', stationery: '文房具', crate: '木箱・クレート',
  cleaning: '清掃用品', misc: 'その他', sign: '看板・標識', testingTool: '検査工具',
  cabinet: 'キャビネット', rack: 'ラック・棚', suspension: 'サスペンション',
  vehicleSupport: '車両支持具', powerTool: '電動工具', storage: '収納', dishware: '食器',
  lighting: '照明', tape: 'テープ', interiorPart: '内装部品', decor: '装飾',
  drivetrain: '駆動系', factory: '工場設備', structure: '構造物', coolingSystem: '冷却系',
  drum: 'ドラム缶', fixture: '器具・什器', fuelSystem: '燃料系', ladder: 'はしご',
  ppe: '防護具', trolley: 'トロリー', brakeSystem: 'ブレーキ系', cart: 'カート',
  computer: 'パソコン', electricalSystem: '電気系', safety: '安全用品',
  steeringSystem: '操舵系', device: '装置', medicine: '医薬品', tool: '工具',
  toy: 'おもちゃ', utensil: '調理器具', utensils: '調理器具', blinds: 'ブラインド',
  exhaustSystem: '排気系', pail: 'バケツ', screen: 'スクリーン', airSystem: '空調・エア',
  chair: '椅子', lamp: 'ランプ', monitor: 'モニター', trashCan: 'ゴミ箱',
  warehouse: '倉庫用品', wheelAssembly: 'ホイール', socket: 'ソケット', syringe: '注射器',
  fireProtection: '消防用品', furniture: '家具', IV: '点滴', paper: '紙製品',
  table: 'テーブル', appliance: '家電', bottle: '瓶・ボトル', bucket: 'バケツ',
  climate: '空調', conveyor: 'コンベア', hvac: '空調設備', needle: '針', pack: 'パッケージ',
  refrigerator: '冷蔵庫', stationary: '文房具', tireTool: 'タイヤ工具', wire: '電線',
  barrier: 'バリア・柵', bin: '入れ物', electrical: '電気用品', environment: '環境',
  light: '照明', vehicle: '車両', wasteManagement: '廃棄物管理', blood: '血液バッグ等',
  case: 'ケース', disinfectant: '消毒用品', engineAssembly: 'エンジン', handTruck: '台車',
  modular: 'モジュール', sofa: 'ソファ', Xray: 'X線装置', bandage: '包帯',
  construction: '建設用品', detector: '検出器', digitalSystem: 'デジタル機器',
  extrusion: '押出材', hardware: '金具', hopper: 'ホッパー', ibcTank: 'IBCタンク',
  palletJack: 'パレットジャッキ', paperbag: '紙袋', pipe: 'パイプ', pump: 'ポンプ',
  robotic: 'ロボット', sanitary: '衛生用品', steering: '操舵', storageSystem: '収納システム',
  tiltTruck: '台車', trash: 'ゴミ', unit: 'ユニット', ventilation: '換気', waste: '廃棄物',
  anesthesia: '麻酔器', bed: 'ベッド', drainage: '排水', drape: 'ドレープ', engine: 'エンジン',
  facilitySystem: '設備', fireExtinguisher: '消火器', machine: '機械', machineGuard: '安全カバー',
  measurement: '計測器', panel: 'パネル', power: '電源', prop: '小物', purifier: '浄化装置',
  rail: 'レール', scaffold: '足場', tools: '工具', tray: 'トレイ', ultrasound: '超音波装置',
  washBasin: '洗面台', accessory: 'アクセサリー', arm: 'アーム', bedding: '寝具',
  book: '本', desk: '机', dispenser: 'ディスペンサー', extractor: '換気扇',
  facemask: 'マスク', facilityFurniture: '施設家具', fauset: '蛇口', headlight: 'ヘッドライト',
  humidifier: '加湿器', laser: 'レーザー', lung: '肺', magazines: '雑誌', mask: 'マスク',
  medical: '医療用品', mirror: '鏡', oximeter: 'パルスオキシメーター', pad: 'パッド',
  pendant: 'ペンダントライト', phone: '電話', ramp: 'スロープ', robot: 'ロボット',
  robotics: 'ロボット', safetyBoard: '安全掲示板', screw: 'ネジ', security: '防犯用品',
  set: 'セット', shelve: '棚', sink: '流し', stapler: 'ホチキス', stethoscope: '聴診器',
  stool: 'スツール', supply: '消耗品', thermometer: '体温計', toilet: 'トイレ',
  tube: 'チューブ', TV: 'テレビ', video: '映像機器', warmer: '保温器', water: '水回り',
  wheelChair: '車椅子', workstation: '作業台',
};

// asset名(appliance_toaster_a01)から表示名を作る。末尾のバリエーション記号は落とす
function titleOf(id: string): string {
  return id.replace(/_[a-z]\d+$/i, '').replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
}

@Component({
    selector: 'simready-browser',
    templateUrl: './simready-browser.component.html',
    styleUrls: ['./simready-browser.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class SimReadyBrowserComponent implements OnInit {
  assets: SimReadyAsset[] = [];
  categories: string[] = [];
  category = '';
  query = '';
  loading = false;
  selected: SimReadyAsset = null;
  height = 1;
  turn = 0;
  busy = false;
  progress = -1;
  message = '';
  failed = false;

  constructor(private changeDetector: ChangeDetectorRef) { }

  ngOnInit() { this.load(); }

  get filtered(): SimReadyAsset[] {
    let query = this.query.trim().toLowerCase();
    return this.assets.filter(asset =>
      (!this.category || asset.cat === this.category) &&
      (!query || asset.title.toLowerCase().includes(query) || asset.jaName.includes(query)
        || asset.cat.toLowerCase().includes(query)
        || (CATEGORY_JA[asset.cat] || '').includes(query)
        || asset.title.toLowerCase().split(' ').some(w => (WORD_JA[w] || '').includes(query))));
  }

  private async load() {
    this.loading = true;
    try {
      let response = await fetch('assets/simready-ccby.json');
      if (!response.ok) throw new Error('カタログを取得できませんでした');
      let data = await response.json();
      this.assets = data.map((item: any) => {
        let title = titleOf(item.id);
        return { ...item, title: title, jaName: jaName(title) };
      });
      let counts = new Map<string, number>();
      this.assets.forEach(asset => counts.set(asset.cat, (counts.get(asset.cat) || 0) + 1));
      this.categories = Array.from(counts.keys())
        .sort((a, b) => counts.get(b) - counts.get(a));
      this.categoryCounts = counts;
    } catch (reason) {
      this.fail('SimReadyの一覧を取得できませんでした: ' + String(reason?.message || reason));
    } finally {
      this.loading = false;
      this.changeDetector.markForCheck();
    }
  }

  private categoryCounts = new Map<string, number>();

  categoryLabel(cat: string): string {
    return `${CATEGORY_JA[cat] || cat}(${this.categoryCounts.get(cat) || 0})`;
  }

  thumbUrl(asset: SimReadyAsset): string { return `${HF_BASE}/thumbs/${asset.id}.webp`; }

  select(asset: SimReadyAsset) {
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
      let response = await fetch(`${HF_BASE}/glb/${this.selected.id}.glb`);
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
