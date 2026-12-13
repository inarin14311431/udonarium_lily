import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { ActionCatalog } from '@udonarium/model/action';
import { EffectCatalog } from '@udonarium/model/effect';
import { ModelCatalog, UploadKind } from '@udonarium/model/model-catalog';

const LIMIT_MB = { model: 50, prop: 30, effect: 3, action: 10 };
const ACCEPT = { model: '.vrm', prop: '.glb', effect: '.png,.webp,.gif,image/png,image/webp,image/gif', action: '.vrma' };

// VRM・置物(GLB)・エフェクト画像・アクション(VRMA)を、各自が投稿する画面。合言葉が合っている人だけが使える
@Component({
  selector: 'upload-window',
  templateUrl: './upload-window.component.html',
  styleUrls: ['./upload-window.component.css'],
})
export class UploadWindowComponent implements OnInit, OnDestroy {
  catalog = ModelCatalog.instance;
  readonly blank = { modelIdentifier: '' };
  kind: UploadKind = 'model';
  file: File = null;
  previewUrl = '';
  previewSize = '';

  name = '';
  height = 1;
  turn = 0;
  mode = 'stand';
  life = 'stay';
  size = 1;
  blend = 'normal';
  seconds = 0;
  lift = 0;
  pixel = false;
  sheet = false;
  frames = 12;
  columns = 4;
  fps = 12;
  end = 'hold';
  view = 'full';
  agreed = false;

  progress = -1;
  message = '';
  failed = false;

  constructor(private changeDetector: ChangeDetectorRef) { }

  ngOnInit() {
    EventSystem.register(this)
      .on('MODEL_CATALOG_UPDATED', () => this.changeDetector.markForCheck())
      .on('EFFECT_CATALOG_UPDATED', () => this.changeDetector.markForCheck())
      .on('ACTION_CATALOG_UPDATED', () => this.changeDetector.markForCheck());
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    this.clearPreview();
  }

  get accept(): string { return ACCEPT[this.kind]; }
  get limit(): number { return LIMIT_MB[this.kind]; }
  get busy(): boolean { return 0 <= this.progress; }
  get named(): boolean { return this.kind === 'effect' || this.kind === 'action'; } // 「@名前」で呼ぶ種類
  get canUpload(): boolean { return !!this.file && !!this.name.trim() && this.agreed && !this.busy; }

  // 投稿されたもの(自分の分は削除できる)
  get posted() { return this.catalog.entries.filter(entry => entry.uploaded); }
  get postedEffects() { return EffectCatalog.instance.entries.filter(entry => entry.uploaded); }

  get postedActions() { return ActionCatalog.instance.entries.filter(entry => entry.uploaded); }

  setKind(kind: UploadKind) {
    this.kind = kind;
    this.reset();
  }

  choose(event: Event) {
    let input = event.target as HTMLInputElement;
    let file = input.files && input.files[0];
    input.value = '';
    this.message = '';
    this.failed = false;
    this.clearPreview();
    this.file = null;
    if (!file) return;
    if (this.limit * 1024 * 1024 < file.size) return this.fail(`大きすぎます(${this.limit}MBまで)`);
    this.file = file;
    this.name = file.name.replace(/\.[^.]+$/, '').slice(0, this.named ? 24 : 40);
    if (this.named) this.name = this.name.replace(/[\s@]/g, '');
    if (this.kind === 'effect') {
      this.previewUrl = URL.createObjectURL(file);
      let image = new Image();
      image.onload = () => {
        this.previewSize = `${image.naturalWidth}×${image.naturalHeight}px`;
        this.changeDetector.markForCheck();
      };
      image.src = this.previewUrl;
    }
  }

  async upload() {
    if (!this.canUpload) return;
    this.failed = false;
    this.message = '';
    this.progress = 0;
    let meta: { [key: string]: any } = this.kind === 'effect' ? {
      label: this.name, mode: this.mode, life: this.life, size: this.size, blend: this.blend,
      seconds: this.seconds, lift: this.lift, pixel: this.pixel,
      ...(this.sheet ? { frames: this.frames, columns: this.columns, fps: this.fps } : {}),
    } : this.kind === 'action' ? { label: this.name, end: this.end, view: this.view }
      : this.kind === 'prop' ? { name: this.name, height: this.height, turn: this.turn } : { name: this.name };
    try {
      await this.catalog.upload(this.kind, this.file, meta, ratio => {
        this.progress = ratio;
        this.changeDetector.markForCheck();
      });
      this.message = `「${this.name}」を登録しました。みんなの一覧にも出ます`;
      this.reset(true);
    } catch (reason) {
      this.fail(String(reason));
    }
    this.progress = -1;
    this.changeDetector.markForCheck();
  }

  async remove(id: string, name: string) {
    if (!window.confirm(`「${name}」を削除しますか?\nこれを使っているコマや置物は「登録されていないモデル」になります。`)) return;
    try {
      await this.catalog.removeUpload(id);
      this.message = `「${name}」を削除しました`;
      this.failed = false;
    } catch (reason) {
      this.fail(String(reason));
    }
    this.changeDetector.markForCheck();
  }

  private fail(message: string) {
    this.message = message;
    this.failed = true;
  }

  private reset(keepMessage = false) {
    this.clearPreview();
    this.file = null;
    this.name = '';
    this.agreed = false;
    if (!keepMessage) { this.message = ''; this.failed = false; }
  }

  private clearPreview() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = '';
    this.previewSize = '';
  }
}
