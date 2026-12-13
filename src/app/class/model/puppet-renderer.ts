// 2Dの顔(.p2d)を Canvas 2D で動かして描く。three.js を使わない。
// 動きは VRM と同じ FaceMotion(まばたき・母音・眉・目線・首の向き)で受け取る。
// 閉じ目や口の形の絵がなくても動くように、パーツをずらす・切り抜く・寄せることで表す。
import { FaceMotion } from './face-motion';
import { Puppet, PuppetLayer, PuppetRole, PuppetSide } from './puppet-format';

interface Box { x: number; y: number; w: number; h: number; }

// 首を振ったときに、どれだけ横にずれるか(顔を 0 とした奥行き)。正は手前
const DEPTH: { [role in PuppetRole]: number } = {
  hairBack: -0.7, ear: -0.35, face: 0, neck: 0, blush: 0.25, nose: 0.55,
  lipUpper: 0.3, lipLower: 0.3, teethUpper: 0.3, teethLower: 0.3, tongue: 0.3, mouthInside: 0.3,
  eyeWhite: 0.3, iris: 0.3, pupil: 0.3, eyeHighlight: 0.3, lashUpper: 0.3, lashLower: 0.3, crease: 0.3,
  brow: 0.35, hairShadow: 0.4, hairSide: 0.3, hairFront: 0.5, hairHighlight: 0.5, hat: 0.3, body: 0,
};
const HEAD = new Set<PuppetRole>(Object.keys(DEPTH).filter(role => role !== 'body' && role !== 'neck') as PuppetRole[]);
const EYE = new Set<PuppetRole>(['eyeWhite', 'iris', 'pupil', 'eyeHighlight']);
const MOUTH = new Set<PuppetRole>(['mouthInside', 'teethUpper', 'teethLower', 'tongue']);
const HAIR = new Set<PuppetRole>(['hairFront', 'hairSide', 'hairBack']);
const COMPOSITE: { [blend: string]: GlobalCompositeOperation } = { normal: 'source-over', multiply: 'multiply', add: 'lighter', screen: 'screen' };

export interface PuppetView {
  zoom: number; // 0: 全身 〜 1: 顔のアップ
  time: number; // 秒
  delta: number;
}

export class PuppetRenderer {
  private layers: PuppetLayer[];
  private images: ImageBitmap[];
  private unit: number;     // 顔の幅を基準にした大きさ(試作で顔の幅 265px のときに 1)
  private head: Box;        // 顔まわり(ズームの基準)
  private whole: Box;       // 全体
  private pivot: { x: number, y: number }; // 首の付け根(首を傾ける中心)
  private eyes: { [side: string]: { white: number, box: Box, top: number, bottom: number, travel: number, upper: number } } = {};
  private mouth: { box: Box, centerX: number, lineY: number, width: number } = null;
  private chinShadow: { canvas: HTMLCanvasElement, x: number, y: number } = null; // 顎が首に落とす影(自動)
  private work: HTMLCanvasElement;
  private workContext: CanvasRenderingContext2D;
  private hairLag = 0;
  private hairVelocity = 0;

  constructor(puppet: Puppet) {
    this.layers = puppet.header.layers;
    this.images = puppet.images;
    let boxes = (test: (layer: PuppetLayer) => boolean) => union(this.layers.filter(test));
    this.whole = boxes(() => true) || { x: 0, y: 0, w: puppet.header.width, h: puppet.header.height };
    let face = boxes(layer => layer.role === 'face');
    let headBox = face || boxes(layer => HEAD.has(layer.role)) || this.whole;
    this.unit = Math.max(0.2, headBox.w / 265);
    // 顔に髪・帽子を少し足した範囲をアップの構図にする
    let around = boxes(layer => HEAD.has(layer.role) && layer.role !== 'hairBack' && layer.role !== 'hairSide') || headBox;
    this.head = expand(merge(headBox, { x: headBox.x, y: around.y, w: headBox.w, h: headBox.y + headBox.h - around.y }), 0.18);
    this.pivot = { x: headBox.x + headBox.w / 2, y: headBox.y + headBox.h * 0.98 };

    for (let side of ['L', 'R'] as PuppetSide[]) {
      let white = this.layers.findIndex(layer => layer.role === 'eyeWhite' && layer.side === side);
      let upper = this.layers.findIndex(layer => layer.role === 'lashUpper' && layer.side === side);
      let lower = this.find('lashLower', side);
      let eyeBox = boxes(layer => EYE.has(layer.role) && layer.side === side);
      if (!eyeBox) continue;
      let lash = 0 <= upper ? this.layers[upper] : null;
      let bottom = lower ? Math.min(eyeBox.y + eyeBox.h, lower.y + lower.h * 0.5) : eyeBox.y + eyeBox.h;
      let travel = lash ? (lower ? lower.y + lower.h * 0.35 : eyeBox.y + eyeBox.h * 0.85) - (lash.y + lash.h * 0.82) : 0;
      this.eyes[side] = { white: white, box: expand(eyeBox, 0.25), top: eyeBox.y, bottom: bottom, travel: Math.max(0, travel), upper: upper };
    }
    let upperLip = this.find('lipUpper', '');
    let lowerLip = this.find('lipLower', '');
    let lips = upperLip || lowerLip;
    if (lips) {
      let inside = boxes(layer => MOUTH.has(layer.role));
      this.mouth = {
        box: inside || lips, centerX: lips.x + lips.w / 2,
        lineY: upperLip ? upperLip.y + upperLip.h * 0.7 : lips.y, width: (upperLip || lips).w,
      };
    }
    this.work = document.createElement('canvas');
    this.workContext = this.work.getContext('2d');
    this.chinShadow = this.makeChinShadow();
  }

  // 顔の形を少し下にずらしてぼかし、首の形で切り抜いた影。描いた影が薄くても、顎と首の境目が分かるようにする
  private makeChinShadow(): { canvas: HTMLCanvasElement, x: number, y: number } {
    let faceIndex = this.layers.findIndex(layer => layer.role === 'face');
    let neckIndex = this.layers.findIndex(layer => layer.role === 'neck' && layer.blend === 'normal');
    if (faceIndex < 0 || neckIndex < 0) return null;
    let face = this.layers[faceIndex], neck = this.layers[neckIndex];
    let drop = face.h * 0.035;   // 影のずれ
    let soft = face.h * 0.05;    // ぼかしの幅
    let canvas = document.createElement('canvas');
    canvas.width = Math.ceil(neck.w);
    canvas.height = Math.ceil(neck.h);
    let context = canvas.getContext('2d');
    // 縮めてから戻すとぼける(ctx.filter が使えないブラウザでも同じ見た目になる)
    let small = document.createElement('canvas');
    let ratio = Math.min(1, 4 / Math.max(1, soft));
    small.width = Math.max(1, Math.ceil(neck.w * ratio));
    small.height = Math.max(1, Math.ceil(neck.h * ratio));
    let smallContext = small.getContext('2d');
    smallContext.imageSmoothingQuality = 'high';
    smallContext.drawImage(this.images[faceIndex], (face.x - neck.x) * ratio, (face.y - neck.y + drop) * ratio, face.w * ratio, face.h * ratio);
    smallContext.globalCompositeOperation = 'source-in';
    smallContext.fillStyle = 'rgb(196, 128, 124)';
    smallContext.fillRect(0, 0, small.width, small.height);
    context.imageSmoothingQuality = 'high';
    // 顎の影を描いたレイヤーがあれば、自動の影は控えめにする
    let drawn = this.layers.some(layer => layer.role === 'neck' && layer.blend === 'multiply');
    context.globalAlpha = drawn ? 0.35 : 0.75;
    context.drawImage(small, 0, 0, small.width, small.height, 0, 0, canvas.width, canvas.height);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(this.images[neckIndex], 0, 0);
    return { canvas: canvas, x: neck.x, y: neck.y };
  }

  get headBox(): Box { return this.head; }

  dispose() {
    for (let image of this.images) image.close?.();
    this.images = [];
  }

  draw(canvas: HTMLCanvasElement, motion: FaceMotion, view: PuppetView) {
    let context = canvas.getContext('2d');
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!this.images.length) return;

    // 構図: zoom 0 で全体、1 で顔のアップ
    let target = frame(this.whole, this.head, canvas.width, canvas.height, view.zoom);
    context.setTransform(target.scale, 0, 0, target.scale, target.x, target.y);
    context.imageSmoothingQuality = 'high';

    let m = toParameters(motion);
    let u = this.unit;
    // 髪は首の動きに少し遅れてついてくる(ばね)
    let dt = Math.min(0.05, Math.max(0.001, view.delta));
    let force = (m.yaw - this.hairLag) * 60 - this.hairVelocity * 8;
    this.hairVelocity += force * dt;
    this.hairLag += this.hairVelocity * dt;
    let lag = m.yaw - this.hairLag;

    let shiftX = m.yaw * 14 * u, shiftY = m.pitch * 9 * u;
    let doneEye: { [side: string]: boolean } = {};
    let doneMouth = false;

    for (let index = 0; index < this.layers.length; index++) {
      let layer = this.layers[index];
      let image = this.images[index];
      if (!image) continue;
      let role = layer.role;
      let isHead = HEAD.has(role);
      if (role === 'face' && this.chinShadow) {
        // 首と同じ動かし方で、顔の手前の段に描く(顔に隠れない、顎の下の部分だけが見える)
        let shadow = this.chinShadow;
        context.save();
        context.globalCompositeOperation = 'multiply';
        this.headTransform(context, m, 0.3, shiftX, shiftY);
        context.drawImage(shadow.canvas, shadow.x + shiftX * 0.1, shadow.y + shiftY * 0.15);
        context.restore();
      }
      context.save();
      context.globalAlpha = layer.opacity ?? 1;
      context.globalCompositeOperation = COMPOSITE[layer.blend] || 'source-over';
      if (isHead || role === 'neck') this.headTransform(context, m, role === 'neck' ? 0.3 : 1, shiftX, shiftY);
      let depth = DEPTH[role] ?? 0;
      let dx = isHead ? shiftX * depth : role === 'neck' ? shiftX * 0.1 : 0;
      let dy = isHead ? shiftY * depth : role === 'neck' ? shiftY * 0.15 : 0;

      if (EYE.has(role) && this.eyes[layer.side] && 0 <= this.eyes[layer.side].white) {
        if (!doneEye[layer.side]) this.drawEye(context, layer.side, m, dx, dy);
        doneEye[layer.side] = true;
      } else if (EYE.has(role)) {
        context.drawImage(image, layer.x + dx + m.gazeX * 7 * u, layer.y + dy + m.gazeY * 4 * u);
      } else if (role === 'lashUpper' && this.eyes[layer.side]) {
        let eye = this.eyes[layer.side];
        let open = layer.side === 'L' ? m.openL : m.openR;
        let fall = (1 - open) * eye.travel;
        context.translate(layer.x + dx, layer.y + layer.h + dy + fall);
        context.scale(1, 1 - (1 - open) * 0.5);
        context.drawImage(image, 0, -layer.h);
      } else if (MOUTH.has(role)) {
        if (!doneMouth) this.drawMouthInside(context, m, dx, dy);
        doneMouth = true;
      } else if (role === 'lipLower' && this.mouth) {
        context.drawImage(image, layer.x + dx, layer.y + dy + m.mouth * 24 * u);
      } else if (role === 'brow') {
        context.drawImage(image, layer.x + dx, layer.y + dy - m.browUp * 6 * u - (1 - Math.min(m.openL, m.openR)) * 2 * u);
      } else if (HAIR.has(role)) {
        let sway = -lag * 0.08 + Math.sin(view.time * 1.1 + layer.x * 0.01) * 0.006;
        context.translate(layer.x + layer.w / 2 + dx, layer.y + dy);
        context.rotate(sway);
        context.drawImage(image, -layer.w / 2, 0);
      } else {
        let breathe = role === 'body' ? Math.sin(view.time * 1.6) * 0.004 : 0;
        if (breathe) {
          let bottom = this.whole.y + this.whole.h;
          context.translate(0, bottom);
          context.scale(1, 1 + breathe);
          context.translate(0, -bottom);
        }
        context.drawImage(image, layer.x + dx, layer.y + dy);
      }
      context.restore();
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
  }

  private find(role: PuppetRole, side: PuppetSide): PuppetLayer {
    return this.layers.find(layer => layer.role === role && (!side || layer.side === side)) || null;
  }

  // 首の付け根を中心に傾け、少し横に動かす
  private headTransform(context: CanvasRenderingContext2D, m: Parameters, amount: number, shiftX: number, shiftY: number) {
    let { x, y } = this.pivot;
    context.translate(x + shiftX * 0.25 * amount, y + shiftY * 0.25 * amount);
    context.rotate(m.roll * amount);
    context.translate(-x, -y);
  }

  // 白目の形で虹彩・瞳孔・ハイライトを切り抜き、閉じた分だけ上から隠す
  private drawEye(context: CanvasRenderingContext2D, side: PuppetSide, m: Parameters, dx: number, dy: number) {
    let eye = this.eyes[side];
    let open = side === 'L' ? m.openL : m.openR;
    if (open <= 0.06) return;
    let box = eye.box;
    let width = Math.ceil(box.w), height = Math.ceil(box.h);
    if (this.work.width < width || this.work.height < height) {
      this.work.width = Math.max(this.work.width, width);
      this.work.height = Math.max(this.work.height, height);
    }
    let work = this.workContext;
    work.setTransform(1, 0, 0, 1, -box.x, -box.y);
    work.globalCompositeOperation = 'source-over';
    work.clearRect(box.x, box.y, box.w, box.h);
    let gx = m.gazeX * 7 * this.unit, gy = m.gazeY * 4 * this.unit;
    let parts: [PuppetRole, number, GlobalCompositeOperation][] = [
      ['eyeWhite', 0, 'source-over'], ['iris', 1, 'source-atop'], ['pupil', 1.05, 'source-atop'], ['eyeHighlight', 1.1, 'lighter'],
    ];
    for (let [role, follow, operation] of parts) {
      this.layers.forEach((layer, index) => {
        if (layer.role !== role || layer.side !== side) return;
        work.globalCompositeOperation = operation;
        work.drawImage(this.images[index], layer.x + gx * follow, layer.y + gy * follow);
      });
    }
    // まぶたが下りた分を消す
    let lid = eye.top + (1 - open) * (eye.bottom - eye.top);
    work.globalCompositeOperation = 'destination-in';
    work.fillRect(box.x, lid, box.w, box.y + box.h - lid);
    work.globalCompositeOperation = 'source-over';
    context.drawImage(this.work, 0, 0, width, height, box.x + dx, box.y + dy, width, height);
  }

  // 口の中は、開いた分だけの楕円で切り抜く
  private drawMouthInside(context: CanvasRenderingContext2D, m: Parameters, dx: number, dy: number) {
    if (!this.mouth || m.mouth <= 0.04) return;
    let u = this.unit;
    let open = m.mouth * 24 * u;
    let mouth = this.mouth;
    context.save();
    context.beginPath();
    let rx = mouth.width * 0.42 * (0.75 + 0.25 * m.mouth) * m.wide;
    let ry = Math.max(1, open * 0.55 + 2 * u);
    context.ellipse(mouth.centerX + dx, mouth.lineY + open * 0.5 + dy, rx, ry, 0, 0, Math.PI * 2);
    context.clip();
    this.layers.forEach((layer, index) => {
      if (!MOUTH.has(layer.role)) return;
      let image = this.images[index];
      context.globalCompositeOperation = COMPOSITE[layer.blend] || 'source-over';
      if (layer.role === 'mouthInside') {
        context.save();
        context.translate(layer.x + dx, mouth.lineY + dy);
        context.scale(1, Math.max(0.15, m.mouth));
        context.drawImage(image, 0, layer.y - mouth.lineY - 6 * u);
        context.restore();
      } else if (layer.role === 'teethUpper') {
        context.drawImage(image, layer.x + dx, layer.y + dy + 6 * u);
      } else if (layer.role === 'teethLower') {
        context.drawImage(image, layer.x + dx, layer.y + dy + open);
      } else {
        context.drawImage(image, layer.x + dx, layer.y + dy + open * 0.6);
      }
    });
    context.restore();
  }
}

interface Parameters {
  openL: number; openR: number; // 向かって左 / 右の目の開き 0〜1
  mouth: number; wide: number;
  browUp: number;
  gazeX: number; gazeY: number;
  yaw: number; pitch: number; roll: number;
}

// FaceMotion の左右は本人から見た側。本人の右目は、向かって左に見える
function toParameters(motion: FaceMotion): Parameters {
  let e = (name: string) => motion?.expressions?.[name] || 0;
  let clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value || 0));
  let mouth = clamp(e('aa') + e('oh') * 0.8 + e('ee') * 0.5 + e('ou') * 0.35 + e('ih') * 0.25);
  return {
    openL: 1 - clamp(motion?.blinkRight), openR: 1 - clamp(motion?.blinkLeft),
    mouth: mouth,
    wide: 1 + (e('ee') + e('ih')) * 0.15 - (e('ou') + e('oh')) * 0.25,
    browUp: clamp(e('brow_surprised') - e('brow_angry') * 0.8 + e('brow_sad') * 0.3, -1, 1),
    gazeX: clamp((motion?.eyeYaw || 0) / 25, -1, 1), gazeY: clamp((motion?.eyePitch || 0) / 20, -1, 1),
    yaw: clamp((motion?.headYaw || 0) / 30, -1, 1), pitch: clamp((motion?.headPitch || 0) / 20, -1, 1),
    roll: clamp(motion?.headRoll || 0, -25, 25) * Math.PI / 180 * 0.8,
  };
}

function union(layers: PuppetLayer[]): Box {
  if (!layers.length) return null;
  let left = Math.min(...layers.map(layer => layer.x));
  let top = Math.min(...layers.map(layer => layer.y));
  let right = Math.max(...layers.map(layer => layer.x + layer.w));
  let bottom = Math.max(...layers.map(layer => layer.y + layer.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function merge(a: Box, b: Box): Box {
  let left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
  return { x: left, y: top, w: Math.max(a.x + a.w, b.x + b.w) - left, h: Math.max(a.y + a.h, b.y + b.h) - top };
}

function expand(box: Box, ratio: number): Box {
  let mx = box.w * ratio, my = box.h * ratio;
  return { x: box.x - mx, y: box.y - my, w: box.w + mx * 2, h: box.h + my * 2 };
}

// 構図。全体(zoom 0)から顔のアップ(zoom 1)まで、拡大率は掛け算で、中心は直線で動かす
function frame(whole: Box, head: Box, width: number, height: number, zoom: number): { scale: number, x: number, y: number } {
  let t = Math.min(1, Math.max(0, zoom));
  let a = Math.min(width / whole.w, height / whole.h) * 0.96;
  let b = Math.min(width / head.w, height / head.h) * 0.96;
  let scale = a * Math.pow(b / a, t);
  let cx = whole.x + whole.w / 2 + (head.x + head.w / 2 - whole.x - whole.w / 2) * t;
  let cy = whole.y + whole.h / 2 + (head.y + head.h / 2 - whole.y - whole.h / 2) * t;
  return { scale: scale, x: width / 2 - cx * scale, y: height / 2 - cy * scale };
}
