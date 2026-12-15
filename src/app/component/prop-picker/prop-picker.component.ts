import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { ModelCatalog, ModelEntry } from '@udonarium/model/model-catalog';
import { Terrain } from '@udonarium/terrain';
import { PanelService } from 'service/panel.service';

// 置物を選ぶ画面。terrain があればその地形の3Dモデルを変え、なければ onSelect に選んだ id を渡す
@Component({
    selector: 'prop-picker',
    template: `
    @if (terrain) {
      <model-selector [character]="terrain" [propsOnly]="true"></model-selector>
    }
    @if (!terrain) {
      @if (catalog.state !== 'ready') {
        <model-selector [character]="blank" [propsOnly]="true"></model-selector>
      }
      @if (catalog.state === 'ready') {
        @for (entry of props; track entry) {
          <button type="button" (click)="select(entry)">{{ entry.name }}</button>
        }
        @if (!props.length) {
          <p>置物が登録されていません</p>
        }
        <button type="button" class="reload" (click)="catalog.load()">一覧を更新</button>
        @if (catalog.guest) {
          <model-selector [character]="blank" [keyOnly]="true"></model-selector>
        }
      }
    }
    `,
    styles: [`button { margin: 0 4px 4px 0; } .reload { display: block; font-size: 11px; }`],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PropPickerComponent implements OnInit, OnDestroy {
  terrain: Terrain = null;
  onSelect: (modelIdentifier: string) => void = null;

  catalog = ModelCatalog.instance;
  readonly blank = { modelIdentifier: '', modelScale: 100, modelFlip: false };

  get props(): ModelEntry[] { return this.catalog.entries.filter(entry => entry.kind === 'prop'); }

  constructor(private panelService: PanelService) { }

  ngOnInit() {
    EventSystem.register(this).on('MODEL_CATALOG_UPDATED', () => { });
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
  }

  select(entry: ModelEntry) {
    this.onSelect?.(entry.id);
    this.panelService.close();
  }
}
