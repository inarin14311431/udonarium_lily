import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';

import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { closesEyes, ExpressionGroup, ExpressionInfo, listExpressions, parseSelection, toggleExpression } from '@udonarium/model/face-expression';
import { FaceMotionSource, IdleMotion } from '@udonarium/model/face-motion';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { ModelRecord, ModelStore } from '@udonarium/model/model-store';
import { PanelOption, PanelService } from 'service/panel.service';

type FaceEngine = typeof import('@udonarium/model/face-engine');

const ZOOM_STORAGE = 'udonarium-face-zoom';
const BACKGROUND_STORAGE = 'udonarium-face-background';
const FRAME_MS = 1000 / 30;
const MAX_CANVAS = 1024;

// キャラクター1人分の顔ウィンドウ。開く・閉じる・大きさ・ズーム・背景は各自の画面だけの設定
@Component({
  selector: 'face-window',
  templateUrl: './face-window.component.html',
  styleUrls: ['./face-window.component.css'],
})
export class FaceWindowComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvasRef: ElementRef<HTMLCanvasElement>;

  characterIdentifier = '';
  zoom = Number(readStorage(ZOOM_STORAGE, '40'));
  background = readStorage(BACKGROUND_STORAGE, '');
  showExpressions = true;

  readonly groups: { group: ExpressionGroup, label: string }[] = [
    { group: 'face', label: '表情' }, { group: 'eye', label: '目' }, { group: 'brow', label: '眉' },
    { group: 'mouth', label: '口' }, { group: 'prop', label: '小物' },
  ];

  private static opened: Map<string, FaceWindowComponent> = new Map();
  private static windows: Set<FaceWindowComponent> = new Set();
  private static engine: FaceEngine = null;
  private static frame = 0;
  private static lastTime = 0;

  private modelId = '';
  private idle = new IdleMotion();
  private expressionCache: { record: ModelRecord, list: ExpressionInfo[] } = { record: null, list: [] };

  // 同じキャラクターの窓は1枚だけ。開き直すと今の位置に出る
  static open(panelService: PanelService, character: GameCharacter, position: { x: number, y: number }) {
    FaceWindowComponent.opened.get(character.identifier)?.panelService.close();
    let option: PanelOption = {
      title: `顔 - ${character.name}`,
      left: Math.max(110, Math.min(position.x, window.innerWidth - 340)),
      top: Math.max(10, Math.min(position.y - 230, window.innerHeight - 530)),
      width: 320, height: 520,
    };
    let component = panelService.open<FaceWindowComponent>(FaceWindowComponent, option);
    component.characterIdentifier = character.identifier;
    FaceWindowComponent.opened.set(character.identifier, component);
  }

  constructor(
    public panelService: PanelService,
    private host: ElementRef<HTMLElement>,
    private ngZone: NgZone,
  ) { }

  get character(): GameCharacter {
    return ObjectStore.instance.get<GameCharacter>(this.characterIdentifier);
  }

  private get record(): ModelRecord {
    return this.modelId ? ModelStore.instance.request(this.modelId, 'full') : null;
  }

  get status(): string {
    let character = this.character;
    if (!character) return 'このキャラクターは削除されました';
    if (!character.modelIdentifier) return 'VRMが割り当てられていません';
    let catalog = ModelCatalog.instance;
    if (!catalog.isEnabled) return 'VRMの配信先が設定されていません';
    if (catalog.state === 'locked') return `${catalog.message}(キャラクターシートのVRMフィギュア欄)`;
    let record = this.record;
    if (!record || record.state === 'ready') return '';
    return record.state === 'loading' ? `モデル読込中 ${record.progress}%` : record.message;
  }

  get expressions(): ExpressionInfo[] {
    let record = this.record;
    if (!record || record.state !== 'ready') return [];
    if (this.expressionCache.record !== record) {
      this.expressionCache = { record: record, list: listExpressions(record.model.vrm.expressionManager?.expressions || []) };
    }
    return this.expressionCache.list;
  }

  expressionsOf(group: ExpressionGroup): ExpressionInfo[] {
    return this.expressions.filter(info => info.group === group);
  }

  isSelected(name: string): boolean {
    return parseSelection(this.character?.faceExpression).includes(name);
  }

  select(name: string) {
    let character = this.character;
    character.faceExpression = toggleExpression(parseSelection(character.faceExpression), this.expressions, name).join(',');
  }

  clearExpression() {
    this.character.faceExpression = '';
  }

  setWeight(value: string) {
    this.character.faceExpressionWeight = Number(value);
  }

  saveSettings() {
    writeStorage(ZOOM_STORAGE, String(this.zoom));
    writeStorage(BACKGROUND_STORAGE, this.background);
  }

  ngOnInit() {
    // 状態や同期された表情が変わったら画面を更新する
    EventSystem.register(this)
      .on('MODEL_CATALOG_UPDATED', () => this.ngZone.run(() => { }))
      .on('MODEL_STATE_CHANGED', () => this.ngZone.run(() => { }))
      .on('UPDATE_GAME_OBJECT', event => {
        if (event.data.identifier === this.characterIdentifier) this.ngZone.run(() => { });
      });
  }

  ngAfterViewInit() {
    FaceWindowComponent.windows.add(this);
    if (!FaceWindowComponent.frame) {
      this.ngZone.runOutsideAngular(() => FaceWindowComponent.frame = requestAnimationFrame(FaceWindowComponent.tick));
    }
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    FaceWindowComponent.windows.delete(this);
    if (FaceWindowComponent.opened.get(this.characterIdentifier) === this) {
      FaceWindowComponent.opened.delete(this.characterIdentifier);
    }
    this.useModel('');
    if (!FaceWindowComponent.windows.size) {
      cancelAnimationFrame(FaceWindowComponent.frame);
      FaceWindowComponent.frame = 0;
      FaceWindowComponent.engine?.releaseFaceRenderer();
    }
  }

  private useModel(id: string) {
    if (id === this.modelId) return;
    if (this.modelId) ModelStore.instance.release(this.modelId);
    this.modelId = id;
    if (id) ModelStore.instance.retain(id);
  }

  // 全ウィンドウをまとめて約30fpsで描く。裏のタブでは requestAnimationFrame が止まる
  private static tick = (now: number) => {
    FaceWindowComponent.frame = requestAnimationFrame(FaceWindowComponent.tick);
    let delta = now - FaceWindowComponent.lastTime;
    if (delta < FRAME_MS - 2) return;
    FaceWindowComponent.lastTime = now;
    FaceWindowComponent.windows.forEach(window => window.draw(now / 1000, Math.min(delta / 1000, 0.1)));
  }

  private draw(time: number, delta: number) {
    let character = this.character;
    this.useModel(character && ModelCatalog.instance.isEnabled ? character.modelIdentifier : '');
    let record = this.record;

    let canvas = this.canvasRef.nativeElement;
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;
    // 最小化している間は描かない
    if (!width || !height || !this.host.nativeElement.offsetParent) return;
    let scale = Math.min(window.devicePixelRatio, MAX_CANVAS / Math.max(width, height));
    width = Math.round(width * scale);
    height = Math.round(height * scale);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    if (!record || record.state !== 'ready') {
      canvas.getContext('2d').clearRect(0, 0, width, height);
      return;
    }
    if (!FaceWindowComponent.engine) {
      import('@udonarium/model/face-engine').then(engine => FaceWindowComponent.engine = engine);
      return;
    }

    let selected = parseSelection(character.faceExpression);
    let weight = character.faceExpressionWeight / 100;
    let expressions: { [name: string]: number } = {};
    // 小物はオン・オフなので、強さの指定を受けない
    for (let name of selected) expressions[name] = this.expressions.some(info => info.name === name && info.group === 'prop') ? 1 : weight;
    let motion = FaceMotionSource.get(character.identifier) || this.idle.next(time, !closesEyes(selected));

    FaceWindowComponent.engine.renderFace(record.model, {
      time: time, delta: delta, expressions: expressions, motion: motion,
      zoom: this.zoom / 100, simulateHair: ModelStore.instance.userCount(this.modelId) === 1,
    }, canvas);
  }
}

function readStorage(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) ?? fallback;
  } catch (e) {
    return fallback;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch (e) {
    console.warn(e);
  }
}
