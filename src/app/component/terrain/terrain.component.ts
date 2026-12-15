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

import { ImageFile } from '@udonarium/core/file-storage/image-file';
import { ObjectNode } from '@udonarium/core/synchronize-object/object-node';
import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { PresetSound, SoundEffect } from '@udonarium/sound-effect';
import { SlopeDirection, Terrain, TerrainViewState } from '@udonarium/terrain';
import { GameCharacterSheetComponent } from 'component/game-character-sheet/game-character-sheet.component';
import { InputHandler } from 'directive/input-handler';
import { MovableOption } from 'directive/movable.directive';
import { RotableOption } from 'directive/rotable.directive';
import { ContextMenuSeparator, ContextMenuService } from 'service/context-menu.service';
import { CoordinateService } from 'service/coordinate.service';
import { ImageService } from 'service/image.service';
import { PanelOption, PanelService } from 'service/panel.service';
import { PointerDeviceService } from 'service/pointer-device.service';
import { TabletopActionService } from 'service/tabletop-action.service';

import { TabletopService } from 'service/tabletop.service';
import { GridLineRender } from 'component/game-table/grid-line-render'; // 注意別のコンポーネントフォルダにアクセスしてグリッドの描画を行っている
import { TableSelecter } from '@udonarium/table-selecter';
import { FilterType, GameTable, GridType } from '@udonarium/game-table';

import { Config } from '@udonarium/config';
import { billboardStyle, computePropProjection, footprint, PropProjection, tableView } from '@udonarium/model/figure-view';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import type { LoadedModel } from '@udonarium/model/model-engine';
import { ModelStore } from '@udonarium/model/model-store';
import { PropPickerComponent } from 'component/prop-picker/prop-picker.component';

@Component({
    selector: 'terrain',
    templateUrl: './terrain.component.html',
    styleUrls: ['./terrain.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})

export class TerrainComponent implements OnInit, OnDestroy, AfterViewInit{
  
  @Input() terrain: Terrain = null;
  @Input() is3D: boolean = false;
  @ViewChild('gridCanvas', { static: true }) gridCanvas: ElementRef<HTMLCanvasElement>;

  get tableSelecter(): TableSelecter { return this.tabletopService.tableSelecter; }
  get currentTable(): GameTable { return this.tabletopService.currentTable; }

  get name(): string { return this.terrain.name; }
  get mode(): TerrainViewState { return this.terrain.mode; }
  set mode(mode: TerrainViewState) { this.terrain.mode = mode; }

  get isLocked(): boolean { return this.terrain.isLocked; }
  set isLocked(isLocked: boolean) { this.terrain.isLocked = isLocked; }
  get hasWall(): boolean { return this.terrain.hasWall; }
  get hasFloor(): boolean { return this.terrain.hasFloor; }

  get wallImage(): ImageFile { return this.imageService.getSkeletonOr(this.terrain.wallImage); }
  get floorImage(): ImageFile { return this.imageService.getSkeletonOr(this.terrain.floorImage); }

  get height(): number { return this.adjustMinBounds(this.terrain.height); }
  get width(): number { return this.adjustMinBounds(this.terrain.width); }
  get depth(): number { return this.adjustMinBounds(this.terrain.depth); }
  get altitude(): number { return this.terrain.altitude; }
  set altitude(altitude: number) { this.terrain.altitude = altitude; }

  get isDropShadow(): boolean { return this.terrain.isDropShadow; }
  set isDropShadow(isDropShadow: boolean) { this.terrain.isDropShadow = isDropShadow; }

  get isSurfaceShading(): boolean { return this.terrain.isSurfaceShading; }
  set isSurfaceShading(isSurfaceShading: boolean) { this.terrain.isSurfaceShading = isSurfaceShading; }

  get isSlope(): boolean { return this.terrain.isSlope; }
  set isSlope(isSlope: boolean) {
    this.terrain.isSlope = isSlope;
    if (!isSlope) this.terrain.slopeDirection = SlopeDirection.NONE;
  }

  get slopeDirection(): number {
    if (!this.terrain.isSlope) return SlopeDirection.NONE;
    if (this.terrain.isSlope && this.terrain.slopeDirection === SlopeDirection.NONE) return SlopeDirection.BOTTOM;
    return this.terrain.slopeDirection;
  }
  set slopeDirection(slopeDirection: number) {
    this.terrain.isSlope = (slopeDirection != SlopeDirection.NONE);
    this.terrain.slopeDirection = slopeDirection;
  }

  get isAltitudeIndicate(): boolean { return this.terrain.isAltitudeIndicate; }
  set isAltitudeIndicate(isAltitudeIndicate: boolean) { this.terrain.isAltitudeIndicate = isAltitudeIndicate; }

  get isVisibleFloor(): boolean { return 0 < this.width * this.depth; }
  get isVisibleWallTopBottom(): boolean { return 0 < this.width * this.height; }
  get isVisibleWallLeftRight(): boolean { return 0 < this.depth * this.height; }

  get roomGridDispAlways(): boolean { 
    let conf = ObjectStore.instance.get<Config>('Config');
    return conf? conf.roomGridDispAlways : false ;
  }

  set roomGridDispAlways(disp: boolean){
    let conf = ObjectStore.instance.get<Config>('Config');
    if(conf) conf.roomGridDispAlways = disp;
  }

  gridSize: number = 50;

  get isWallExist(): boolean {
    return this.hasWall && this.wallImage && this.wallImage.url && this.wallImage.url.length > 0;
  }

  get terreinAltitude(): number {
    let ret = this.altitude;
    if (this.altitude < 0 || (!this.isSlope && !this.isWallExist)) ret += this.height;
    return ret;
  }

  // 地形に載せた置物。読み込めていないあいだは null(普通の地形を表示する)
  get prop(): LoadedModel {
    let id = this.terrain.modelIdentifier;
    if (!id || !ModelCatalog.instance.isEnabled) return null;
    let record = ModelStore.instance.request(id);
    return record.state === 'ready' && record.model.prop ? record.model : null;
  }

  // 底面が地形の幅×奥行きに収まる高さ(px)。地形の「高さ」には合わせない
  get propHeight(): number {
    let [width, depth] = this.propFootprint;
    return this.gridSize * Math.min(this.width / width, this.depth / depth);
  }

  private get propFootprint(): [number, number] {
    let shape = this.prop.prop;
    return footprint(shape.width, shape.depth, ModelCatalog.instance.find(this.terrain.modelIdentifier)?.turn || 0);
  }

  // つかんで動かしている間の位置(まだ地形の location には書かれていない)。引き寄せの基準を実際の位置に合わせる
  private livePosition: { x: number, y: number, z: number } | null = null;

  onPiecePosition(position: { x: number, y: number, z: number }) {
    this.livePosition = position;
    // 変更検知は間引かれるので、動いている間はこの地形だけ直接更新する(板の位置と絵の両方)
    if (this.prop) this.changeDetector.detectChanges();
  }

  private get propWorld(): { x: number, y: number, z: number } {
    let live = this.livePosition ?? { x: this.terrain.location.x, y: this.terrain.location.y, z: this.terrain.posZ };
    return {
      x: live.x + this.width * this.gridSize / 2,
      y: live.y + this.depth * this.gridSize / 2,
      z: live.z + this.altitude * this.gridSize,
    };
  }

  // 置物は盤面の視点そのものから描く。視点・位置・向きが変わったときだけ計算し直す
  private projectionKey = '';
  private projectionValue: PropProjection = null;

  get propProjection(): PropProjection {
    let shape = this.prop.prop;
    let turn = (ModelCatalog.instance.find(this.terrain.modelIdentifier)?.turn || 0) % 360;
    let view = { x: this.viewRotateX, y: this.viewRotateY, z: this.viewRotateZ };
    let world = this.propWorld;
    let key = [view.x, view.y, view.z, this.terrain.rotate, turn, tableView.eye.x, tableView.eye.y, tableView.eye.z,
      world.x, world.y, world.z, this.propHeight, this.terrain.modelIdentifier].join();
    if (key !== this.projectionKey) {
      this.projectionKey = key;
      this.projectionValue = computePropProjection(view, this.terrain.rotate, turn, tableView.eye, world, this.propHeight, shape);
    }
    return this.projectionValue;
  }

  get propStyle(): { [name: string]: string } {
    let projection = this.propProjection;
    let height = this.propHeight;
    let [width, tall] = [projection.width * height, projection.height * height];
    let center = { x: this.width * this.gridSize / 2, y: this.depth * this.gridSize / 2 };
    let style = billboardStyle({
      center: center, foot: { x: 0, y: 0, z: this.altitude * this.gridSize }, offset: { x: 0, y: 0, z: 0 },
      world: this.propWorld, anchor: { x: 0, y: 0 }, side: 0, pull: projection.pull,
      view: { x: this.viewRotateX, y: this.viewRotateY, z: this.viewRotateZ },
    });
    // 板は正方形ではないので、足元(原点)の位置を基準に大きさを入れ直す
    let [left, top] = [-projection.left * height, projection.top * height];
    style['left'] = (center.x - left) + 'px';
    style['top'] = (center.y - top) + 'px';
    style['width'] = width + 'px';
    style['height'] = tall + 'px';
    style['transform-origin'] = `${left}px ${top}px`;
    return style;
  }

  // 置物の絵は触れない(つかむのは、地形の幅×奥行きの床だけ)。
  // 立てた板が当たり判定になると、ドラッグ中の高さの計算がその板に当たって、とても高くなる。
  get propShadowStyle(): { [name: string]: string } {
    let shape = this.prop.prop;
    let [width, depth] = [shape.width * this.propHeight * 1.15, shape.depth * this.propHeight * 1.15];
    [width, depth] = footprint(width, depth, ModelCatalog.instance.find(this.terrain.modelIdentifier)?.turn || 0);
    return {
      'left': (this.width * this.gridSize - width) / 2 + 'px', 'top': (this.depth * this.gridSize - depth) / 2 + 'px',
      'width': width + 'px', 'height': depth + 'px',
      'transform': `translateZ(1px) rotateZ(${this.terrain.rotate}deg)`,
    };
  }

  private openPropPicker() {
    let position = this.pointerDeviceService.pointers[0];
    let option: PanelOption = { title: '3Dモデル - ' + this.name, left: position.x - 200, top: position.y - 100, width: 420, height: 140 };
    this.panelService.open<PropPickerComponent>(PropPickerComponent, option).terrain = this.terrain;
  }

  movableOption: MovableOption = {};
  rotableOption: RotableOption = {};

  math = Math;
  slopeDirectionState = SlopeDirection;

  private input: InputHandler = null;

  constructor(
    private ngZone: NgZone,
    private imageService: ImageService,
    private tabletopActionService: TabletopActionService,
    private contextMenuService: ContextMenuService,
    private elementRef: ElementRef<HTMLElement>,
    private panelService: PanelService,
    private changeDetector: ChangeDetectorRef,
    private pointerDeviceService: PointerDeviceService,
    private coordinateService: CoordinateService,

    private tabletopService: TabletopService,
  ) { }

  viewRotateX = tableView.x;
  viewRotateY = tableView.y;
  viewRotateZ = tableView.z;

  ngOnInit() {
    EventSystem.register(this)
      .on('UPDATE_GAME_OBJECT', event => {
        let object = ObjectStore.instance.get(event.data.identifier);
        if (!this.terrain || !object) return;
        if (this.terrain === object || (object instanceof ObjectNode && this.terrain.contains(object))) {
          this.changeDetector.markForCheck();
        }
        if (event.data.identifier !== this.currentTable.identifier 
         && event.data.identifier !== this.tableSelecter.identifier
         && event.data.identifier !== this.terrain.identifier) return;
        this.setGameTableGrid(this.width, this.depth, this.gridSize, this.currentTable.gridType, this.currentTable.gridColor);
      })
      .on('DISP_TERRAIN_GRID', event => {
        let opacity: number = 0.0;
        if (this.terrain.isGrid){
          opacity = 1.0;
        }
        this.gridCanvas.nativeElement.style.opacity = opacity + '';
      })
      .on('DISP_TERRAIN_GRID_END', event => {
        let opacity: number = 0.0;
        if (this.terrain.isGrid){
          if (this.roomGridDispAlways){
            opacity = 1.0;
          }
          if (this.tableSelecter.gridShow){
            opacity = 1.0;
          }
        }
        this.gridCanvas.nativeElement.style.opacity = opacity + '';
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
      .on('TABLE_EYE_MOVED', -1000, () => { if (this.prop) this.changeDetector.detectChanges(); })
      .on('MODEL_STATE_CHANGED', () => { if (this.terrain?.modelIdentifier) this.changeDetector.markForCheck(); })
      .on('MODEL_CATALOG_UPDATED', () => { if (this.terrain?.modelIdentifier) this.changeDetector.markForCheck(); });
    this.movableOption = {
      tabletopObject: this.terrain,
      colideLayers: ['terrain']
    };
    this.rotableOption = {
      tabletopObject: this.terrain
    };
  }

  ngAfterViewInit() {
    this.ngZone.runOutsideAngular(() => {
      this.input = new InputHandler(this.elementRef.nativeElement);
    });
    this.input.onStart = this.onInputStart.bind(this);
    this.setGameTableGrid(this.width, this.depth, this.gridSize, this.currentTable.gridType, this.currentTable.gridColor);
  }

  ngOnDestroy() {
    this.input.destroy();
    EventSystem.unregister(this);
  }

  @HostListener('dragstart', ['$event'])
  onDragstart(e) {
    e.stopPropagation();
    e.preventDefault();
  }

  onInputStart(e: any) {
    this.input.cancel();

    // TODO:もっと良い方法考える
    if (this.isLocked) {
      EventSystem.trigger('DRAG_LOCKED_OBJECT', {});
    }
  }

  @HostListener('contextmenu', ['$event'])
  onContextMenu(e: Event) {
    e.stopPropagation();
    e.preventDefault();

    if (!this.pointerDeviceService.isAllowedToOpenContextMenu) return;

    let menuPosition = this.pointerDeviceService.pointers[0];
    let objectPosition = this.coordinateService.calcTabletopLocalCoordinate();
    this.contextMenuService.open(menuPosition, [
      {
        name: '高度設定', action: null, subActions: [
          {
            name: '高度を0にする', action: () => {
              if (this.altitude != 0) {
                this.altitude = 0;
                SoundEffect.play(PresetSound.sweep);
              }
            },
            altitudeHande: this.terrain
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
      (this.isLocked
        ? {
          name: '固定解除', action: () => {
            this.isLocked = false;
            SoundEffect.play(PresetSound.unlock);
          }
        } : {
          name: '固定する', action: () => {
            this.isLocked = true;
            SoundEffect.play(PresetSound.lock);
          }
        }),
      ContextMenuSeparator,
      { name: '傾斜', action: null, subActions: [
        {
          name: `${ this.slopeDirection == SlopeDirection.NONE ? '◉' : '○' } なし`, action: () => {
            this.slopeDirection = SlopeDirection.NONE;
          }
        },
        ContextMenuSeparator,
        {
          name: `${ this.slopeDirection == SlopeDirection.TOP ? '◉' : '○' } 上（北）`, action: () => {
            this.slopeDirection = SlopeDirection.TOP;
          }
        },
        {
          name: `${ this.slopeDirection == SlopeDirection.BOTTOM ? '◉' : '○' } 下（南）`, action: () => {
            this.slopeDirection = SlopeDirection.BOTTOM;
          }
        },
        {
          name: `${ this.slopeDirection == SlopeDirection.LEFT ? '◉' : '○' } 左（西）`, action: () => {
            this.slopeDirection = SlopeDirection.LEFT;
          }
        },
        {
          name: `${ this.slopeDirection == SlopeDirection.RIGHT ? '◉' : '○' } 右（東）`, action: () => {
            this.slopeDirection = SlopeDirection.RIGHT;
          }
        }
      ]},
      (this.hasWall
        ? {
          name: '壁を非表示', action: () => {
            this.mode = TerrainViewState.FLOOR;
            if (this.depth * this.width === 0) {
              this.terrain.width = this.width <= 0 ? 1 : this.width;
              this.terrain.depth = this.depth <= 0 ? 1 : this.depth;
            }
          }
        } : {
          name: '壁を表示', action: () => {
            this.mode = TerrainViewState.ALL;
          }
        }),
        (this.isSurfaceShading
          ? {
            name: '壁に陰影を付けない', action: () => {
              this.isSurfaceShading = false;
              SoundEffect.play(PresetSound.sweep);
            }
          } : {
            name: '壁に陰影を付ける', action: () => {
              this.isSurfaceShading = true;
              SoundEffect.play(PresetSound.sweep);
            }
          }),
        (this.isDropShadow
          ? {
            name: '影を非表示', action: () => {
              this.isDropShadow = false;
              SoundEffect.play(PresetSound.sweep);
            }
          } : {
            name: '影を表示', action: () => {
              this.isDropShadow = true;
              SoundEffect.play(PresetSound.sweep);
            }
          }),
      ContextMenuSeparator,
      ...(ModelCatalog.instance.isEnabled ? [{ name: '3Dモデルを設定', action: () => this.openPropPicker() }] : []),
      ...(this.terrain.modelIdentifier ? [{ name: '3Dモデルを外す', action: () => { this.terrain.modelIdentifier = ''; } }] : []),
      { name: '地形設定を編集', action: () => { this.showDetail(this.terrain); } },
      {
        name: 'コピーを作る', action: () => {
          let cloneObject = this.terrain.clone();
          cloneObject.location.x += this.gridSize;
          cloneObject.location.y += this.gridSize;
          cloneObject.isLocked = false;
          if (this.terrain.parent) this.terrain.parent.appendChild(cloneObject);
          SoundEffect.play(PresetSound.blockPut);
        }
      },
      {
        name: '削除する', action: () => {
          this.terrain.destroy();
          SoundEffect.play(PresetSound.sweep);
        }
      },
      ContextMenuSeparator,
      { name: 'オブジェクト作成', action: null, subActions: this.tabletopActionService.makeDefaultContextMenuActions(objectPosition) }
    ], this.name);
  }

  onMove() {
    SoundEffect.play(PresetSound.blockPick);
  }

  onMoved() {
    SoundEffect.play(PresetSound.blockPut);
  }

  get floorModCss() {
    let ret = '';
    let tmp = 0;
    switch (this.slopeDirection) {
      case SlopeDirection.TOP:
        tmp = Math.atan(this.height / this.depth);
        ret = ' rotateX(' + tmp + 'rad) scaleY(' + (1 / Math.cos(tmp)) + ')';
        break;
      case SlopeDirection.BOTTOM:
        tmp = Math.atan(this.height / this.depth);
        ret = ' rotateX(' + -tmp + 'rad) scaleY(' + (1 / Math.cos(tmp)) + ')';
        break;
      case SlopeDirection.LEFT:
        tmp = Math.atan(this.height / this.width);
        ret = ' rotateY(' + -tmp + 'rad) scaleX(' + (1 / Math.cos(tmp)) + ')';
        break;
      case SlopeDirection.RIGHT:
        tmp = Math.atan(this.height / this.width);
        ret = ' rotateY(' + tmp + 'rad) scaleX(' + (1 / Math.cos(tmp)) + ')';
        break;
    }
    return ret;
  }

  get floorBrightness() {
    let ret = 1.0;
    if (!this.isSurfaceShading) return ret;
    switch (this.slopeDirection) {
      case SlopeDirection.TOP:
        ret = 0.4;
        break;
      case SlopeDirection.BOTTOM:
        ret = 1.0;
        break;
      case SlopeDirection.LEFT:
        ret = 0.6;
        break;
      case SlopeDirection.RIGHT:
        ret = 0.9;
        break;
    }
    return ret;
  }

  private adjustMinBounds(value: number, min: number = 0): number {
    return value < min ? min : value;
  }

  private showDetail(gameObject: Terrain) {
    EventSystem.trigger('SELECT_TABLETOP_OBJECT', { identifier: gameObject.identifier, className: gameObject.aliasName });
    let coordinate = this.pointerDeviceService.pointers[0];
    let title = '地形設定';
    if (gameObject.name.length) title += ' - ' + gameObject.name;
    let option: PanelOption = { title: title, left: coordinate.x - 250, top: coordinate.y - 150, width: 600, height: 300 };
    let component = this.panelService.open<GameCharacterSheetComponent>(GameCharacterSheetComponent, option);
    component.tabletopObject = gameObject;
  }

  private setGameTableGrid(width: number, height: number, gridSize: number = 50, gridType: GridType = GridType.SQUARE, gridColor: string = '#000000e6') {

    let render = new GridLineRender(this.gridCanvas.nativeElement);
    
    let leftPx = this.terrain.location.x - ( width / 2 );
    let topPx = this.terrain.location.y - ( height / 2 );
    
    render.render(width, height, gridSize, gridType, gridColor, true, topPx, leftPx);
    let opacity: number = 0.0;
    setTimeout(() => { // 他PL操作で表示条件変更時、情報更新されてからUpdate処理をするため
      if (this.terrain.isGrid){
        if (this.roomGridDispAlways){
          opacity = 1.0;
        }
        if (this.tableSelecter.gridShow){
          opacity = 1.0;
        }
      }
      this.gridCanvas.nativeElement.style.opacity = opacity + '';
    },0);
  }

}
