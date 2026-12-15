import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, Input, NgZone, OnChanges, OnDestroy, OnInit, ViewChild } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { EffectCatalog, EffectEntry, EffectFrames, EffectPlayer, EffectTicker, frameAt } from '@udonarium/model/effect';
import { tableView } from '@udonarium/model/figure-view';
import { CELL } from '@udonarium/model/effect-launch';

// エフェクトの絵。置いたマス(50×50)の中央を基準に、床に貼るか、視点のほうを向けて立てる。
// 描くのは見えているあいだだけで、同じ絵は1回だけ読み込む。
@Component({
    selector: 'effect-view',
    template: `
    @if (entry && frames) {
      <div class="picture is-pointer-events-none" [ngStyle]="layout" #picture>
        @if (!frames.url) {
          <canvas [width]="frames.size" [height]="frames.size" [style.image-rendering]="entry.pixel ? 'pixelated' : null" #canvas></canvas>
        }
        @if (frames.url) {
          <img [src]="frames.url" [style.image-rendering]="entry.pixel ? 'pixelated' : null" [style.object-position]="isFloor ? 'center' : 'center bottom'">
        }
      </div>
    }
    `,
    styles: [`
    :host { display: block; transform-style: preserve-3d; }
    .picture { position: absolute; }
    canvas, img { width: 100%; height: 100%; display: block; object-fit: contain; }
    .is-pointer-events-none { pointer-events: none; }
  `],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class EffectViewComponent implements OnInit, OnChanges, OnDestroy, EffectPlayer {
  @Input() effectIdentifier = '';
  @Input() size = 1;            // マス
  @Input() rotate = 0;          // 床に貼るときの向き
  @Input() lift = 0;            // 地面からの高さ(px)
  @Input() persistent = false;  // 置いたまま残るもの(1回で終わる絵も、くり返す)
  @Input() startedAt = 0;       // 再生を始めた時刻(ミリ秒)
  @Input() world = { x: 0, y: 0, z: 0 }; // 置いたマスの中央の盤面上の座標

  entry: EffectEntry = null;
  frames: EffectFrames = null;
  viewRotateX = tableView.x;
  viewRotateY = tableView.y;
  viewRotateZ = tableView.z;

  private canvas: HTMLCanvasElement = null;
  private context: CanvasRenderingContext2D = null;
  private observer: IntersectionObserver = null;
  private visible = true;
  private lastFrame = -1;
  private requested = '';

  @ViewChild('canvas') set canvasRef(ref: ElementRef<HTMLCanvasElement>) {
    this.canvas = ref ? ref.nativeElement : null;
    this.context = this.canvas ? this.canvas.getContext('2d') : null;
    this.lastFrame = -1;
  }

  @ViewChild('picture') set pictureRef(ref: ElementRef<HTMLElement>) {
    if (this.observer) this.observer.disconnect();
    if (!ref || !('IntersectionObserver' in window)) return;
    this.observer = new IntersectionObserver(entries => this.visible = entries[entries.length - 1].isIntersecting);
    this.observer.observe(ref.nativeElement);
  }

  get isFloor(): boolean { return this.entry && this.entry.mode === 'floor'; }
  get side(): number { return this.size * CELL; }

  get layout(): { [name: string]: string } {
    let side = this.side;
    let style: { [name: string]: string } = this.isFloor
      ? {
        'left': (CELL - side) / 2 + 'px', 'top': (CELL - side) / 2 + 'px', 'width': side + 'px', 'height': side + 'px',
        'transform': `translateZ(${1 + this.lift}px) rotateZ(${this.rotate}deg)`
      }
      // 立てるものは、ユドナリウムの立ち絵と同じに、地面に垂直に立てて視点の向き(水平方向)にだけ正面を向ける
      : {
        'left': (CELL - side) / 2 + 'px', 'top': CELL / 2 - side + 'px', 'width': side + 'px', 'height': side + 'px',
        'transform-origin': '50% 100%',
        'transform': `translateZ(${this.lift}px) rotateZ(${-this.viewRotateZ}deg) rotateX(-90deg)`
      };
    // 光るものは、背景に足して明るくする。立てた絵に使うと平らに潰れるので、床に貼るものだけ
    if (this.isFloor && this.entry.blend === 'add') style['mix-blend-mode'] = 'plus-lighter';
    return style;
  }

  constructor(private ngZone: NgZone, private changeDetector: ChangeDetectorRef) { }

  ngOnInit() {
    EventSystem.register(this)
      .on('EFFECT_CATALOG_UPDATED', () => this.load())
      .on<object>('TABLE_VIEW_ROTATE', -1000, event => {
        this.viewRotateX = event.data['x'];
        this.viewRotateY = event.data['y'];
        this.viewRotateZ = event.data['z'];
        this.changeDetector.markForCheck();
      });
    this.ngZone.runOutsideAngular(() => EffectTicker.add(this));
    this.load();
  }

  ngOnChanges() {
    this.load();
    this.changeDetector.markForCheck();
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
    EffectTicker.remove(this);
    if (this.observer) this.observer.disconnect();
  }

  private async load() {
    let entry = EffectCatalog.instance.find(this.effectIdentifier);
    if (entry === this.entry && this.frames) return;
    this.entry = entry;
    this.frames = null;
    this.requested = this.effectIdentifier;
    if (!entry) return this.changeDetector.markForCheck();
    try {
      let frames = await EffectCatalog.instance.frames(entry);
      if (this.requested !== this.effectIdentifier || this.entry !== entry) return;
      this.frames = frames;
      this.lastFrame = -1;
    } catch (reason) {
      console.warn(reason);
    }
    this.changeDetector.markForCheck();
  }

  draw() {
    if (!this.visible || !this.entry || !this.frames || !this.canvas || !this.context) return;
    let elapsed = Math.max(0, (Date.now() - this.startedAt) / 1000);
    let index = frameAt(this.frames, this.entry, elapsed, this.persistent);
    if (index === this.lastFrame) return;
    this.lastFrame = index;
    let bitmap = this.frames.bitmaps[index];
    let size = this.frames.size;
    let box = this.frames.box;
    this.context.clearRect(0, 0, size, size);
    if (this.isFloor) {
      // 絵のある範囲を中央に置く。斜めから描かれた輪は、縦を伸ばして円に戻す
      let bw = (box.x1 - box.x0) * bitmap.width;
      let bh = (box.y1 - box.y0) * bitmap.height;
      let aspect = this.entry.floorAspect || Math.min(3, Math.max(1, bw / bh));
      let scale = size / Math.max(bw, bh * aspect);
      let cx = (box.x0 + box.x1) / 2 * bitmap.width;
      let cy = (box.y0 + box.y1) / 2 * bitmap.height;
      this.context.drawImage(bitmap, size / 2 - cx * scale, size / 2 - cy * scale * aspect, bitmap.width * scale, bitmap.height * scale * aspect);
    } else {
      // 立てるものは、絵の一番下(透明な余白を除く)を足元に合わせる
      let scale = size / Math.max(bitmap.width, bitmap.height);
      let width = bitmap.width * scale;
      let height = bitmap.height * scale;
      let foot = this.entry.footY || box.y1;
      this.context.drawImage(bitmap, (size - width) / 2, size - foot * height, width, height);
    }
  }
}
