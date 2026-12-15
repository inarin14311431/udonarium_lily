import { Component, Input, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { ModelStore } from '@udonarium/model/model-store';

// キャラクターシートの「VRMフィギュア」欄
@Component({
    selector: 'model-selector',
    templateUrl: './model-selector.component.html',
    styleUrls: ['./model-selector.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ModelSelectorComponent implements OnInit, OnDestroy {
  // キャラクターのほか、置物を載せる地形にも使う(modelScale のない対象は大きさの欄を出さない)
  @Input() character: { modelIdentifier: string, modelScale?: number, modelFlip?: boolean, faceIdentifier?: string } = null;
  @Input() propsOnly = false;
  @Input() keyOnly = false; // 合言葉の入力欄だけを出す

  accessKey = '';
  catalog = ModelCatalog.instance;

  ngOnInit() {
    // 状態が変わったら再描画されるようにする
    EventSystem.register(this)
      .on('MODEL_CATALOG_UPDATED', () => { })
      .on('MODEL_STATE_CHANGED', () => { });
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
  }

  get entries() {
    return this.propsOnly ? this.catalog.entries.filter(entry => entry.kind === 'prop') : this.catalog.entries.filter(entry => entry.kind !== 'face2d');
  }
  get faces() { return this.catalog.entries.filter(entry => entry.kind === 'face2d'); }
  get hasFace(): boolean { return this.character.faceIdentifier !== undefined && !this.propsOnly; }
  get isUnknownFace(): boolean {
    return !!this.character.faceIdentifier && !this.catalog.isFace2d(this.character.faceIdentifier);
  }
  get hasScale(): boolean { return this.character.modelScale !== undefined; }

  get isUnknownModel(): boolean {
    return !!this.character.modelIdentifier && !this.catalog.find(this.character.modelIdentifier);
  }

  get isProp(): boolean { return this.catalog.isProp(this.character.modelIdentifier); }

  // モデルのメタ情報(作者)。読み取るだけで変更しない
  get authors(): string {
    if (!this.character.modelIdentifier || this.catalog.state !== 'ready') return '';
    let record = ModelStore.instance.request(this.character.modelIdentifier);
    if (record.state !== 'ready' || !record.model.vrm) return '';
    let meta = record.model.vrm.meta as { authors?: string[], author?: string };
    return meta.authors ? meta.authors.join(', ') : meta.author || '';
  }

  connect() {
    this.catalog.setAccessKey(this.accessKey);
    this.accessKey = '';
  }
}
