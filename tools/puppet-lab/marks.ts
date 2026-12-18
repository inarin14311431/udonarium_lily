// 試験ページの「目印」タブ。エンジンが絵から自動で決めている点(顎・首の付け根・首を傾ける中心・胸・耳の付け根)を、絵の上でつかんで動かす。
// 動かした点は .p2d の config.marks(胸は調整値の chestX・chestY・chestSize)に入り、ユドナリウム本体でも同じ位置を使う。
import { Puppet, PuppetMarks, PuppetSide } from '../../src/app/class/model/puppet-format';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { PuppetTuning, TUNING_RANGE } from '../../src/app/class/model/puppet-tuning';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function isMarks(source: any): boolean { return source?.format === 'p2d-marks'; }

export interface MarkHost {
  message(text: string): void;
  download(blob: Blob, name: string): void;
  fileName(): string;
  patchTuning(values: Partial<PuppetTuning>): void;
  tuningNow(): PuppetTuning;
  tuningFirst(): PuppetTuning; // 開いたときの調整値
  front(): void;                // 動きを止めて正面に向ける
  editingKeys(): boolean;       // 補正の制御点を編集中か(重ね描きの canvas を、操作を受けるままにする)
}

type Kind = 'jaw' | 'neck' | 'pivot' | 'chest' | 'ears';
const ITEMS: { kind: Kind, name: string, color: string, about: string }[] = [
  { kind: 'jaw', name: '顎の高さ', color: '#3ddc84', about: '緑の線。ここより下は、首を振っても頭と一緒に動きにくくなります。顎の先に合わせます' },
  { kind: 'neck', name: '首の付け根', color: '#ffd43b', about: '黄の線。首と体の境目です。ここより下は、頭と一緒に動きません' },
  { kind: 'pivot', name: '首をかしげる中心', color: '#e599f7', about: '紫の点。首をかしげるときに回る中心です。首の途中に置きます' },
  { kind: 'chest', name: '胸の位置と大きさ', color: '#ff922b', about: '橙の丸。呼吸で揺れる範囲です。丸の中心で位置、縁の■で大きさを変えます(左右は対称)。上級タブの「体の呼吸」を使うときだけ効きます' },
  { kind: 'ears', name: '耳の付け根', color: '#22b8cf', about: '水色の点。耳が顔に付いている上端と下端です。形状キーで頭を動かすときだけ使います' },
];

// つかんでいる物
interface Grip { kind: Kind, index?: number, side?: string }

export class MarkEditor {
  private renderer: PuppetRenderer = null;
  private puppet: Puppet = null;
  private grip: Grip = null;
  private picked: Kind = null;

  constructor(private host: MarkHost) {
    let overlay = $('overlay') as HTMLCanvasElement;
    // 補正の制御点の編集(study.ts)より先に受け取る
    overlay.addEventListener('pointerdown', event => this.down(event), { capture: true });
    overlay.addEventListener('pointermove', event => { if (this.grip) { event.stopImmediatePropagation(); this.move(event); } }, { capture: true });
    let up = (event: PointerEvent) => { if (this.grip) { event.stopImmediatePropagation(); this.grip = null; this.show(); } };
    overlay.addEventListener('pointerup', up, { capture: true });
    overlay.addEventListener('pointercancel', up, { capture: true });
    $('markson').onchange = () => this.enable();
    $('marksfront').onclick = () => this.host.front();
    $('marksreset').onclick = () => {
      this.write({});
      this.resetChest();
      this.show();
      this.host.message('目印を、すべて自動の位置に戻しました');
    };
    $('markssave').onclick = () => this.save();
    $('marksload').onclick = () => $('marksloadfile').click();
    ($('marksloadfile') as HTMLInputElement).onchange = async () => {
      let input = $('marksloadfile') as HTMLInputElement, file = input.files[0];
      if (!file) return;
      try { this.load(JSON.parse(await file.text())); } catch (e) { this.host.message(`${file.name} を読めませんでした: ${(e as Error).message}`); }
      input.value = '';
    };
  }

  open(renderer: PuppetRenderer, puppet: Puppet) {
    this.renderer = renderer;
    this.puppet = puppet;
    this.grip = null;
    this.show();
  }

  private get marks(): PuppetMarks { return this.puppet?.header.config?.marks || {}; }

  // 目印を書き込む(開いている絵の設定と、描画器の両方)。比べる描画や角度の格子も、絵の設定から同じ位置を読む
  private write(marks: PuppetMarks) {
    if (!this.puppet) return;
    let config = { ...(this.puppet.header.config || {}) };
    if (Object.keys(marks).length) config.marks = marks; else delete config.marks;
    this.puppet.header.config = config;
    this.renderer.setMarks(marks);
    this.show();
  }

  private enable() {
    let on = ($('markson') as HTMLInputElement).checked;
    ($('overlay') as HTMLCanvasElement).style.pointerEvents = on || this.host.editingKeys() ? 'auto' : 'none';
    if (on) this.host.message('点や線をつかんで動かしてください。動かすと、すぐ動きに反映されます');
  }

  private get active(): boolean { return !!this.renderer && ($('markson') as HTMLInputElement).checked; }

  // ---- 一覧 ----

  private show() {
    let list = $('marklist');
    if (!this.renderer) { list.replaceChildren(); return; }
    let marks = this.marks, ears = this.renderer.landmarks.ears.length > 0;
    let moved: { [kind in Kind]: boolean } = {
      jaw: marks.jaw !== undefined, neck: marks.neck !== undefined, pivot: !!marks.pivot, ears: !!marks.ears,
      chest: (['chestX', 'chestY', 'chestSize'] as const).some(key => this.host.tuningNow()[key] !== this.host.tuningFirst()[key]),
    };
    list.replaceChildren(...ITEMS.map(item => {
      let row = document.createElement('div'), usable = item.kind !== 'ears' || ears;
      row.className = 'mark' + (usable ? '' : ' off') + (this.picked === item.kind ? ' picked' : '');
      let dot = document.createElement('i');
      dot.style.background = item.color;
      let reset = Object.assign(document.createElement('button'), { textContent: '自動に戻す', disabled: !moved[item.kind] });
      reset.onclick = () => this.reset(item.kind);
      let title = document.createElement('span');
      title.append(Object.assign(document.createElement('b'), { textContent: item.name }), ` ${!usable ? '(形状キーが無いので使いません)' : moved[item.kind] ? '・動かした' : '・自動'}`);
      row.append(dot, title, reset, Object.assign(document.createElement('div'), { className: 'hint', textContent: item.about }));
      return row;
    }));
    let now = this.renderer.landmarks.now;
    $('markinfo').textContent = `いまの位置(PSD の座標): 顎 ${Math.round(now.jaw)}・首の付け根 ${Math.round(now.neck)}・首をかしげる中心 ${now.pivot.map(Math.round).join(', ')}`;
  }

  private reset(kind: Kind) {
    if (kind === 'chest') { this.resetChest(); this.show(); return; }
    let marks = { ...this.marks };
    delete marks[kind];
    this.write(marks);
  }

  private resetChest() {
    let first = this.host.tuningFirst();
    this.host.patchTuning({ chestX: first.chestX, chestY: first.chestY, chestSize: first.chestSize });
  }

  // ---- つかむ・動かす ----

  // 画面の位置 → 重ね描きの canvas の画素
  private pixel(event: PointerEvent): [number, number] {
    let overlay = $('overlay') as HTMLCanvasElement, box = overlay.getBoundingClientRect();
    return [(event.clientX - box.left) * overlay.width / box.width, (event.clientY - box.top) * overlay.height / box.height];
  }

  private screen(x: number, y: number): [number, number] {
    let pose = this.renderer.pose;
    return [pose.x + x * pose.scale, pose.y + y * pose.scale];
  }

  private psd([x, y]: [number, number]): [number, number] {
    let pose = this.renderer.pose;
    return [(x - pose.x) / pose.scale, (y - pose.y) / pose.scale];
  }

  // 線のつまみは、頭の範囲の右端の外に置く
  private lineEnds(): [number, number] {
    let head = this.renderer.landmarks.head;
    return [head.x - head.w * 0.15, head.x + head.w * 1.15];
  }

  // つかめる物の、画面の位置
  private handles(): { grip: Grip, at: [number, number], line?: boolean }[] {
    let land = this.renderer.landmarks, out: { grip: Grip, at: [number, number], line?: boolean }[] = [];
    let [, right] = this.lineEnds();
    out.push({ grip: { kind: 'jaw' }, at: this.screen(right, land.now.jaw), line: true });
    out.push({ grip: { kind: 'neck' }, at: this.screen(right, land.now.neck), line: true });
    out.push({ grip: { kind: 'pivot' }, at: this.screen(land.now.pivot[0], land.now.pivot[1]) });
    let chest = this.renderer.chestGuide;
    chest.centers.forEach((center, index) => out.push({ grip: { kind: 'chest', index: index }, at: this.screen(center[0], center[1]) }));
    let last = chest.centers[chest.centers.length - 1];
    out.push({ grip: { kind: 'chest', index: -1 }, at: this.screen(last[0] + chest.r, last[1]) });
    for (let ear of land.ears) ear.roots.forEach((root, index) => out.push({ grip: { kind: 'ears', side: ear.side, index: index }, at: this.screen(root[0], root[1]) }));
    return out;
  }

  private down(event: PointerEvent) {
    if (!this.active) return;
    let [px, py] = this.pixel(event), ratio = window.devicePixelRatio || 1, reach = 12 * ratio, best: Grip = null;
    for (let handle of this.handles()) {
      let distance = Math.hypot(handle.at[0] - px, handle.at[1] - py);
      if (distance < reach) { reach = distance; best = handle.grip; }
    }
    // 線は、つまみでなくても線の上ならつかめる
    if (!best) {
      let land = this.renderer.landmarks, [left, right] = this.lineEnds();
      let [x0] = this.screen(left, 0), [x1] = this.screen(right, 0);
      for (let kind of ['jaw', 'neck'] as Kind[]) {
        let y = this.screen(0, kind === 'jaw' ? land.now.jaw : land.now.neck)[1];
        if (x0 <= px && px <= x1 && Math.abs(py - y) < 6 * ratio) { best = { kind: kind }; break; }
      }
    }
    if (!best) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    this.grip = best;
    this.picked = best.kind;
    this.show();
  }

  private move(event: PointerEvent) {
    let [x, y] = this.psd(this.pixel(event)), grip = this.grip, marks = { ...this.marks }, round = (value: number) => Math.round(value);
    if (grip.kind === 'jaw') marks.jaw = round(y);
    else if (grip.kind === 'neck') marks.neck = round(y);
    else if (grip.kind === 'pivot') marks.pivot = [round(x), round(y)];
    else if (grip.kind === 'ears') {
      let land = this.renderer.landmarks, ears = { ...(marks.ears || {}) };
      let ear = land.ears.find(item => item.side === grip.side);
      if (!ear) return;
      let roots = ear.roots.map(root => [root[0], root[1]] as [number, number]);
      roots[grip.index] = [round(x), round(y)];
      ears[grip.side as PuppetSide] = roots;
      marks.ears = ears;
    } else if (grip.kind === 'chest') { this.moveChest(x, y, grip.index); return; }
    this.write(marks);
  }

  // 胸は調整値(顔の幅に対する割合)で持つ。中心は首の中心から左右対称
  private moveChest(x: number, y: number, index: number) {
    let guide = this.renderer.chestGuide, w = this.renderer.landmarks.head.w;
    let cx = (guide.centers[0][0] + guide.centers[guide.centers.length - 1][0]) / 2, shoulder = guide.shoulder - 0.25 * w;
    let clamp = (key: keyof PuppetTuning, value: number) => Math.round(Math.min(TUNING_RANGE[key][1], Math.max(TUNING_RANGE[key][0], value)) * 100) / 100;
    if (index < 0) {
      let center = guide.centers[guide.centers.length - 1];
      this.host.patchTuning({ chestSize: clamp('chestSize', Math.hypot(x - center[0], y - center[1]) / w) });
    } else this.host.patchTuning({ chestX: clamp('chestX', Math.abs(x - cx) / w), chestY: clamp('chestY', (y - shoulder) / w) });
    this.show();
  }

  // ---- 保存 ----

  private save() {
    let tuning = this.host.tuningNow();
    let data = { format: 'p2d-marks', version: 1, marks: this.marks, chest: { chestX: tuning.chestX, chestY: tuning.chestY, chestSize: tuning.chestSize } };
    this.host.download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), this.host.fileName() + '-marks.json');
  }

  load(source: any) {
    if (!isMarks(source) || source.version !== 1) { this.host.message('目印の JSON ではありません(format: p2d-marks、version 1)'); return; }
    if (!this.puppet) { this.host.message('目印は、先に PSD か .p2d を開いてから読み込んでください'); return; }
    this.write(source.marks || {});
    let chest: any = source.chest || {}, values: Partial<PuppetTuning> = {};
    for (let key of ['chestX', 'chestY', 'chestSize'] as const) {
      if (typeof chest[key] === 'number' && Number.isFinite(chest[key])) values[key] = Math.min(TUNING_RANGE[key][1], Math.max(TUNING_RANGE[key][0], chest[key]));
    }
    if (Object.keys(values).length) this.host.patchTuning(values);
    this.show();
    this.host.message('目印を読み込みました');
  }

  // ---- 重ね描き ----

  draw(context: CanvasRenderingContext2D) {
    if (!this.active) return;
    let land = this.renderer.landmarks, ratio = window.devicePixelRatio || 1, [left, right] = this.lineEnds();
    let colors = Object.fromEntries(ITEMS.map(item => [item.kind, item.color]));
    let knob = (at: [number, number], color: string, square = false, size = 6) => {
      context.fillStyle = color; context.strokeStyle = '#000'; context.lineWidth = 1.5 * ratio;
      context.beginPath();
      if (square) context.rect(at[0] - size * ratio, at[1] - size * ratio, size * 2 * ratio, size * 2 * ratio);
      else context.arc(at[0], at[1], size * ratio, 0, Math.PI * 2);
      context.fill(); context.stroke();
    };
    let label = (at: [number, number], text: string, color: string) => {
      context.font = `${12 * ratio}px system-ui, sans-serif`;
      context.lineWidth = 3 * ratio; context.strokeStyle = 'rgba(0,0,0,.75)'; context.strokeText(text, at[0] + 9 * ratio, at[1] + 4 * ratio);
      context.fillStyle = color; context.fillText(text, at[0] + 9 * ratio, at[1] + 4 * ratio);
    };
    let line = (y: number, color: string, dashed: boolean) => {
      let a = this.screen(left, y), b = this.screen(right, y);
      context.strokeStyle = color; context.lineWidth = (dashed ? 1 : 2) * ratio;
      context.setLineDash(dashed ? [4 * ratio, 4 * ratio] : []);
      context.beginPath(); context.moveTo(...a); context.lineTo(...b); context.stroke();
      context.setLineDash([]);
    };
    // 自動の位置(動かしたときだけ、点線で)
    if (land.auto.jaw !== land.now.jaw) line(land.auto.jaw, colors.jaw, true);
    if (land.auto.neck !== land.now.neck) line(land.auto.neck, colors.neck, true);
    line(land.now.jaw, colors.jaw, false);
    line(land.now.neck, colors.neck, false);
    knob(this.screen(right, land.now.jaw), colors.jaw, true);
    label(this.screen(right, land.now.jaw), '顎', colors.jaw);
    knob(this.screen(right, land.now.neck), colors.neck, true);
    label(this.screen(right, land.now.neck), '首の付け根', colors.neck);
    if (land.auto.pivot[0] !== land.now.pivot[0] || land.auto.pivot[1] !== land.now.pivot[1]) {
      context.strokeStyle = colors.pivot; context.setLineDash([3 * ratio, 3 * ratio]); context.lineWidth = ratio;
      context.beginPath(); context.arc(...this.screen(land.auto.pivot[0], land.auto.pivot[1]), 5 * ratio, 0, Math.PI * 2); context.stroke();
      context.setLineDash([]);
    }
    let pivot = this.screen(land.now.pivot[0], land.now.pivot[1]);
    knob(pivot, colors.pivot);
    label(pivot, 'かしげる中心', colors.pivot);
    let chest = this.renderer.chestGuide, pose = this.renderer.pose;
    for (let center of chest.centers) {
      let at = this.screen(center[0], center[1]);
      context.strokeStyle = colors.chest; context.lineWidth = 1.5 * ratio;
      context.beginPath(); context.arc(at[0], at[1], chest.r * pose.scale, 0, Math.PI * 2); context.stroke();
      knob(at, colors.chest, false, 5);
    }
    let last = chest.centers[chest.centers.length - 1];
    knob(this.screen(last[0] + chest.r, last[1]), colors.chest, true, 5);
    label(this.screen(last[0] + chest.r, last[1]), '胸', colors.chest);
    for (let ear of land.ears) {
      ear.auto.forEach((root, index) => {
        let now = ear.roots[index];
        if (root[0] === now[0] && root[1] === now[1]) return;
        context.strokeStyle = colors.ears; context.setLineDash([3 * ratio, 3 * ratio]); context.lineWidth = ratio;
        context.beginPath(); context.arc(...this.screen(root[0], root[1]), 5 * ratio, 0, Math.PI * 2); context.stroke();
        context.setLineDash([]);
      });
      ear.roots.forEach((root, index) => {
        let at = this.screen(root[0], root[1]);
        knob(at, colors.ears, false, 5);
        if (index === 0) label(at, '耳の付け根', colors.ears);
      });
    }
  }
}
