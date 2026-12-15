import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewChild
} from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { ActionSource } from '@udonarium/model/action';
import { ModelCatalog } from '@udonarium/model/model-catalog';
import { FaceMotionSource } from '@udonarium/model/face-motion';
import { computeFigureView, FRAME_SCALE, PropProjection } from '@udonarium/model/figure-view';
import { ModelStore } from '@udonarium/model/model-store';
import type { LoadedModel } from '@udonarium/model/model-engine';
import { PieceMotion } from '@udonarium/model/piece-motion';
import { PoseSource } from '@udonarium/model/pose';

const ANIMATION_MS = 1000 / 30;
const GESTURE_MS = 1000 / 15; // 首振り・ポーズだけのコマはこの間隔で描く
const HEAD_FOLLOW_MS = 120;
const STILL = { phase: 0, move: 0, run: 0 };

// コマ1体分の 2D canvas。描画そのものは共有の描画器(model-engine)で行う
@Component({
    selector: 'vrm-figure',
    template: '<canvas #canvas></canvas>',
    styles: [':host, canvas { display: block; width: 100%; height: 100%; pointer-events: none; }'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class VrmFigureComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() flip = false;
  @Input() characterId = '';
  @Input() modelId = '';
  @Input() heightPx = 100;
  @Input() projection: PropProjection = null; // 地形の置物: 視点からの透視投影で描く
  @Input() rotate = 0;
  @Input() roll = 0;
  @Input() viewX = 50;
  @Input() viewY = 0;
  @Input() viewZ = 10;
  @Input() gridPx = 50;
  @Input() motion: PieceMotion = null;
  @Input() onStep: () => void = null; // 表示上の位置が動いたら、板と影を合わせる

  @ViewChild('canvas', { static: true }) canvasRef: ElementRef<HTMLCanvasElement>;

  // 描き直しはまとめて、1フレームに描く数を抑える
  private static pending: Set<VrmFigureComponent> = new Set();
  private static frame = 0;
  private static readonly drawsPerFrame = 3;
  // 置物の絵。同じモデル・向き・大きさのコマは使い回す
  private static pictures: Map<string, HTMLCanvasElement> = new Map();

  // 歩いている・走っているコマは約30fps、首振り・ポーズだけのコマは約15fpsで描き直す。ほかは描かない
  private static animating: Set<VrmFigureComponent> = new Set();
  private static animationFrame = 0;
  private static animatedAt = 0;
  private static engine: typeof import('@udonarium/model/model-engine') = null;

  private drawn = '';
  private head = { yaw: 0, pitch: 0, roll: 0 }; // いま表示している首の向き
  private headAt = 0;
  private walking = false;

  private get isTurned(): boolean {
    return 0.3 < Math.abs(this.head.yaw) + Math.abs(this.head.pitch) + Math.abs(this.head.roll);
  }

  // 描き続ける必要があるか
  private get isLive(): boolean {
    return !!this.motion?.active || this.isTurned
      || !!FaceMotionSource.get(this.characterId) || 0 < PoseSource.layers(this.characterId).length
      || ActionSource.isMoving(this.characterId);
  }

  constructor(private ngZone: NgZone) { }

  ngOnChanges() { this.schedule(); }

  ngAfterViewInit() {
    EventSystem.register(this)
      .on('MODEL_STATE_CHANGED', () => this.schedule())
      .on<{ id: string }>('FIGURE_LIVE', event => { if (event.data.id === this.characterId) this.wake(); });
    this.schedule();
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    VrmFigureComponent.pending.delete(this);
    VrmFigureComponent.animating.delete(this);
  }

  // コマが動き始めた、首の向きやポーズが届いた
  wake() {
    if (!this.motion?.active && !this.modelId) return;
    VrmFigureComponent.animating.add(this);
    if (VrmFigureComponent.animationFrame) return;
    VrmFigureComponent.animatedAt = performance.now();
    this.ngZone.runOutsideAngular(() => {
      VrmFigureComponent.animationFrame = requestAnimationFrame(VrmFigureComponent.animate);
    });
  }

  private static animate = (now: number) => {
    let elapsed = (now - VrmFigureComponent.animatedAt) / 1000;
    if (ANIMATION_MS - 2 <= elapsed * 1000) {
      VrmFigureComponent.animatedAt = now;
      for (let figure of Array.from(VrmFigureComponent.animating)) {
        // 首振り・ポーズだけのコマは間引く
        if (!figure.motion?.active && !ActionSource.isMoving(figure.characterId) && now - figure.headAt < GESTURE_MS - 4) continue;
        figure.advance(elapsed);
        if (!figure.isLive) VrmFigureComponent.animating.delete(figure);
      }
    }
    VrmFigureComponent.animationFrame = VrmFigureComponent.animating.size
      ? requestAnimationFrame(VrmFigureComponent.animate)
      : 0;
  }

  private advance(elapsed: number) {
    if (this.motion?.active) {
      let record = this.modelId ? ModelStore.instance.request(this.modelId) : null;
      // 裏のタブから戻ったときなどは、歩かせずに今の位置に出す
      if (record?.state !== 'ready' || 1 < elapsed) {
        this.motion.finish(this.rotate);
      } else {
        this.motion.step(Math.min(elapsed, 0.1), {
          grid: this.gridPx, height: this.heightPx, legRatio: record.model.legRatio,
          rotate: this.rotate, canWalk: this.roll % 360 === 0,
        });
      }
      this.onStep?.();
    }
    // 歩き始めたら、出しているポーズとアクションはやめる
    let walking = !!this.motion?.active && 0 < this.motion.gait.move;
    if (walking && !this.walking) {
      PoseSource.stop(this.characterId);
      ActionSource.stop(this.characterId);
    }
    this.walking = walking;

    this.followHead();
    if (VrmFigureComponent.engine) this.draw(VrmFigureComponent.engine);
  }

  // カメラの首の向きに近づける。届かなくなったら正面に戻る
  private followHead() {
    let now = performance.now();
    let rate = 1 - Math.exp(-(now - this.headAt) / HEAD_FOLLOW_MS);
    this.headAt = now;
    let received = FaceMotionSource.get(this.characterId);
    this.head.yaw += ((received?.headYaw || 0) - this.head.yaw) * rate;
    this.head.pitch += ((received?.headPitch || 0) - this.head.pitch) * rate;
    this.head.roll += ((received?.headRoll || 0) - this.head.roll) * rate;
    if (!received && !this.isTurned) this.head = { yaw: 0, pitch: 0, roll: 0 };
  }

  private schedule() {
    VrmFigureComponent.pending.add(this);
    if (VrmFigureComponent.frame) return;
    this.ngZone.runOutsideAngular(() => {
      VrmFigureComponent.frame = requestAnimationFrame(() => VrmFigureComponent.flush());
    });
  }

  private static async flush() {
    let engine = VrmFigureComponent.pending.size ? await import('@udonarium/model/model-engine') : null;
    if (engine) VrmFigureComponent.engine = engine;
    let count = 0;
    for (let figure of Array.from(VrmFigureComponent.pending)) {
      if (VrmFigureComponent.drawsPerFrame <= count) break;
      VrmFigureComponent.pending.delete(figure);
      if (figure.draw(engine)) count++;
    }
    VrmFigureComponent.frame = VrmFigureComponent.pending.size
      ? requestAnimationFrame(() => VrmFigureComponent.flush())
      : 0;
  }

  // 置物は動かないので、視点・向き・大きさが変わったときだけ描く。戻り値は実際に描いたか
  private drawProp(engine: typeof import('@udonarium/model/model-engine'), model: LoadedModel): boolean {
    if (this.projection) return this.drawProjected(engine, model);
    let view = computeFigureView({ x: this.viewX, y: this.viewY, z: this.viewZ }, this.rotate, this.roll);
    let size = Math.round(this.heightPx * model.frame * window.devicePixelRatio * 2 / 64) * 64;
    size = Math.min(1024, Math.max(256, size));
    let turn = ((ModelCatalog.instance.find(this.modelId)?.turn || 0) + (this.flip ? 180 : 0)) % 360;
    let key = JSON.stringify([this.modelId, view, size, turn],
      (_, value) => typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);
    if (key === this.drawn) return false;
    this.drawn = key;

    let canvas = this.canvasRef.nativeElement;
    canvas.style.transform = '';
    let pictures = VrmFigureComponent.pictures;
    let picture = pictures.get(key);
    let rendered = !picture;
    if (rendered) {
      picture = document.createElement('canvas');
      engine.renderProp(model, view, picture, size, turn);
    }
    pictures.delete(key);
    pictures.set(key, picture); // 使った順に並べ直す
    if (24 < pictures.size) pictures.delete(pictures.keys().next().value);

    if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
    let context = canvas.getContext('2d');
    context.clearRect(0, 0, size, size);
    context.drawImage(picture, 0, 0);
    return rendered;
  }

  private drawProjected(engine: typeof import('@udonarium/model/model-engine'), model: LoadedModel): boolean {
    let projection = this.projection;
    let turn = ((ModelCatalog.instance.find(this.modelId)?.turn || 0) + (this.flip ? 180 : 0)) % 360;
    let [widthPx, heightPx] = [projection.width * this.heightPx, projection.height * this.heightPx];
    let scale = Math.min(2 * window.devicePixelRatio, 1536 / Math.max(widthPx, heightPx));
    let width = Math.max(16, Math.round(widthPx * scale / 16) * 16);
    let height = Math.max(16, Math.round(heightPx * scale / 16) * 16);
    let key = JSON.stringify([this.modelId, projection, width, height, turn],
      (_, value) => typeof value === 'number' ? Math.round(value * 1000) / 1000 : value);
    if (key === this.drawn) return false;
    this.drawn = key;
    let canvas = this.canvasRef.nativeElement;
    canvas.style.transform = '';
    engine.renderPropView(model, projection, canvas, width, height, turn);
    return true;
  }

  private draw(engine: typeof import('@udonarium/model/model-engine')): boolean {
    if (!this.modelId) return false;
    let record = ModelStore.instance.request(this.modelId);
    if (record.state !== 'ready') return false;
    if (record.model.prop) return this.drawProp(engine, record.model);

    let rotate = this.motion?.active ? this.motion.heading : this.rotate;
    let gait = this.motion?.active ? this.motion.gait : STILL;
    let view = computeFigureView({ x: this.viewX, y: this.viewY, z: this.viewZ }, rotate, this.roll);
    let actions = 0 < gait.move ? [] : ActionSource.layers(this.characterId).filter(layer => layer.entry.figure);
    // 跳ぶ・剣を振る動きが切れないように、アクションの間は描く範囲を広げる
    let scale = 1;
    for (let layer of actions) scale += (1.4 + layer.data.rise * 1.3 - scale) * layer.weight;
    let canvas = this.canvasRef.nativeElement;
    canvas.style.transform = scale === 1 ? '' : `scale(${scale})`;

    let size = Math.round(this.heightPx * FRAME_SCALE * scale * window.devicePixelRatio * 2 / 64) * 64;
    size = Math.min(1024, Math.max(256, size));

    // 歩いている間はポーズを出さない
    let poses = 0 < gait.move ? [] : PoseSource.layers(this.characterId);
    let poseKey = poses.map(layer => [layer.pose.id, layer.weight, layer.pose.arms.some(arm => arm.swing) ? layer.time : 0]);

    let actionKey = actions.map(layer => [layer.entry.file, layer.weight, layer.time]);

    let key = JSON.stringify([this.modelId, view, size, gait, poseKey, this.head, actionKey, scale],
      (name, value) => typeof value === 'number' ? Math.round(value * 1000) : value);
    if (key === this.drawn) return false;
    this.drawn = key;
    engine.renderFigure(record.model, view, canvas, size, gait, poses, this.head, actions, scale);
    return true;
  }
}
