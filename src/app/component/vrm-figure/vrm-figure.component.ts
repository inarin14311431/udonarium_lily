import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewChild
} from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { computeFigureView, FRAME_SCALE } from '@udonarium/model/figure-view';
import { ModelStore } from '@udonarium/model/model-store';
import { PieceMotion } from '@udonarium/model/piece-motion';

const ANIMATION_MS = 1000 / 30;
const STILL = { phase: 0, move: 0, run: 0 };

// コマ1体分の 2D canvas。描画そのものは共有の描画器(model-engine)で行う
@Component({
  selector: 'vrm-figure',
  template: '<canvas #canvas></canvas>',
  styles: [':host, canvas { display: block; width: 100%; height: 100%; pointer-events: none; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VrmFigureComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() modelId = '';
  @Input() heightPx = 100;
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

  // 歩いている・走っているコマだけを、約30fpsで描き直す
  private static animating: Set<VrmFigureComponent> = new Set();
  private static animationFrame = 0;
  private static animatedAt = 0;
  private static engine: typeof import('@udonarium/model/model-engine') = null;

  private drawn = '';

  constructor(private ngZone: NgZone) { }

  ngOnChanges() { this.schedule(); }

  ngAfterViewInit() {
    EventSystem.register(this).on('MODEL_STATE_CHANGED', () => this.schedule());
    this.schedule();
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    VrmFigureComponent.pending.delete(this);
    VrmFigureComponent.animating.delete(this);
  }

  // コマが動き始めた
  wake() {
    if (!this.motion?.active) return;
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
        figure.advance(elapsed);
        if (!figure.motion.active) VrmFigureComponent.animating.delete(figure);
      }
    }
    VrmFigureComponent.animationFrame = VrmFigureComponent.animating.size
      ? requestAnimationFrame(VrmFigureComponent.animate)
      : 0;
  }

  private advance(elapsed: number) {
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
    if (VrmFigureComponent.engine) this.draw(VrmFigureComponent.engine);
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

  private draw(engine: typeof import('@udonarium/model/model-engine')): boolean {
    if (!this.modelId) return false;
    let record = ModelStore.instance.request(this.modelId);
    if (record.state !== 'ready') return false;

    let rotate = this.motion?.active ? this.motion.heading : this.rotate;
    let gait = this.motion?.active ? this.motion.gait : STILL;
    let view = computeFigureView({ x: this.viewX, y: this.viewY, z: this.viewZ }, rotate, this.roll);
    let size = Math.round(this.heightPx * FRAME_SCALE * window.devicePixelRatio * 2 / 64) * 64;
    size = Math.min(1024, Math.max(256, size));

    let key = JSON.stringify([this.modelId, view, size, gait], (name, value) => typeof value === 'number' ? Math.round(value * 1000) : value);
    if (key === this.drawn) return false;
    this.drawn = key;
    engine.renderFigure(record.model, view, this.canvasRef.nativeElement, size, gait);
    return true;
  }
}
