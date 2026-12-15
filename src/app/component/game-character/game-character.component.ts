import { animate, keyframes, style, transition, trigger } from '@angular/animations';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild
} from '@angular/core';
import { GameObject } from '@udonarium/core/synchronize-object/game-object';
import { ImageFile } from '@udonarium/core/file-storage/image-file';
import { ObjectNode } from '@udonarium/core/synchronize-object/object-node';
import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem, Network } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { PresetSound, SoundEffect } from '@udonarium/sound-effect';
import { computeFigureView, computeFootAnchor, FRAME_SCALE, tableView, billboardStyle, footprint, propPull } from '@udonarium/model/figure-view';
import { claimCharacter, isMyCharacter, ownerNameOf, releaseCharacter } from '@udonarium/model/face-owner';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { ModelRecord, ModelStore } from '@udonarium/model/model-store';
import { PieceMotion, Point } from '@udonarium/model/piece-motion';
import { VrmFigureComponent } from 'component/vrm-figure/vrm-figure.component';
import { ChatPaletteComponent } from 'component/chat-palette/chat-palette.component';
import { FaceWindowComponent } from 'component/face-window/face-window.component';
import { GameCharacterSheetComponent } from 'component/game-character-sheet/game-character-sheet.component';
import { InputHandler } from 'directive/input-handler';
import { MovableOption } from 'directive/movable.directive';
import { RotableOption } from 'directive/rotable.directive';
import { ContextMenuAction, ContextMenuSeparator, ContextMenuService } from 'service/context-menu.service';
import { EffectCatalog } from '@udonarium/model/effect';
import { attachedEffects, launchEffect, lifeChoices, placeOf } from '@udonarium/model/effect-launch';
import { PanelOption, PanelService } from 'service/panel.service';
import { PointerDeviceService } from 'service/pointer-device.service';
import { RemoteControllerComponent } from 'component/remote-controller/remote-controller.component';
import { GameCharacterBuffViewComponent } from 'component/game-character-buff-view/game-character-buff-view.component';

@Component({
    selector: 'game-character',
    templateUrl: './game-character.component.html',
    styleUrls: ['./game-character.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    animations: [
        trigger('bounceInOut', [
            transition('void => *', [
                animate('600ms ease', keyframes([
                    style({ transform: 'scale3d(0, 0, 0)', offset: 0 }),
                    style({ transform: 'scale3d(1.5, 1.5, 1.5)', offset: 0.5 }),
                    style({ transform: 'scale3d(0.75, 0.75, 0.75)', offset: 0.75 }),
                    style({ transform: 'scale3d(1.125, 1.125, 1.125)', offset: 0.875 }),
                    style({ transform: 'scale3d(1.0, 1.0, 1.0)', offset: 1.0 })
                ]))
            ]),
            transition('* => void', [
                animate(100, style({ transform: 'scale3d(0, 0, 0)' }))
            ])
        ])
    ],
    standalone: false
})
export class GameCharacterComponent implements OnInit, OnDestroy, AfterViewInit {
  @Input() gameCharacter: GameCharacter = null;
  @Input() is3D: boolean = false;
  @ViewChild('root') rootElementRef: ElementRef<HTMLElement>;
  @ViewChild(VrmFigureComponent) figureComponent: VrmFigureComponent;
  @ViewChild('billboard') billboardRef: ElementRef<HTMLElement>;
  @ViewChild('shadow') shadowRef: ElementRef<HTMLElement>;

  // フィギュアの歩き・走り。この画面だけの状態で、同期しない
  readonly motion = new PieceMotion();

  // 台座の位置が変わった(自分のドラッグも、他の人の移動も)
  onPiecePosition(position: Point) {
    this.motion.setTarget(position, this.gridSize, this.rotate, !this.isFigureReady || this.isProp); // 置物は歩かない
    if (this.motion.active) this.figureComponent?.wake();
    else if (this.isFigureReady) this.applyMotion();
  }

  // 毎フレームの更新は、変更検知を通さずに要素へ直接反映する
  readonly applyMotion = () => {
    let board = this.billboardRef?.nativeElement.style;
    if (board) {
      let style = this.figureStyle;
      for (let name of Object.keys(style)) board.setProperty(name, style[name]);
    }
    let shadow = this.shadowRef?.nativeElement.style;
    if (shadow) shadow.setProperty('transform', this.shadowTransform);
  }

  get shadowTransform(): string {
    let offset = this.motion.offset;
    let transform = `translate3d(${offset.x}px, ${offset.y}px, ${offset.z + 1}px)`;
    let prop = this.isFigureReady ? this.figure.model.prop : null;
    if (!prop) return transform;
    // 置物の影は、底面の広さと向きに合わせる(影の要素は台座の60%の大きさ)
    let unit = this.figureHeight / (this.size * this.gridSize * 0.6);
    let entry = ModelCatalog.instance.find(this.gameCharacter.modelIdentifier);
    let turn = (entry?.turn || 0) + (this.gameCharacter.modelFlip ? 180 : 0);
    let [x, y] = footprint(prop.width, prop.depth, turn);
    return `${transform} rotateZ(${this.rotate}deg) scale(${x * unit * 1.15}, ${y * unit * 1.15})`;
  }

  get isLock(): boolean { return this.gameCharacter.isLock; }
  set isLock(isLock: boolean) { this.gameCharacter.isLock = isLock; }

  get name(): string { return this.gameCharacter.name; }
  get size(): number { return this.adjustMinBounds(this.gameCharacter.size); }
  get altitude(): number { return this.gameCharacter.altitude; }
  set altitude(altitude: number) { this.gameCharacter.altitude = altitude; }
  get imageFile(): ImageFile { return this.gameCharacter.imageFile; }
  get rotate(): number { return this.gameCharacter.rotate; }
  set rotate(rotate: number) { this.gameCharacter.rotate = rotate; }
  get roll(): number { return this.gameCharacter.roll; }
  set roll(roll: number) { this.gameCharacter.roll = roll; }
  get isDropShadow(): boolean { return this.gameCharacter.isDropShadow; }
  set isDropShadow(isDropShadow: boolean) { this.gameCharacter.isDropShadow = isDropShadow; }
  get isAltitudeIndicate(): boolean { return this.gameCharacter.isAltitudeIndicate; }
  set isAltitudeIndicate(isAltitudeIndicate: boolean) { this.gameCharacter.isAltitudeIndicate = isAltitudeIndicate; }

  private foldingBuff: boolean = false;
  gridSize: number = 50;
  math = Math;

  viewRotateX = tableView.x;
  viewRotateY = tableView.y;
  viewRotateZ = tableView.z;

  get isProp(): boolean { return ModelCatalog.instance.isProp(this.gameCharacter.modelIdentifier); }

  // VRMフィギュアと置物。使わないコマは null
  get figure(): ModelRecord {
    let id = this.gameCharacter.modelIdentifier;
    return id && ModelCatalog.instance.isEnabled ? ModelStore.instance.request(id) : null;
  }
  get isFigureReady(): boolean { return this.figure?.state === 'ready'; }
  get figureHeight(): number {
    let entry = ModelCatalog.instance.find(this.gameCharacter.modelIdentifier);
    let squares = entry?.kind === 'prop' ? entry.height : 2; // 台座の大きさ1のときの高さ
    return this.size * this.gridSize * squares * this.gameCharacter.modelScale / 100;
  }
  // 名前やバフを載せる高さ。絵は足元の奥行きで描くので、立てた面の上の札は遠近の分だけ
  // 高く見える。画像のコマと同じく頭のすぐ上に来るように差し引く(1000 は perspective の距離)
  get figureLabelHeight(): number {
    let height = this.figureHeight;
    return height * 1000 / (1000 + height * Math.max(0, Math.cos(this.viewRotateX * Math.PI / 180)));
  }
  get figureStatus(): string {
    let figure = this.figure;
    if (!figure || figure.state === 'ready') return '';
    return figure.state === 'loading' ? `モデル読込中 ${figure.progress}%` : figure.message;
  }
  get figureStyle(): { [name: string]: string } {
    let height = this.figureHeight;
    let model = this.isFigureReady ? this.figure.model : null;
    let frame = model ? model.frame : FRAME_SCALE;
    let side = height * frame;
    let grid = this.size * this.gridSize;
    let facing = this.motion.active ? this.motion.heading : this.rotate;
    let offset = this.motion.offset; // 台座に追いつくまでの差
    let anchor = computeFootAnchor(computeFigureView(
      { x: this.viewRotateX, y: this.viewRotateY, z: this.viewRotateZ }, facing, this.roll), frame);
    // 傾き(roll)は画像のコマと同じく、台座の半マス上の点を中心にする
    let roll = this.roll * Math.PI / 180;
    let rotate = this.rotate * Math.PI / 180;
    let shift = -grid / 2 * Math.sin(roll);
    let foot = {
      x: shift * Math.cos(rotate),
      y: shift * Math.sin(rotate),
      z: this.altitude * this.gridSize + grid / 2 * (1 - Math.cos(roll)),
    };
    let pull = Math.min(0.2, Math.max(0.04, height / 1500));
    if (model?.prop) pull = propPull(height, model.prop.width, model.prop.depth);
    // 足元の盤面上の座標
    let location = this.motion.position || { ...this.gameCharacter.location, z: this.gameCharacter.posZ };
    let world = { x: location.x + grid / 2 + foot.x, y: location.y + grid / 2 + foot.y, z: location.z + foot.z };
    return billboardStyle({
      center: { x: grid / 2, y: grid / 2 }, foot: foot, offset: offset, world: world, anchor: anchor, side: side, pull: pull,
      view: { x: this.viewRotateX, y: this.viewRotateY, z: this.viewRotateZ },
    });
  }
  // フィギュアのコマは、横を向けても名前やバフが読めるように画面側へ向ける
  // (立てた面の中の rotateY は盤面の鉛直軸まわりと逆向きなので、正の値で打ち消す)
  get labelTransform(): string {
    return this.isFigureReady ? `rotateY(${this.viewRotateZ + this.rotate}deg)` : null;
  }

  movableOption: MovableOption = {};
  private input: InputHandler = null;

  rotableOption: RotableOption = {};

  private highlightTimer: NodeJS.Timer;
  private unhighlightTimer: NodeJS.Timer;

  get elevation(): number {
    return +((this.gameCharacter.posZ + (this.altitude * this.gridSize)) / this.gridSize).toFixed(1);
  }

  get chatBubbleAltitude(): number {
/*
    let cos =  Math.cos(this.roll * Math.PI / 180);
    let sin = Math.abs(Math.sin(this.roll * Math.PI / 180));
    if (cos < 0.5) cos = 0.5;
    if (sin < 0.5) sin = 0.5;
    const altitude1 = (this.characterImageHeight + (this.name != '' ? 24 : 0)) * cos + 4;
    const altitude2 = (this.characterImageWidth / 2) * sin + 4 + this.characterImageWidth / 2;
    let ret = altitude1 > altitude2 ? altitude1 : altitude2;
    this.gameCharacter.chatBubbleAltitude = ret;
*/
    let ret = 0;
    return ret;
  }

  constructor(
    private ngZone: NgZone,
    private contextMenuService: ContextMenuService,
    private elementRef: ElementRef<HTMLElement>,
    private panelService: PanelService,
    private changeDetector: ChangeDetectorRef,
    private pointerDeviceService: PointerDeviceService,
  ) { }

  ngOnInit() {
    EventSystem.register(this)
      .on('UPDATE_GAME_OBJECT', event => {
        let object = ObjectStore.instance.get(event.data.identifier);
        if (!this.gameCharacter || !object) return;
        if (this.gameCharacter === object || (object instanceof ObjectNode && this.gameCharacter.contains(object))) {
          this.changeDetector.markForCheck();
        }
      })
      .on('SYNCHRONIZE_FILE_LIST', event => {
        this.changeDetector.markForCheck();
      })
      .on('UPDATE_FILE_RESOURE', event => {
        this.changeDetector.markForCheck();
      })
      .on<object>('TABLE_VIEW_ROTATE', -1000, event => {
        this.ngZone.run(() => {
          this.viewRotateX = event.data['x'];
          this.viewRotateY = event.data['y'];
          this.viewRotateZ = event.data['z'];
          this.changeDetector.markForCheck();
        });
      })
      .on('MODEL_STATE_CHANGED', () => {
        if (this.gameCharacter?.modelIdentifier) this.changeDetector.markForCheck();
      })
      .on('MODEL_CATALOG_UPDATED', () => {
        if (this.gameCharacter?.modelIdentifier) this.changeDetector.markForCheck();
      })
      .on('CHK_TARGET_CHANGE', -1000, event => {
        let objct = ObjectStore.instance.get(event.data.identifier);
        if (objct == this.gameCharacter) {
          this.changeDetector.detectChanges();
        }
      })

      .on('HIGHTLIGHT_TABLETOP_OBJECT', event => {
        if (this.gameCharacter.identifier !== event.data.identifier) { return; }
        if (this.gameCharacter.location.name != "table") { return; }

        console.log(`recv focus event to ${this.gameCharacter.name}`);
        // アニメーション開始のタイマーが既にあってアニメーション開始前（ごくわずかな間）ならば何もしない
        if (this.highlightTimer != null) { return; }

        // アニメーション中であればアニメーションを初期化
        if (this.rootElementRef.nativeElement.classList.contains('focused')) {
          clearTimeout(this.unhighlightTimer);
          this.rootElementRef.nativeElement.classList.remove('focused');
        }

        // アニメーション開始処理タイマー
        this.highlightTimer = setTimeout(() => {
          this.highlightTimer = null;
          this.rootElementRef.nativeElement.classList.add('focused');
        }, 0);

        // アニメーション終了処理タイマー
        this.unhighlightTimer = setTimeout(() => {
          this.unhighlightTimer = null;
          this.rootElementRef.nativeElement.classList.remove('focused');
        }, 1010);
      });
    this.movableOption = {
      tabletopObject: this.gameCharacter,
      transformCssOffset: 'translateZ(1.0px)',
      colideLayers: ['terrain']
    };
    this.rotableOption = {
      tabletopObject: this.gameCharacter
    };
  }

  ngAfterViewInit() {
    this.ngZone.runOutsideAngular(() => {
      this.input = new InputHandler(this.elementRef.nativeElement);
    });
    this.input.onStart = this.onInputStart.bind(this);
  }

  ngOnDestroy() {
    this.input.destroy();
    EventSystem.unregister(this);
  }

  @HostListener('dragstart', ['$event'])
  onDragstart(e: any) {
    console.log('Dragstart Cancel !!!!');
    e.stopPropagation();
    e.preventDefault();
  }


  onInputStart(e: any) {
    this.input.cancel();

    // TODO:もっと良い方法考える
    if (this.isLock) {
      EventSystem.trigger('DRAG_LOCKED_OBJECT', {});
    }
  }


  // 持ち主の表示と、引き受ける・解除する操作
  private ownerMenu() {
    let character = this.gameCharacter;
    let mine = isMyCharacter(character);
    let name = ownerNameOf(character);
    let menu: { name: string, action: () => void }[] = [];
    if (character.ownerId) menu.push({ name: `持ち主: ${name}${mine ? '(自分)' : ''}`, action: () => { } });
    if (!mine) {
      menu.push({
        name: '自分のコマにする', action: () => {
          if (character.ownerId && !window.confirm(`このコマの持ち主は「${name}」です。自分のコマにしますか?`)) return;
          claimCharacter(character);
        }
      });
    }
    if (character.ownerId) {
      menu.push({
        name: '持ち主を解除する', action: () => {
          if (!mine && !window.confirm(`持ち主「${name}」を解除しますか?`)) return;
          releaseCharacter(character);
        }
      });
    }
    return menu;
  }

  @HostListener('contextmenu', ['$event'])
  onContextMenu(e: Event) {
    e.stopPropagation();
    e.preventDefault();

    if (!this.pointerDeviceService.isAllowedToOpenContextMenu) return;

    let position = this.pointerDeviceService.pointers[0];
    this.contextMenuService.open(position, [
      { 
        name: '高度設定', action: null, subActions: [
          {
            name: '高度を0にする', action: () => {
              if (this.altitude != 0) {
                this.altitude = 0;
                SoundEffect.play(PresetSound.sweep);
              }
            },
            altitudeHande: this.gameCharacter
          },
          (this.isAltitudeIndicate
            ? {
              name: '☑ 高度の表示', action: () => {
                this.isAltitudeIndicate = false;
                SoundEffect.play(PresetSound.sweep);
                EventSystem.trigger('UPDATE_INVENTORY', null);
              }
            } : {
              name: '☐ 高度の表示', action: () => {
                this.isAltitudeIndicate = true;
                SoundEffect.play(PresetSound.sweep);
                EventSystem.trigger('UPDATE_INVENTORY', null);
              }
            }),
          (this.isDropShadow
            ? {
              name: '☑ 影の表示', action: () => {
                this.isDropShadow = false;
                SoundEffect.play(PresetSound.sweep);
               EventSystem.trigger('UPDATE_INVENTORY', null);
               }
            } : {
              name: '☐ 影の表示', action: () => {
               this.isDropShadow = true;
                SoundEffect.play(PresetSound.sweep);
                EventSystem.trigger('UPDATE_INVENTORY', null);
              },
            })
        ]
      },
      ContextMenuSeparator,
      { name: '詳細を表示', action: () => { this.showDetail(this.gameCharacter); } },
      ...((this.gameCharacter.modelIdentifier || this.gameCharacter.faceIdentifier) && ModelCatalog.instance.isEnabled && !this.isProp
        ? [{ name: '顔ウィンドウを開く', action: () => { FaceWindowComponent.open(this.panelService, this.gameCharacter, position); } }]
        : []),
      ...(this.isProp ? [] : this.ownerMenu()),
      { name: 'チャットパレットを表示', action: () => { this.showChatPalette(this.gameCharacter) } },
      { name: 'リモコンを表示', action: () => { this.showRemoteController(this.gameCharacter) } },
      { name: 'バフ編集', action: () => { this.showBuffEdit(this.gameCharacter) } },
      ContextMenuSeparator,
      {
        name: '共有イベントリに移動', action: () => {
          this.gameCharacter.setLocation('common');
          SoundEffect.play(PresetSound.piecePut);
        }
      },
      {
        name: '個人イベントリに移動', action: () => {
          this.gameCharacter.setLocation(Network.peerId);
          SoundEffect.play(PresetSound.piecePut);
        }
      },
      {
        name: '墓場に移動', action: () => {
          this.gameCharacter.setLocation('graveyard');
          SoundEffect.play(PresetSound.sweep);
        }
      },
/*
      {
        name: '削除', action: () => {
          console.log("円柱_削除実行_キャラコマ");
          this.gameCharacter.setLocation('graveyard');
          this.deleteGameObject(this.gameCharacter);
          ObjectStore.instance.clearDeleteHistory();
        }
      },
*/
      ContextMenuSeparator,
      (this.isLock
        ? {
          name: '固定解除', action: () => {
            this.isLock = false;
            SoundEffect.play(PresetSound.unlock);
          }
        } : {
          name: '固定する', action: () => {
            this.isLock = true;
            SoundEffect.play(PresetSound.lock);
          }
        }),
      ...this.effectMenu(),
      ContextMenuSeparator,
      {
        name: 'コピーを作る', action: () => {
          let cloneObject = this.gameCharacter.clone();
          cloneObject.location.x += this.gridSize;
          cloneObject.location.y += this.gridSize;
          cloneObject.update();
          SoundEffect.play(PresetSound.piecePut);
        }
      },
    ], this.name);
  }

  // このコマのマスに出すエフェクト(「コマに付く」ものは付ける)
  private effectMenu(): ContextMenuAction[] {
    let entries = EffectCatalog.instance.entries;
    let attached = attachedEffects(this.gameCharacter);
    if (!entries.length && !attached.length) return [];
    return [ContextMenuSeparator, {
      name: 'エフェクト', action: null, subActions: [
        ...entries.map(entry => ({
          name: entry.label, action: null, subActions: lifeChoices(entry, life => { launchEffect(entry, placeOf(this.gameCharacter), this.gameCharacter, life); })
        })),
        ...(attached.length ? [ContextMenuSeparator, {
          name: 'コマに付けたエフェクトを外す', action: () => { attached.forEach(effect => effect.destroy()); }
        }] : []),
      ]
    }];
  }

  private deleteGameObject(gameObject: GameObject) {
    gameObject.destroy();
    this.changeDetector.markForCheck();
  }

  onMove() {
    SoundEffect.play(PresetSound.piecePick);
  }

  onMoved() {
    SoundEffect.play(PresetSound.piecePut);
  }

  checkKey(event) {
    //イベント処理
    let key_event = event || window.event;
    let key_shift = (key_event.shiftKey);
    let key_ctrl = (key_event.ctrlKey);
    let key_alt = (key_event.altKey);
    let key_meta = (key_event.metaKey);
    //キーに対応した処理
    
    if (key_shift) console.log("shiftキー");
    if (key_ctrl) console.log("ctrlキー");
    if (key_alt) {
      console.log("altキー");
      this.gameCharacter.targeted = this.gameCharacter.targeted ? false : true;
    }
    if (key_meta) console.log("metaキー");

    if (key_shift && key_alt) {
      console.log("shift+ALTキー");
      let objects = ObjectStore.instance.getObjects(GameCharacter);
      for (let object of objects) {
        object.targeted = false;
        EventSystem.trigger('CHK_TARGET_CHANGE', { identifier: object.identifier, className: object.aliasName });
      }
    }

    //出力
  }

  private adjustMinBounds(value: number, min: number = 0): number {
    return value < min ? min : value;
  }

  private showDetail(gameObject: GameCharacter) {
    let coordinate = this.pointerDeviceService.pointers[0];
    let title = 'キャラクターシート';
    if (gameObject.name.length) title += ' - ' + gameObject.name;
    let option: PanelOption = { title: title, left: coordinate.x - 400, top: coordinate.y - 300, width: 800, height: 600 };
    let component = this.panelService.open<GameCharacterSheetComponent>(GameCharacterSheetComponent, option);
    component.tabletopObject = gameObject;
  }

  private showChatPalette(gameObject: GameCharacter) {
    let coordinate = this.pointerDeviceService.pointers[0];
    let option: PanelOption = { left: coordinate.x - 250, top: coordinate.y - 175, width: 615, height: 350 };
    let component = this.panelService.open<ChatPaletteComponent>(ChatPaletteComponent, option);
    component.character = gameObject;
  }

  private showRemoteController(gameObject: GameCharacter) {
    let coordinate = this.pointerDeviceService.pointers[0];
    let option: PanelOption = { left: coordinate.x - 250, top: coordinate.y - 175, width: 700, height: 600 };
    let component = this.panelService.open<RemoteControllerComponent>(RemoteControllerComponent, option);
    component.character = gameObject;
  }

  private showBuffEdit(gameObject: GameCharacter) {
    let coordinate = this.pointerDeviceService.pointers[0];
    let option: PanelOption = { left: coordinate.x, top: coordinate.y, width: 420, height: 300 };
    option.title = gameObject.name + 'のバフ編集';
    let component = this.panelService.open<GameCharacterBuffViewComponent>(GameCharacterBuffViewComponent, option);
    component.character = gameObject;
  }

  private foldingBuffFlag(flag: boolean){
    console.log('private foldingBuffFlag');
    this.foldingBuff = flag;
  }

  get buffNum(): number{
    if ( this.gameCharacter.buffDataElement.children.length == 0){
      return 0;
    }
    return this.gameCharacter.buffDataElement.children[0].children.length;
  }
}
