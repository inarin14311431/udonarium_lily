import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewChild
} from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { computeFigureView, FRAME_SCALE } from '@udonarium/model/figure-view';
import { ModelStore } from '@udonarium/model/model-store';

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

  @ViewChild('canvas', { static: true }) canvasRef: ElementRef<HTMLCanvasElement>;

  // 描き直しはまとめて、1フレームに描く数を抑える
  private static pending: Set<VrmFigureComponent> = new Set();
  private static frame = 0;
  private static readonly drawsPerFrame = 3;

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

    let view = computeFigureView({ x: this.viewX, y: this.viewY, z: this.viewZ }, this.rotate, this.roll);
    let size = Math.round(this.heightPx * FRAME_SCALE * window.devicePixelRatio * 2 / 64) * 64;
    size = Math.min(1024, Math.max(256, size));

    let key = JSON.stringify([this.modelId, view, size], (name, value) => typeof value === 'number' ? Math.round(value * 1000) : value);
    if (key === this.drawn) return false;
    this.drawn = key;
    engine.renderFigure(record.model, view, this.canvasRef.nativeElement, size);
    return true;
  }
}
