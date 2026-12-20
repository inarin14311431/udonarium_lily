import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';

import { ObjectStore } from '@udonarium/core/synchronize-object/object-store';
import { EventSystem } from '@udonarium/core/system';
import { GameCharacter } from '@udonarium/game-character';
import { ActionCatalog, ActionEntry, ActionSource } from '@udonarium/model/action';
import { ActionLink } from '@udonarium/model/action-link';
import { FaceCamera } from '@udonarium/model/face-camera';
import {
  closesEyes, ExpressionGroup, ExpressionInfo, expressionLabel, ExpressionPreset, isPresetSelected,
  listExpressions, listPresets, parseSelection, selectedPose, toggleExpression, togglePreset
} from '@udonarium/model/face-expression';
import { mixTracked } from '@udonarium/model/face-mix';
import { FaceMotionSource, IdleMotion, PoseBlend } from '@udonarium/model/face-motion';
import { canControlFace, isMyCharacter, ownerNameOf } from '@udonarium/model/face-owner';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { ModelRecord, ModelStore } from '@udonarium/model/model-store';
import { gesturesFor, HeadGesture, HeadGestures } from '@udonarium/model/head-gesture';
import { findPose, POSES, PoseSource } from '@udonarium/model/pose';
import { PoseLink } from '@udonarium/model/pose-link';
import { hasPuppetShape, puppetExpressions } from '@udonarium/model/puppet-expression';
import { PuppetRecord, PuppetStore } from '@udonarium/model/puppet-store';
import { PanelOption, PanelService } from 'service/panel.service';

type FaceEngine = typeof import('@udonarium/model/face-engine');

const ZOOM_STORAGE = 'udonarium-face-zoom';
const BACKGROUND_STORAGE = 'udonarium-face-background';
const DETAIL_STORAGE = 'udonarium-face-detail';
const FRAME_MS = 1000 / 30;
const MAX_CANVAS = 1024;

// 顔ウィンドウ。キャラクターごとに何枚でも開ける。窓の中で表示するキャラクターも切り替えられる。
// 開閉・大きさ・表示するキャラクター・ズーム・背景は各自の画面だけの設定
@Component({
    selector: 'face-window',
    templateUrl: './face-window.component.html',
    styleUrls: ['./face-window.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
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
  // 手のポーズのしぐさは、その絵がある 2Dの顔だけに出す
  get headGestures(): HeadGesture[] { return gesturesFor(this.character).filter(item => !item.hand || this.puppet?.renderer?.hasHand(item.hand(0).name)); }
  currentPose = '';
  currentAction = '';

  readonly groups: { group: ExpressionGroup, label: string }[] = [
    { group: 'face', label: '表情' }, { group: 'eye', label: '目' }, { group: 'brow', label: '眉' },
    { group: 'mouth', label: '口' }, { group: 'mark', label: '漫符' }, { group: 'prop', label: '小物' },
  ];

  private static windows: FaceWindowComponent[] = [];
  private static engine: FaceEngine = null;
  private static frame = 0;
  private static lastTime = 0;

  private modelId = '';
  private puppetId = '';
  private puppet: PuppetRecord = null; // 2Dの顔。髪の揺れなどを窓ごとに持つ
  private idle = new IdleMotion();
  private pose = new PoseBlend();
  private expressionCache: { record: ModelRecord, list: ExpressionInfo[] } = { record: null, list: [] };

  // キャラクターごとに1枚ずつ、何枚でも開ける(他の人のキャラクターも)。
  // すでにそのキャラクターの窓があれば増やさない。キャラクターの指定がなければ、まだ出していない人を開く
  static open(panelService: PanelService, character: GameCharacter, position: { x: number, y: number }) {
    let identifier = character?.identifier || '';
    if (identifier) {
      let existing = FaceWindowComponent.windows.find(item => item.characterIdentifier === identifier);
      if (existing) {
        if (existing.host.nativeElement.offsetParent) return;
        existing.panelService.close(); // 最小化されているときは開き直す
      }
    }
    // 何も表示していない窓があれば、それを使う
    let empty = FaceWindowComponent.windows.find(item => !item.characterIdentifier);
    if (empty) {
      if (identifier) empty.show(identifier);
      return;
    }
    if (!identifier && FaceWindowComponent.windows.length) {
      identifier = FaceWindowComponent.windows[0].characters.find(item => !FaceWindowComponent.isShown(item.identifier))?.identifier || '';
      if (!identifier) return;
    }

    // 重ならないように横に並べ、画面の端まで来たら少しずらして折り返す
    let index = FaceWindowComponent.windows.length;
    let columns = Math.max(1, Math.floor((window.innerWidth - 110) / 330));
    let row = Math.floor(index / columns);
    let left = Math.max(110, Math.min(position.x, window.innerWidth - 340));
    if (index) left = 110 + (index % columns) * 330 + row * 24;
    let option: PanelOption = {
      left: Math.min(left, window.innerWidth - 340),
      top: Math.max(10, Math.min(position.y - 260 + row * 40, window.innerHeight - 610)),
      width: 320, height: Math.min(600, window.innerHeight - 20),
    };
    let component = panelService.open<FaceWindowComponent>(FaceWindowComponent, option);
    component.show(identifier || component.characters[0]?.identifier || '');
  }

  private static isShown(identifier: string, except: FaceWindowComponent = null): boolean {
    return FaceWindowComponent.windows.some(item => item !== except && item.characterIdentifier === identifier);
  }

  // 盤面にいる、VRMか2Dの顔を持つキャラクター
  get characters(): GameCharacter[] {
    return ObjectStore.instance.getObjects<GameCharacter>(GameCharacter)
      .filter(character => character.location.name === 'table' && (character.faceIdentifier
        || (character.modelIdentifier && !ModelCatalog.instance.isProp(character.modelIdentifier))));
  }

  // 2Dの顔を出しているか(VRMより優先する)
  get isPuppet(): boolean { return !!this.character?.faceIdentifier; }
  // VRMのポーズやアクションが使えるか(2Dの顔だけのキャラクターでは使えない)
  get hasFigure(): boolean { return !!this.character?.modelIdentifier; }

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

  nod(id: string) {
    if (this.canControl) HeadGestures.send(this.characterIdentifier, id);
  }

  calibrate() {
    this.calibratedNote = this.camera.calibrate() ? '基準の顔を登録しました' : '顔が映っていません';
  }

  show(identifier: string) {
    let previous = this.characterIdentifier;
    this.characterIdentifier = identifier;
    // この窓でカメラを使っていた相手を別のキャラクターに変えたとき、自分のキャラクターなら連動先を移し、それ以外なら止める
    if (this.camera.state !== 'off' && previous && previous !== identifier
      && this.camera.characterIdentifier === previous && !FaceWindowComponent.isShown(previous, this)) {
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
  ) {
    FaceWindowComponent.windows.push(this);
  }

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
    if (!character.modelIdentifier && !character.faceIdentifier) return 'VRMも2Dの顔も割り当てられていません';
    let catalog = ModelCatalog.instance;
    if (!catalog.isEnabled) return 'VRMの配信先が設定されていません';
    if (catalog.state === 'locked') return `${catalog.message}(キャラクターシートのVRMフィギュア欄)`;
    if (character.faceIdentifier) {
      let puppet = this.puppet;
      if (!puppet || puppet.state === 'ready') return '';
      return puppet.state === 'loading' ? `2Dの顔を読込中 ${puppet.progress}%` : puppet.message;
    }
    let record = this.record;
    if (!record || record.state === 'ready') return '';
    return record.state === 'loading' ? `モデル読込中 ${record.progress}%` : record.message;
  }

  get expressions(): ExpressionInfo[] {
    if (this.isPuppet) return puppetExpressions(); // 2Dの顔は、パーツの変形で表情を作る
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
    if (!this.expressionWeight) character.faceExpressionWeight = 100; // 強さ0のまま選んでも効くように戻す
    character.faceExpression = toggleExpression(parseSelection(character.faceExpression), this.expressions, name).join(',');
  }

  get hasToon(): boolean { return this.presets.some(preset => preset.toon); }

  get presets(): ExpressionPreset[] {
    return listPresets(this.expressions);
  }

  isPreset(preset: ExpressionPreset): boolean {
    return isPresetSelected(parseSelection(this.character?.faceExpression), this.expressions, preset);
  }

  selectPreset(preset: ExpressionPreset) {
    if (!this.canControl) return;
    let character = this.character;
    if (!this.expressionWeight) character.faceExpressionWeight = 100;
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

  // 強さ。古いセーブデータでは値が無いことがあるので、その場合は最大(100)として扱う
  // (無いまま割ると NaN になり、表情が一切効かなくなる)
  get expressionWeight(): number {
    let weight = this.character?.faceExpressionWeight;
    return Number.isFinite(weight) ? Math.min(100, Math.max(0, weight)) : 100;
  }

  setWeight(value: string) {
    if (!this.canControl) return;
    let weight = Number(value);
    if (Number.isFinite(weight)) this.character.faceExpressionWeight = Math.min(100, Math.max(0, weight));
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
        if (!this.characterIdentifier) {
          let next = this.characters.find(item => !FaceWindowComponent.isShown(item.identifier));
          if (next) this.show(next.identifier);
        }
        this.ngZone.run(() => { });
      })
      .on('DELETE_GAME_OBJECT', () => this.ngZone.run(() => { }));
  }

  ngAfterViewInit() {
    if (FaceWindowComponent.frame) return; // 描画の繰り返しは全部の窓で1つ
    this.ngZone.runOutsideAngular(() => FaceWindowComponent.frame = requestAnimationFrame(FaceWindowComponent.tick));
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    FaceWindowComponent.windows = FaceWindowComponent.windows.filter(item => item !== this);
    if (this.camera.characterIdentifier === this.characterIdentifier && !FaceWindowComponent.isShown(this.characterIdentifier)) {
      this.camera.stop();
    }
    this.useModel('');
    this.usePuppet('');
    if (FaceWindowComponent.windows.length) return;
    this.camera.stop();
    cancelAnimationFrame(FaceWindowComponent.frame);
    FaceWindowComponent.frame = 0;
    FaceWindowComponent.engine?.releaseFaceRenderer();
  }

  private useModel(id: string) {
    if (id === this.modelId) return;
    if (this.modelId) ModelStore.instance.release(this.modelId);
    this.modelId = id;
    if (id) ModelStore.instance.retain(id);
  }

  private usePuppet(id: string) {
    if (id === this.puppetId && (this.puppet?.state !== 'waiting' || !id)) return;
    this.puppet?.renderer?.dispose();
    this.puppetId = id;
    this.puppet = id ? PuppetStore.instance.open(id) : null;
  }

  // 約30fpsで描く。裏のタブでは requestAnimationFrame が止まる
  private static tick = (now: number) => {
    FaceWindowComponent.frame = requestAnimationFrame(FaceWindowComponent.tick);
    let delta = now - FaceWindowComponent.lastTime;
    // 窓が多いときは描く回数を減らす
    if (delta < FRAME_MS * Math.max(1, Math.ceil(FaceWindowComponent.windows.length / 3)) - 2) return;
    FaceWindowComponent.lastTime = now;
    for (let item of FaceWindowComponent.windows) {
      try {
        item.draw(now / 1000, Math.min(delta / 1000, 0.1));
      } catch (e) {
        console.warn(e);
      }
    }
  }

  private draw(time: number, delta: number) {
    let character = this.character;
    let enabled = character && ModelCatalog.instance.isEnabled;
    this.usePuppet(enabled ? character.faceIdentifier : '');
    this.useModel(enabled && !character.faceIdentifier ? character.modelIdentifier : '');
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

    if (this.puppet) {
      let renderer = this.puppet.state === 'ready' ? this.puppet.renderer : null;
      if (!renderer) return canvas.getContext('2d').clearRect(0, 0, width, height);
      let selected = parseSelection(character.faceExpression);
      let weight = this.expressionWeight / 100;
      let manual: { [name: string]: number } = {};
      for (let name of selected) manual[name] = weight;
      let received = FaceMotionSource.get(character.identifier);
      let pose = received ? null : selectedPose(selected, this.expressions);
      let motion = this.pose.apply(HeadGestures.apply(character.identifier, received || this.idle.next(time, !closesEyes(selected), !!pose?.calm)), pose, delta, weight);
      // カメラで動かす間は、VRM と同じ規則で手動の表情を弱める
      if (received) {
        // happy_eye などの部品はボタンに出さないが、形としては使える。
        // 形のある名前だけを「ある」と答える(そうしないと blink_smile や shy が
        // 形のない blink_smile_eye / shy_eye などに分解されて消えてしまう)
        ({ manual, motion } = mixTracked(manual, motion,
          name => hasPuppetShape(name),
          () => ({ blink: true, mouth: true }), 0 < renderer.study.speechStyle));
      }
      renderer.draw(canvas, motion, { zoom: this.zoom / 100, time: time, delta: delta }, manual);
      return;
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
    let weight = this.expressionWeight / 100;
    let expressions: { [name: string]: number } = {};
    // 小物はオン・オフなので、強さの指定を受けない
    for (let name of selected) expressions[name] = this.expressions.some(info => info.name === name && info.group === 'prop') ? 1 : weight;
    let received = FaceMotionSource.get(character.identifier);
    let pose = received ? null : selectedPose(selected, this.expressions);
    let motion = this.pose.apply(HeadGestures.apply(character.identifier, received || this.idle.next(time, !closesEyes(selected), !!pose?.calm)), pose, delta, weight);

    FaceWindowComponent.engine.renderFace(record.model, {
      character: character.identifier, time: time, delta: delta, expressions: expressions, motion: motion,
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
