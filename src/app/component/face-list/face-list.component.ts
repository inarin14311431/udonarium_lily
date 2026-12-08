import { Component, NgZone, OnDestroy, OnInit } from '@angular/core';

import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { FaceWindowComponent } from 'component/face-window/face-window.component';
import { PanelService } from 'service/panel.service';
import { PointerDeviceService } from 'service/pointer-device.service';

// 盤面にいるVRMのキャラクターから、顔ウィンドウを開く一覧
@Component({
  selector: 'face-list',
  template: `
    <div *ngIf="!isEnabled">VRMの配信先が設定されていません。</div>
    <div *ngIf="isEnabled && !characters.length">盤面にVRMのキャラクターがいません。キャラクターシートの「VRMフィギュア」欄で割り当ててください。</div>
    <div class="item" *ngFor="let character of characters">
      <span>{{ character.name }}</span>
      <button type="button" (click)="open(character)">顔ウィンドウを開く</button>
    </div>
  `,
  styles: ['.item { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 3px 0; }'],
})
export class FaceListComponent implements OnInit, OnDestroy {
  constructor(
    private panelService: PanelService,
    private pointerDeviceService: PointerDeviceService,
    private ngZone: NgZone,
  ) { }

  get isEnabled(): boolean { return ModelCatalog.instance.isEnabled; }

  get characters(): GameCharacter[] {
    return ObjectStore.instance.getObjects<GameCharacter>(GameCharacter)
      .filter(character => character.modelIdentifier && character.location.name === 'table');
  }

  ngOnInit() {
    Promise.resolve().then(() => this.panelService.title = '顔ウィンドウ');
    EventSystem.register(this).on('UPDATE_GAME_OBJECT', () => this.ngZone.run(() => { }));
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
  }

  open(character: GameCharacter) {
    FaceWindowComponent.open(this.panelService, character, this.pointerDeviceService.pointers[0]);
  }
}
