import { Component, Input, OnDestroy, OnInit } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { ModelStore } from '@udonarium/model/model-store';

// キャラクターシートの「VRMフィギュア」欄
@Component({
  selector: 'model-selector',
  templateUrl: './model-selector.component.html',
  styleUrls: ['./model-selector.component.css'],
})
export class ModelSelectorComponent implements OnInit, OnDestroy {
  @Input() character: GameCharacter = null;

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
