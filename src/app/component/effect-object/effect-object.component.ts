import { ChangeDetectionStrategy, ChangeDetectorRef, Component, HostListener, Input, OnDestroy, OnInit } from '@angular/core';

import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { EffectObject } from '@udonarium/effect-object';
import { GameCharacter } from '@udonarium/game-character';
import { EffectCatalog, EffectEntry } from '@udonarium/model/effect';
import { CELL, placeOf } from '@udonarium/model/effect-launch';
import { PresetSound, SoundEffect } from '@udonarium/sound-effect';
import { MovableOption } from 'directive/movable.directive';
import { ContextMenuSeparator, ContextMenuService } from 'service/context-menu.service';
import { PointerDeviceService } from 'service/pointer-device.service';

const SIZES = [0.5, 1, 1.5, 2, 3, 4, 6];
// 高さの選び方(px)。コマの背はおよそ1マス(50px)
const LIFTS: [string, number][] = [['地面', 0], ['腰(0.5マス)', 25], ['頭の上(1マス)', 50], ['頭の上より高く(1.5マス)', 75], ['2マス', 100], ['3マス', 150]];

// 盤面に置いたエフェクト。つかむ場所は置いたマスだけで、絵の上は素通りする(下の地形やコマを触れるように)。
// コマに付けたものは、そのコマに付いて動く。
@Component({
    selector: 'effect-object',
    templateUrl: './effect-object.component.html',
    styleUrls: ['./effect-object.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class EffectObjectComponent implements OnInit, OnDestroy {
  @Input() effect: EffectObject = null;

  movableOption: MovableOption = {};

  get entry(): EffectEntry { return EffectCatalog.instance.find(this.effect.effectIdentifier); }
  get isAttached(): boolean { return !!(this.effect.targetIdentifier || this.effect.targetName); }

  // 付いているコマ。保存すると id が変わるので、見つからなければ名前で探し直す
  get target(): GameCharacter {
    let object = ObjectStore.instance.get(this.effect.targetIdentifier);
    return object instanceof GameCharacter ? object : null;
  }

  get isTargetVisible(): boolean { return !!this.target && this.target.isVisibleOnTable; }

  get attachedStyle(): { [name: string]: string } {
    let place = placeOf(this.target);
    return { 'transform': `translate3d(${place.x}px, ${place.y}px, ${place.z}px)` };
  }

  get world(): { x: number, y: number, z: number } {
    let place = this.isAttached && this.target ? placeOf(this.target) : { x: this.effect.location.x, y: this.effect.location.y, z: this.effect.posZ };
    return { x: place.x + CELL / 2, y: place.y + CELL / 2, z: place.z };
  }

  constructor(
    private changeDetector: ChangeDetectorRef,
    private contextMenuService: ContextMenuService,
    private pointerDeviceService: PointerDeviceService,
  ) { }

  ngOnInit() {
    this.movableOption = { tabletopObject: this.effect, colideLayers: ['terrain'] };
    this.relink();
    EventSystem.register(this)
      .on('UPDATE_GAME_OBJECT', event => {
        if (event.data.identifier === this.effect.identifier || (this.isAttached && this.isRelated(event.data.identifier))) {
          this.relink();
          this.changeDetector.markForCheck();
        }
      })
      // コマが消えたら、付けたエフェクトも消す
      .on('DELETE_GAME_OBJECT', event => {
        if (this.effect.targetIdentifier && event.data.identifier === this.effect.targetIdentifier) this.effect.destroy();
      })
      .on('EFFECT_CATALOG_UPDATED', () => this.changeDetector.markForCheck());
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
  }

  private isRelated(identifier: string): boolean {
    return identifier === this.effect.targetIdentifier || ObjectStore.instance.get(identifier) instanceof GameCharacter;
  }

  // 付け先の id が見つからなければ(ルームを読み込んだあとなど)、名前で探し直して付け替える
  private relink() {
    if (!this.isAttached) return;
    let target = this.target;
    if (!target && this.effect.targetName) {
      target = ObjectStore.instance.getObjects(GameCharacter).find(character => character.name === this.effect.targetName) || null;
      if (target) this.effect.targetIdentifier = target.identifier;
    } else if (target && target.name !== this.effect.targetName) {
      this.effect.targetName = target.name;
    }
  }

  onMove() {
    SoundEffect.play(PresetSound.blockPick);
  }

  onMoved() {
    SoundEffect.play(PresetSound.blockPut);
  }

  @HostListener('contextmenu', ['$event'])
  onContextMenu(e: Event) {
    e.stopPropagation();
    e.preventDefault();
    if (!this.pointerDeviceService.isAllowedToOpenContextMenu) return;

    let position = this.pointerDeviceService.pointers[0];
    let entry = this.entry;
    this.contextMenuService.open(position, [
      { name: 'もう一度再生', action: () => { this.effect.startedAt = Date.now(); } },
      {
        name: '大きさ', action: null, subActions: SIZES.map(size => ({
          name: `${this.effect.size === size ? '◉' : '○'} ${size}マス`, action: () => { this.effect.size = size; }
        }))
      },
      {
        name: '高さ', action: null, subActions: LIFTS.map(([label, lift]) => ({
          name: `${Math.abs(this.effect.lift - lift) < 1 ? '◉' : '○'} ${label}`, action: () => { this.effect.lift = lift; }
        }))
      },
      ...(entry && entry.mode === 'floor' ? [{
        name: '向き', action: null, subActions: [0, 45, 90, 135, 180, 225, 270, 315].map(angle => ({
          name: `${this.effect.rotate % 360 === angle ? '◉' : '○'} ${angle}°`, action: () => { this.effect.rotate = angle; }
        }))
      }] : []),
      ...(this.isAttached ? [] : [ContextMenuSeparator, this.effect.isLocked
        ? { name: '固定解除', action: () => { this.effect.isLocked = false; SoundEffect.play(PresetSound.unlock); } }
        : { name: '固定する', action: () => { this.effect.isLocked = true; SoundEffect.play(PresetSound.lock); } }]),
      ContextMenuSeparator,
      { name: '消す', action: () => { this.effect.destroy(); SoundEffect.play(PresetSound.sweep); } },
    ], entry ? entry.label : 'エフェクト');
  }
}
