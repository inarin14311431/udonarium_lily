// 自分のカメラで自分のキャラクターを動かす。映像はこのブラウザの中だけで使い、数値だけを送る。
import { ObjectStore } from '../core/synchronize-object/object-store';
import { EventSystem } from '../core/system';
import type { GameCharacter } from '../game-character';
import { ActionCatalog } from './action';
import { ActionLink } from './action-link';
import { FaceLink } from './face-link';
import { FaceMotion } from './face-motion';
import { isMyCharacter } from './face-owner';
import type { FaceTracker } from './face-tracker';
import { FaceReading, smoothMotion, toFaceMotion } from './face-tracking-map';
import type { GestureTracker } from './gesture-tracker';
import { gesturePose, GestureTarget, GestureTrigger, PoseSource } from './pose';
import { PoseLink } from './pose-link';

const DEVICE_STORAGE = 'udonarium-face-camera';
const GESTURE_STORAGE = 'udonarium-face-gesture';
const GESTURE_MS = 1000 / 10; // 手の読み取りは1秒に10回
const ACTION_PREFIX = 'action:';
const BASELINE_STORAGE = 'udonarium-face-baseline';
// 1秒に15回読み取って、そのつど送る。読み取りは重いので、これより増やさない
const DETECT_MS = 1000 / 15;

export type CameraState = 'off' | 'starting' | 'on';

export class FaceCamera {
  private static _instance: FaceCamera;
  static get instance(): FaceCamera {
    if (!FaceCamera._instance) FaceCamera._instance = new FaceCamera();
    return FaceCamera._instance;
  }

  state: CameraState = 'off';
  message = '';
  characterIdentifier = '';
  stream: MediaStream = null;
  devices: MediaDeviceInfo[] = [];
  deviceId = read(DEVICE_STORAGE);
  hasFace = false;
  tracker: FaceTracker = null;
  // 手のジェスチャーでポーズを出す(顔の連動とは別にオン・オフする)
  useGesture = read(GESTURE_STORAGE) === '1';
  gesture = ''; // いま見えているジェスチャー
  gestureTracker: GestureTracker = null;

  private trigger = new GestureTrigger(gesture => this.gestureTarget(gesture));
  private gesturePose = ''; // ジェスチャーで出したポーズ
  private gestureAt = 0;
  private gestureLoading = false;
  private video: HTMLVideoElement = null;
  private reading: FaceReading = null;
  private baseline: FaceReading = parse(read(BASELINE_STORAGE));
  private motion: FaceMotion = null;
  private generation = 0; // 開始の途中で停止されたことを見分ける
  private frame = 0;
  private detectedAt = 0;

  get isCalibrated(): boolean { return !!this.baseline; }

  async start(characterIdentifier: string) {
    this.stop();
    let generation = ++this.generation;
    this.characterIdentifier = characterIdentifier;
    this.setState('starting', 'カメラを準備しています');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('このブラウザではカメラを使えません');
      let stream = await this.openCamera();
      if (generation !== this.generation) return stop(stream);
      this.stream = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (this.stream === stream) this.stop('カメラが切断されました');
      });
      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.srcObject = stream;
      await this.video.play();
      await this.refreshDevices();

      this.setState('starting', '顔認識を読み込んでいます');
      let engine = await import('./face-tracker');
      let tracker = await engine.createFaceTracker();
      if (generation !== this.generation) return tracker.close();
      this.tracker = tracker;
      this.setState('on', '');
      this.frame = requestAnimationFrame(this.tick);
      if (this.useGesture) this.loadGesture();
    } catch (e) {
      if (generation !== this.generation) return;
      console.warn(e);
      this.stop(e?.name === 'NotAllowedError' ? 'カメラの使用が許可されていません'
        : e?.name === 'NotFoundError' ? 'カメラが見つかりません'
          : `カメラを開始できません: ${e?.message || e}`);
    }
  }

  stop(message: string = '') {
    this.generation++;
    cancelAnimationFrame(this.frame);
    this.closeGesture();
    if (this.stream) stop(this.stream);
    this.tracker?.close();
    this.stream = null;
    this.tracker = null;
    this.video = null;
    this.motion = null;
    this.reading = null;
    this.hasFace = false;
    this.setState('off', message);
  }

  setGesture(use: boolean) {
    this.useGesture = use;
    write(GESTURE_STORAGE, use ? '1' : '0');
    if (!use) this.closeGesture();
    else if (this.state === 'on') this.loadGesture();
  }

  // 連動先を移すときは、出していたポーズを止めてから移す
  moveTo(characterIdentifier: string) {
    if (characterIdentifier === this.characterIdentifier) return;
    this.endGesturePose();
    this.characterIdentifier = characterIdentifier;
  }

  // そのモデルで使えるアクションに割り当てがあれば、ポーズより優先する
  gestureTarget(gesture: string): GestureTarget {
    let modelId = ObjectStore.instance.get<GameCharacter>(this.characterIdentifier)?.modelIdentifier;
    let action = ActionCatalog.instance.availableFor(modelId).find(entry => entry.gesture === gesture);
    return action ? { id: ACTION_PREFIX + action.id, held: false } : gesturePose(gesture);
  }

  private async loadGesture() {
    if (this.gestureTracker || this.gestureLoading) return;
    let generation = this.generation;
    this.gestureLoading = true;
    try {
      let engine = await import('./gesture-tracker');
      let tracker = await engine.createGestureTracker();
      if (generation !== this.generation || !this.useGesture) tracker.close();
      else this.gestureTracker = tracker;
    } catch (e) {
      console.warn(e);
      if (generation === this.generation) this.message = '手の認識を読み込めませんでした';
    }
    this.gestureLoading = false;
    // 読み込んでいる間にカメラを開き直していたら、読み直す
    if (generation !== this.generation && this.useGesture && this.state === 'on') this.loadGesture();
    EventSystem.trigger('FACE_CAMERA_CHANGED', null);
  }

  private closeGesture() {
    this.endGesturePose();
    this.gestureTracker?.close();
    this.gestureTracker = null;
    this.gesture = '';
  }

  private endGesturePose() {
    if (this.gesturePose && PoseSource.current(this.characterIdentifier) === this.gesturePose) {
      PoseLink.send(this.characterIdentifier, '');
    }
    this.gesturePose = '';
    this.trigger.reset();
  }

  private detectGesture(now: number) {
    this.gestureAt = now;
    let gesture: string;
    try {
      gesture = this.gestureTracker.detect(this.video, now);
    } catch (e) {
      console.warn(e);
      this.closeGesture();
      this.message = '手の認識でエラーが起きました';
      EventSystem.trigger('FACE_CAMERA_CHANGED', null);
      return;
    }
    if (gesture !== this.gesture) {
      this.gesture = gesture;
      EventSystem.trigger('FACE_CAMERA_CHANGED', null);
    }
    let pose = this.trigger.update(gesture, now);
    if (pose && pose.startsWith(ACTION_PREFIX)) {
      this.gesturePose = '';
      ActionLink.send(this.characterIdentifier, pose.slice(ACTION_PREFIX.length));
    } else if (pose) {
      this.gesturePose = pose;
      PoseLink.send(this.characterIdentifier, pose);
    } else if (pose === '') {
      // ボタンで出し直したポーズは止めない
      if (PoseSource.current(this.characterIdentifier) === this.gesturePose) PoseLink.send(this.characterIdentifier, '');
      this.gesturePose = '';
    }
  }

  async selectDevice(deviceId: string) {
    this.deviceId = deviceId;
    write(DEVICE_STORAGE, deviceId);
    if (this.state !== 'off') await this.start(this.characterIdentifier);
  }

  // 今の顔を「正面を向いた普通の顔」として覚える
  calibrate(): boolean {
    if (!this.reading) return false;
    this.baseline = this.reading;
    write(BASELINE_STORAGE, JSON.stringify(this.baseline));
    this.motion = null;
    return true;
  }

  private async openCamera(): Promise<MediaStream> {
    let video: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } };
    if (!this.deviceId) return navigator.mediaDevices.getUserMedia({ video: video, audio: false });
    try {
      return await navigator.mediaDevices.getUserMedia({ video: { ...video, deviceId: { exact: this.deviceId } }, audio: false });
    } catch (e) {
      if (e?.name === 'NotAllowedError') throw e;
      return navigator.mediaDevices.getUserMedia({ video: video, audio: false }); // 前に選んだカメラがない
    }
  }

  private async refreshDevices() {
    let devices = await navigator.mediaDevices.enumerateDevices?.() || [];
    this.devices = devices.filter(device => device.kind === 'videoinput');
    this.deviceId = this.stream?.getVideoTracks()[0]?.getSettings?.().deviceId || this.deviceId;
  }

  // タブが裏に回ると止まる。受け取った側は1秒で待機の動きに戻る
  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    if (!isMyCharacter(ObjectStore.instance.get<GameCharacter>(this.characterIdentifier))) {
      this.stop('このキャラクターの持ち主ではなくなったので、カメラを止めました');
      return;
    }
    if (this.video.readyState < 2) return;
    if (now - this.detectedAt < DETECT_MS - 2) {
      // 手は顔を読まないフレームで読み取って、負荷を分ける
      if (this.gestureTracker && GESTURE_MS - 2 <= now - this.gestureAt) this.detectGesture(now);
      return;
    }
    this.detectedAt = now;

    let reading: FaceReading;
    try {
      reading = this.tracker.detect(this.video, now);
    } catch (e) {
      console.warn(e);
      this.stop('顔認識でエラーが起きました');
      return;
    }
    if (!!reading !== this.hasFace) {
      this.hasFace = !!reading;
      EventSystem.trigger('FACE_CAMERA_CHANGED', null);
    }
    this.reading = reading;
    if (!reading) {
      this.motion = null;
      return;
    }
    this.motion = smoothMotion(this.motion, toFaceMotion(reading, this.baseline));
    FaceLink.send(this.characterIdentifier, this.motion);
  }

  private setState(state: CameraState, message: string) {
    this.state = state;
    this.message = message;
    EventSystem.trigger('FACE_CAMERA_CHANGED', null);
  }
}

function stop(stream: MediaStream) {
  stream.getTracks().forEach(track => track.stop());
}

function read(key: string): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch (e) {
    return '';
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch (e) {
    console.warn(e);
  }
}

function parse(text: string): FaceReading {
  try {
    let data = JSON.parse(text);
    return data?.shapes ? data : null;
  } catch (e) {
    return null;
  }
}
