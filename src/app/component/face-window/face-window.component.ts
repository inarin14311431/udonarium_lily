import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';

import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { ActionCatalog, ActionEntry, ActionSource } from '@udonarium/model/action';
import { ActionLink } from '@udonarium/model/action-link';
import { FaceCamera } from '@udonarium/model/face-camera';
import {
  closesEyes, ExpressionGroup, ExpressionInfo, expressionLabel, ExpressionPreset, isPresetSelected,
  listExpressions, listPresets, parseSelection, toggleExpression, togglePreset
} from '@udonarium/model/face-expression';
import { FaceMotionSource, IdleMotion } from '@udonarium/model/face-motion';
import { canControlFace, isMyCharacter, ownerNameOf } from '@udonarium/model/face-owner';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { ModelRecord, ModelStore } from '@udonarium/model/model-store';
import { findPose, POSES, PoseSource } from '@udonarium/model/pose';
import { PoseLink } from '@udonarium/model/pose-link';
import { PanelOption, PanelService } from 'service/panel.service';

type FaceEngine = typeof import('@udonarium/model/face-engine');

const ZOOM_STORAGE = 'udonarium-face-zoom';
const BACKGROUND_STORAGE = 'udonarium-face-background';
const DETAIL_STORAGE = 'udonarium-face-detail';
const FRAME_MS = 1000 / 30;
const MAX_CANVAS = 1024;

// 顔ウィンドウ。1人1枚で、中で表示するキャラクターを切り替える。
// 開閉・大きさ・表示するキャラクター・ズーム・背景は各自の画面だけの設定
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
  showDetail = readStorage(DETAIL_STORAGE, '') === '1';
  readonly label = expressionLabel;
  showPreview = true;
  calibratedNote = '';
  readonly camera = FaceCamera.instance;
  readonly poses = POSES;
  currentPose = '';
  currentAction = '';

  readonly groups: { group: ExpressionGroup, label: string }[] = [
    { group: 'face', label: '表情' }, { group: 'eye', label: '目' }, { group: 'brow', label: '眉' },
    { group: 'mouth', label: '口' }, { group: 'prop', label: '小物' },
  ];

  private static current: FaceWindowComponent = null;
  private static engine: FaceEngine = null;
  private static frame = 0;
  private static lastTime = 0;

  private modelId = '';
  private idle = new IdleMotion();
  private expressionCache: { record: ModelRecord, list: ExpressionInfo[] } = { record: null, list: [] };

  // すでに開いていれば、その窓の表示を切り替える。最小化されているときは開き直す
  static open(panelService: PanelService, character: GameCharacter, position: { x: number, y: number }) {
    let current = FaceWindowComponent.current;
    if (current) {
      if (current.host.nativeElement.offsetParent) {
        if (character) current.show(character.identifier);
        return;
      }
      current.panelService.close();
    }
    let option: PanelOption = {
      left: Math.max(110, Math.min(position.x, window.innerWidth - 340)),
      top: Math.max(10, Math.min(position.y - 260, window.innerHeight - 610)),
      width: 320, height: Math.min(600, window.innerHeight - 20),
    };
    let component = panelService.open<FaceWindowComponent>(FaceWindowComponent, option);
    FaceWindowComponent.current = component;
    component.show((character || component.characters[0])?.identifier || '');
  }

  // 盤面にいるVRMのキャラクター
  get characters(): GameCharacter[] {
    return ObjectStore.instance.getObjects<GameCharacter>(GameCharacter)
      .filter(character => character.modelIdentifier && character.location.name === 'table'
        && !ModelCatalog.instance.isProp(character.modelIdentifier));
  }

  get isMine(): boolean { return isMyCharacter(this.character); }
  get canControl(): boolean { return canControlFace(this.character); }
  get ownerName(): string { return ownerNameOf(this.character); }
  // このウィンドウで表示しているキャラクターをカメラで動かしているか
  get isCameraOn(): boolean { return this.camera.state !== 'off' && this.camera.characterIdentifier === this.characterIdentifier; }

  toggleCamera() {
    this.calibratedNote = '';
    if (this.isCameraOn) this.camera.stop();
    else if (this.isMine) this.camera.start(this.characterIdentifier);
  }

  // 認識しているジェスチャーを、割り当て先の名前で見せる
  get gestureLabel(): string {
    let target = this.camera.gesture ? this.camera.gestureTarget(this.camera.gesture) : null;
    if (!target) return '';
    let label = findPose(target.id)?.label || ActionCatalog.instance.find(target.id.replace(/^action:/, ''))?.label;
    return label ? `✋${label}` : '';
  }

  get actions(): ActionEntry[] {
    return ActionCatalog.instance.availableFor(this.character?.modelIdentifier);
  }

  // もう一度押すとやめる
  toggleAction(id: string) {
    if (!this.canControl) return;
    ActionLink.send(this.characterIdentifier, ActionSource.current(this.characterIdentifier) === id ? '' : id);
  }

  // もう一度押すとやめる
  togglePose(id: string) {
    if (!this.canControl) return;
    PoseLink.send(this.characterIdentifier, PoseSource.current(this.characterIdentifier) === id ? '' : id);
  }

  calibrate() {
    this.calibratedNote = this.camera.calibrate() ? '基準の顔を登録しました' : '顔が映っていません';
  }

  show(identifier: string) {
    this.characterIdentifier = identifier;
    // 自分のキャラクターへの切り替えは連動先を移し、それ以外ならカメラを止める
    if (this.camera.state !== 'off') {
      if (isMyCharacter(this.character)) this.camera.moveTo(identifier);
      else this.camera.stop();
    }
    let name = this.character?.name;
    Promise.resolve().then(() => this.panelService.title = name ? `顔 - ${name}` : '顔ウィンドウ');
  }

  constructor(
    public panelService: PanelService,
    private host: ElementRef<HTMLElement>,
    private ngZone: NgZone,
  ) { }

  get character(): GameCharacter {
    let character = ObjectStore.instance.get<GameCharacter>(this.characterIdentifier);
    return character && ModelCatalog.instance.isProp(character.modelIdentifier) ? null : character; // 置物は対象外
  }

  private get record(): ModelRecord {
    return this.modelId ? ModelStore.instance.request(this.modelId, 'full') : null;
  }

  get status(): string {
    let character = this.character;
    if (!character) {
      if (ObjectStore.instance.get(this.characterIdentifier)) return '置物は顔ウィンドウに表示できません';
      return this.characterIdentifier ? 'このキャラクターは削除されました'
        : '盤面にVRMのキャラクターがいません。キャラクターシートの「VRMフィギュア」欄で割り当ててください';
    }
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
    if (!this.canControl) return;
    let character = this.character;
    character.faceExpression = toggleExpression(parseSelection(character.faceExpression), this.expressions, name).join(',');
  }

  get presets(): ExpressionPreset[] {
    return listPresets(this.expressions);
  }

  isPreset(preset: ExpressionPreset): boolean {
    return isPresetSelected(parseSelection(this.character?.faceExpression), this.expressions, preset);
  }

  selectPreset(preset: ExpressionPreset) {
    if (!this.canControl) return;
    let character = this.character;
    character.faceExpression = togglePreset(parseSelection(character.faceExpression), this.expressions, preset).join(',');
  }

  toggleDetail() {
    this.showDetail = !this.showDetail;
    writeStorage(DETAIL_STORAGE, this.showDetail ? '1' : '0');
  }

  clearExpression() {
    if (!this.canControl) return;
    this.character.faceExpression = '';
  }

  setWeight(value: string) {
    if (!this.canControl) return;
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
      .on('ACTION_CATALOG_UPDATED', () => this.ngZone.run(() => { }))
      .on('FACE_CAMERA_CHANGED', () => this.ngZone.run(() => { }))
      .on('MODEL_STATE_CHANGED', () => this.ngZone.run(() => { }))
      .on('UPDATE_GAME_OBJECT', event => {
        if (event.data.aliasName !== GameCharacter.aliasName) return;
        // 表示する相手がまだいなければ、最初に現れたキャラクターを表示する
        if (!this.characterIdentifier && this.characters.length) this.show(this.characters[0].identifier);
        this.ngZone.run(() => { });
      })
      .on('DELETE_GAME_OBJECT', () => this.ngZone.run(() => { }));
  }

  ngAfterViewInit() {
    this.ngZone.runOutsideAngular(() => FaceWindowComponent.frame = requestAnimationFrame(FaceWindowComponent.tick));
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    this.camera.stop();
    this.useModel('');
    cancelAnimationFrame(FaceWindowComponent.frame);
    FaceWindowComponent.current = null;
    FaceWindowComponent.engine?.releaseFaceRenderer();
  }

  private useModel(id: string) {
    if (id === this.modelId) return;
    if (this.modelId) ModelStore.instance.release(this.modelId);
    this.modelId = id;
    if (id) ModelStore.instance.retain(id);
  }

  // 約30fpsで描く。裏のタブでは requestAnimationFrame が止まる
  private static tick = (now: number) => {
    FaceWindowComponent.frame = requestAnimationFrame(FaceWindowComponent.tick);
    let delta = now - FaceWindowComponent.lastTime;
    if (delta < FRAME_MS - 2) return;
    FaceWindowComponent.lastTime = now;
    FaceWindowComponent.current?.draw(now / 1000, Math.min(delta / 1000, 0.1));
  }

  private draw(time: number, delta: number) {
    let character = this.character;
    this.useModel(character && ModelCatalog.instance.isEnabled ? character.modelIdentifier : '');
    let record = this.record;

    // 時間で戻ったポーズのボタン表示を合わせる
    let currentPose = PoseSource.current(this.characterIdentifier);
    if (currentPose !== this.currentPose) this.ngZone.run(() => this.currentPose = currentPose);
    let currentAction = ActionSource.current(this.characterIdentifier);
    if (currentAction !== this.currentAction) this.ngZone.run(() => this.currentAction = currentAction);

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
    let received = FaceMotionSource.get(character.identifier);
    let motion = received || this.idle.next(time, !closesEyes(selected));

    FaceWindowComponent.engine.renderFace(record.model, {
      time: time, delta: delta, expressions: expressions, motion: motion,
      zoom: this.zoom / 100, tracked: !!received, poses: PoseSource.layers(character.identifier),
      actions: ActionSource.layers(character.identifier),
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
