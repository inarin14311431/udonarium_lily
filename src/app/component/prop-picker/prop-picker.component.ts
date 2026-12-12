import { Component, OnDestroy, OnInit } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { ModelCatalog, ModelEntry } from '@udonarium/model/model-catalog';
import { Terrain } from '@udonarium/terrain';
import { PanelService } from 'service/panel.service';

// 置物を選ぶ画面。terrain があればその地形の3Dモデルを変え、なければ onSelect に選んだ id を渡す
@Component({
  selector: 'prop-picker',
  template: `
    <model-selector *ngIf="terrain" [character]="terrain" [propsOnly]="true"></model-selector>
    <ng-container *ngIf="!terrain">
      <model-selector *ngIf="catalog.state !== 'ready'" [character]="blank" [propsOnly]="true"></model-selector>
      <ng-container *ngIf="catalog.state === 'ready'">
        <button type="button" *ngFor="let entry of props" (click)="select(entry)">{{ entry.name }}</button>
        <p *ngIf="!props.length">置物が登録されていません</p>
        <button type="button" class="reload" (click)="catalog.load()">一覧を更新</button>
        <model-selector *ngIf="catalog.guest" [character]="blank" [keyOnly]="true"></model-selector>
      </ng-container>
    </ng-container>
  `,
  styles: [`button { margin: 0 4px 4px 0; } .reload { display: block; font-size: 11px; }`],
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
