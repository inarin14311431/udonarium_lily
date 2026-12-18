// 試験ページ「レイヤー」タブの「頭と一緒に動く量を塗る」。
// 選んだレイヤーの網目の点に、頭と一緒に動く量を色で出し(赤=頭と一緒・青=体に残る)、筆で塗って直す。
// 塗りはレイヤーの paint(puppet-format.ts の PuppetPaint)に入り、.p2d を書き出すと本体でも同じに効く
import { PuppetLayer, PuppetPaint } from '../../src/app/class/model/puppet-format';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { updateOverlayPointer } from './pointer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $(id) as HTMLInputElement;
const CELL = 24; // 塗りの格子の目の大きさ(PSD の画素)
const UNDO = 20;

export interface PaintHost {
  picked(): PuppetLayer;
  renderer(): PuppetRenderer;
  changed(): void; // 塗りが変わった(レイヤーの表示を出し直す)
  front(): void;   // 絵を正面で止める
}

// 色: 0 青(体に残る)〜 1 赤(頭と一緒)
export function followColor(value: number): string {
  return `hsl(${Math.round(220 * (1 - Math.min(1, Math.max(0, value))))}, 90%, 55%)`;
}

// 新しい塗り。値は、いまの自動の量で始める(塗った所だけが変わる)
export function emptyPaint(layer: PuppetLayer, auto: (x: number, y: number) => number): PuppetPaint {
  let cols = Math.min(64, Math.max(2, Math.round(layer.w / CELL))), rows = Math.min(96, Math.max(2, Math.round(layer.h / CELL)));
  let value: number[] = [], amount: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    value.push(auto(layer.x + layer.w * i / cols, layer.y + layer.h * j / rows));
    amount.push(0);
  }
  return { cols, rows, value, amount };
}

// 筆を一回置く。target は塗る量(null なら消しゴム)、radius は PSD の画素、strength は 0〜1。
// 塗ると、いまの量(自動の量と塗りを混ぜたもの)が target へ strength の割合だけ近づく。auto はその点の自動の量
export function dab(paint: PuppetPaint, layer: PuppetLayer, x: number, y: number, radius: number, strength: number, target: number | null,
  auto: (x: number, y: number) => number) {
  let { cols, rows } = paint;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    let px = layer.x + layer.w * i / cols, py = layer.y + layer.h * j / rows, d = Math.hypot(px - x, py - y);
    if (radius <= d) continue;
    let fall = 1 - d / radius, k = strength * fall * fall * (3 - 2 * fall), n = j * (cols + 1) + i;
    if (target === null) { paint.amount[n] *= 1 - k; continue; }
    let base = auto(px, py), a = paint.amount[n], now = base + (paint.value[n] - base) * a;
    let goal = now + (target - now) * k, mix = a + (1 - a) * Math.min(1, 4 * k);
    paint.amount[n] = mix;
    paint.value[n] = Math.min(1, Math.max(0, base + (goal - base) / mix));
  }
}

export class WeightPainter {
  private stroke = false;
  private last: [number, number] = null; // 前に筆を置いた所(PSD の座標)
  private undo: { layer: PuppetLayer, paint: PuppetPaint }[] = [];
  private cursor: [number, number] = null; // 重ね描きの canvas の画素

  constructor(private host: PaintHost) {
    for (let id of ['pvalue', 'psize', 'pstrength']) input(id).addEventListener('input', () => $(id + 'value').textContent = input(id).value);
    input('pon').onchange = () => {
      if (input('pon').checked) { input('pshow').checked = true; this.host.front(); }
      this.update();
    };
    input('pshow').onchange = () => { if (!input('pshow').checked) input('pon').checked = false; this.update(); };
    $('pundo').onclick = () => {
      let last = this.undo.pop();
      if (!last) return;
      if (last.paint) last.layer.paint = last.paint; else delete last.layer.paint;
      this.host.changed();
    };
    $('pclear').onclick = () => {
      let layer = this.host.picked();
      if (!layer?.paint) return;
      this.remember(layer);
      delete layer.paint;
      this.host.changed();
    };
    let overlay = $('overlay') as HTMLCanvasElement;
    overlay.addEventListener('pointerdown', event => {
      if (!this.painting || event.defaultPrevented) return;
      event.stopImmediatePropagation(); event.preventDefault();
      overlay.setPointerCapture(event.pointerId);
      let layer = this.host.picked();
      this.remember(layer);
      this.stroke = true;
      this.last = null;
      this.paintAt(event);
    }, { capture: true });
    overlay.addEventListener('pointermove', event => {
      if (!this.painting) { this.cursor = null; return; }
      this.cursor = this.pixel(event);
      if (this.stroke) { event.stopImmediatePropagation(); this.paintAt(event); }
    }, { capture: true });
    let up = (event: PointerEvent) => {
      if (!this.stroke) return;
      event.stopImmediatePropagation();
      this.stroke = false;
      let paint = this.host.picked()?.paint;
      if (paint) { paint.value = paint.value.map(round); paint.amount = paint.amount.map(round); }
      this.host.changed();
    };
    overlay.addEventListener('pointerup', up, { capture: true });
    overlay.addEventListener('pointercancel', up, { capture: true });
    overlay.addEventListener('pointerleave', () => this.cursor = null);
  }

  // 塗れるとき(筆が入っていて、レイヤーを選んでいて、「レイヤー」タブを開いている)
  get painting(): boolean {
    return input('pon').checked && !!this.host.picked() && !!this.host.renderer() && !!document.querySelector('.pane.on[data-pane="layer"]');
  }

  // 選んだレイヤーが変わったときなどに、表示を合わせる
  update() {
    let layer = this.host.picked(), renderer = this.host.renderer();
    $('pbox').style.display = input('pon').checked ? '' : 'none';
    document.body.classList.toggle('paintedit', input('pon').checked);
    updateOverlayPointer();
    if (!layer || !renderer) return;
    let body = (layer.group ?? '') === 'body' || (!layer.group && layer.role === 'body');
    let painted = layer.paint ? layer.paint.amount.filter(v => 0.02 < v).length : 0;
    $('phint').textContent = body ? 'このレイヤーは「体」のグループなので、頭と一緒には動きません(塗っても変わりません)'
      : painted ? `塗った点: ${painted} / ${layer.paint.amount.length}` : 'まだ塗っていません(全部自動)';
  }

  private remember(layer: PuppetLayer) {
    this.undo.push({ layer, paint: layer.paint ? JSON.parse(JSON.stringify(layer.paint)) : null });
    if (UNDO < this.undo.length) this.undo.shift();
  }

  private pixel(event: PointerEvent): [number, number] {
    let overlay = $('overlay') as HTMLCanvasElement, box = overlay.getBoundingClientRect();
    return [(event.clientX - box.left) * overlay.width / box.width, (event.clientY - box.top) * overlay.height / box.height];
  }

  private paintAt(event: PointerEvent) {
    let layer = this.host.picked(), renderer = this.host.renderer();
    if (!layer || !renderer) return;
    let pose = renderer.pose, [px, py] = this.pixel(event);
    let x = (px - pose.x) / pose.scale, y = (py - pose.y) / pose.scale;
    if (!layer.paint) layer.paint = emptyPaint(layer, (ax, ay) => renderer.followOf(layer, ax, ay)[0]);
    // 動かした速さによらず同じ濃さになるよう、筆の大きさの 1/4 ごとに置く
    let radius = Number(input('psize').value), target = input('perase').checked ? null : Number(input('pvalue').value);
    let strength = Number(input('pstrength').value) * 0.4, [fx, fy] = this.last || [x, y];
    let steps = Math.max(1, Math.ceil(Math.hypot(x - fx, y - fy) / (radius / 4)));
    for (let k = this.last ? 1 : 0; k <= steps; k++) dab(layer.paint, layer, fx + (x - fx) * k / steps, fy + (y - fy) * k / steps, radius, strength, target, (ax, ay) => renderer.followOf(layer, ax, ay)[0]);
    this.last = [x, y];
  }

  // 網目(線)と、点ごとの頭と一緒に動く量(色)。塗った点は白い縁
  draw(context: CanvasRenderingContext2D) {
    let layer = this.host.picked(), renderer = this.host.renderer();
    if (!layer || !renderer || !input('pshow').checked) return;
    let found = renderer.meshes.find(item => item.layer === layer);
    if (!found?.mesh) return;
    let { mesh, visible } = found, pose = renderer.pose, ratio = window.devicePixelRatio || 1;
    let columns = mesh.columns, rows = mesh.rows, at = (c: number, r: number): [number, number] => {
      let i = (r * (columns + 1) + c) * 2;
      return [pose.x + mesh.moved[i] * pose.scale, pose.y + mesh.moved[i + 1] * pose.scale];
    };
    // 絵のある目だけを描く(透明なところの点は出さない)
    let filled: boolean[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      let a = (r * (columns + 1) + c) * 2, b = ((r + 1) * (columns + 1) + c + 1) * 2;
      filled.push(visible((mesh.base[a] + mesh.base[b]) / 2, (mesh.base[a + 1] + mesh.base[b + 1]) / 2));
    }
    let cell = (c: number, r: number) => 0 <= c && c < columns && 0 <= r && r < rows && filled[r * columns + c];
    context.strokeStyle = 'rgba(255,255,255,0.45)'; context.lineWidth = 1 * ratio;
    context.beginPath();
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      if (!cell(c, r)) continue;
      context.moveTo(...at(c, r)); context.lineTo(...at(c + 1, r)); context.lineTo(...at(c + 1, r + 1)); context.lineTo(...at(c, r + 1)); context.closePath();
    }
    context.stroke();
    let dot = Math.max(2, Math.min(5, 0.35 * Math.min(layer.w / columns, layer.h / rows) * pose.scale / ratio)) * ratio;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
      if (!cell(c, r) && !cell(c - 1, r) && !cell(c, r - 1) && !cell(c - 1, r - 1)) continue;
      let i = (r * (columns + 1) + c) * 2, [auto, now] = renderer.followOf(layer, mesh.base[i], mesh.base[i + 1]);
      context.fillStyle = followColor(now);
      context.beginPath(); context.arc(...at(c, r), dot, 0, Math.PI * 2); context.fill();
      if (0.02 < Math.abs(now - auto)) { context.strokeStyle = '#fff'; context.lineWidth = 1.5 * ratio; context.stroke(); }
    }
    if (this.painting && this.cursor) {
      context.strokeStyle = input('perase').checked ? '#fff' : followColor(Number(input('pvalue').value));
      context.lineWidth = 2 * ratio; context.setLineDash([4 * ratio, 3 * ratio]);
      context.beginPath(); context.arc(this.cursor[0], this.cursor[1], Number(input('psize').value) * pose.scale, 0, Math.PI * 2); context.stroke();
      context.setLineDash([]);
    }
  }
}

function round(value: number): number { return Math.round(value * 1000) / 1000; }

// 読み込んだ塗りを確かめる(形が合わなければ null)
export function checkPaint(source: any): PuppetPaint {
  if (!source || typeof source !== 'object') return null;
  let { cols, rows, value, amount } = source, count = (cols + 1) * (rows + 1);
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || 200 < cols || 200 < rows) return null;
  if (!Array.isArray(value) || !Array.isArray(amount) || value.length !== count || amount.length !== count) return null;
  if (![...value, ...amount].every(v => typeof v === 'number' && Number.isFinite(v))) return null;
  let fit = (list: number[]) => list.map(v => Math.min(1, Math.max(0, v)));
  return { cols, rows, value: fit(value), amount: fit(amount) };
}
