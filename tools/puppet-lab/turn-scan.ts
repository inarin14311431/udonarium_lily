// 体の回転を 1 度ずつ調べる(E36)。時間も揺れも使わず、体を決まった角度に止めた絵を、1 度ずつ描いて、
//   ・スライダーと ◀ ▶ で、1 度ずつ見る
//   ・0〜終わりの角度を、順に描いて、前の角度からの変化・緑と赤の面積・輪郭の幅を、グラフにする(急に変わる角度が、山になる)
// 動いている最中の揺れ(呼吸・弾み・待機)が入らないので、同じ角度は、いつ見ても同じ絵になる。
import { FaceMotion } from '../../src/app/class/model/face-motion';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';

export interface TurnScanHost {
  renderer: () => PuppetRenderer;
  zoom: () => number;
}

const $ = (id: string) => document.getElementById(id);
let scanning = false;
// 調べている間は、試験ページの通常の描画を止める(通常の描画が、止めた姿勢を書き換えないように)
export const isScanning = () => scanning;
const wait = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const ZERO = { blinkLeft: 0, blinkRight: 0, expressions: {}, eyeYaw: 0, eyePitch: 0, headYaw: 0, headPitch: 0, headRoll: 0 } as FaceMotion;

export interface ScanRow {
  degree: number;
  change: number;   // 前の角度からの、絵の変化(1 画素あたりの平均、0〜255)
  green: number;    // 緑の画素数(下半分)
  red: number;      // 赤の画素数(下半分)
  widths: number[]; // 輪郭の幅(顔の幅ではなく、画面の画素)。高さ 55%・70%・85% のところ
}

function stillAt(renderer: PuppetRenderer, canvas: HTMLCanvasElement, degree: number, zoom: number) {
  renderer.heldBody = degree ? { twist: degree } : null;
  for (let i = 0; i < 2; i++) renderer.draw(canvas, ZERO, { zoom: zoom, time: 0, delta: 0, reference: false });
}

function measure(data: ImageData): { green: number, red: number, widths: number[], flat: Uint8Array } {
  let { width: w, height: h } = data, d = data.data, green = 0, red = 0;
  let flat = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let i = (y * w + x) * 4, a = d[i + 3] / 255, r = d[i] * a + 255 * (1 - a), g = d[i + 1] * a + 255 * (1 - a), b = d[i + 2] * a + 255 * (1 - a), o = (y * w + x) * 3;
    flat[o] = r; flat[o + 1] = g; flat[o + 2] = b;
    if (h * 0.5 <= y) {
      if (130 < g && r < 130 && b < 80) green++;
      else if (150 < r && g < 70 && b < 80) red++;
    }
  }
  let widths = [0.55, 0.7, 0.85].map(fraction => {
    let y = Math.min(h - 1, Math.floor(h * fraction)), left = -1, right = -1;
    for (let x = 0; x < w; x++) if (128 < d[(y * w + x) * 4 + 3]) { if (left < 0) left = x; right = x; }
    return left < 0 ? 0 : right - left;
  });
  return { green: green, red: red, widths: widths, flat: flat };
}

function plot(canvas: HTMLCanvasElement, rows: ScanRow[], title: string, pick: (row: ScanRow) => number[], colors: string[], mark?: (row: ScanRow, index: number) => boolean) {
  let g = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  g.clearRect(0, 0, w, h);
  let series = colors.map((_, k) => rows.map(row => pick(row)[k]));
  let max = Math.max(1e-9, ...series.flat()), min = Math.min(0, ...series.flat());
  g.fillStyle = '#555'; g.font = '11px sans-serif'; g.fillText(`${title}  (最大 ${Math.round(max * 10) / 10})`, 4, 12);
  let at = (i: number) => 6 + i / Math.max(1, rows.length - 1) * (w - 12);
  g.strokeStyle = '#ddd'; rows.forEach((row, i) => { if (row.degree % 12 === 0) { g.beginPath(); g.moveTo(at(i), 16); g.lineTo(at(i), h - 12); g.stroke(); g.fillStyle = '#888'; g.fillText(row.degree + '°', at(i) - 8, h - 1); } });
  series.forEach((values, k) => {
    g.strokeStyle = colors[k]; g.beginPath();
    values.forEach((value, i) => { let y = h - 14 - (value - min) / (max - min || 1) * (h - 32); if (i) g.lineTo(at(i), y); else g.moveTo(at(i), y); });
    g.stroke();
  });
  if (mark) rows.forEach((row, i) => { if (mark(row, i)) { g.fillStyle = '#d03a1a'; g.beginPath(); g.arc(at(i), h - 14 - (series[0][i] - min) / (max - min || 1) * (h - 32), 3, 0, 7); g.fill(); } });
}

export function initTurnScan(host: TurnScanHost) {
  let slider = $('scandeg') as HTMLInputElement, label = $('scanlabel'), info = $('scaninfo'), view = $('scanview') as HTMLCanvasElement;
  let last: ScanRow[] = null, busy = false;
  let ready = () => {
    let renderer = host.renderer();
    if (!renderer) { info.textContent = '先に PSD か .p2d を開いてください'; return null; }
    return busy ? null : renderer;
  };
  let show = (degree: number) => {
    let renderer = ready(); if (!renderer) return;
    degree = Math.max(0, Math.min(Number(slider.max), Math.round(degree)));
    slider.value = String(degree); label.textContent = degree + '°';
    scanning = true;
    try {
      let stage = $('stage') as HTMLCanvasElement;
      view.width = stage.width; view.height = stage.height;
      stillAt(renderer, view, degree, host.zoom());
      let row = last?.find(item => item.degree === degree);
      info.textContent = row ? `${degree}°  前の角度からの変化 ${row.change.toFixed(1)}  緑 ${row.green} px  赤 ${row.red} px  輪郭の幅 ${row.widths.join(' / ')} px` : `${degree}°(体を止めた絵。揺れなし)`;
    } finally { scanning = false; renderer.heldBody = null; }
  };
  slider.oninput = () => show(Number(slider.value));
  $('scanprev').onclick = () => show(Number(slider.value) - 1);
  $('scannext').onclick = () => show(Number(slider.value) + 1);
  $('scanrun').onclick = async () => {
    let renderer = ready(); if (!renderer) return;
    busy = true; scanning = true;
    let to = Number(($('scanto') as HTMLInputElement).value) || 48;
    try {
      let stage = $('stage') as HTMLCanvasElement, rows: ScanRow[] = [], prev: Uint8Array = null;
      let canvas = document.createElement('canvas'); canvas.width = stage.width; canvas.height = stage.height;
      let area = (flat: Uint8Array) => flat; // 全体を比べる(体を回すと、頭も動くため)
      for (let degree = 0; degree <= to; degree++) {
        info.textContent = `調べています… ${degree} / ${to}°`;
        await wait();
        stillAt(renderer, canvas, degree, host.zoom());
        let data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), found = measure(data), flat = area(found.flat), change = 0;
        if (prev) {
          let sum = 0, start = Math.floor(flat.length * 0.4 / 3) * 3;
          for (let i = start; i < flat.length; i++) sum += Math.abs(flat[i] - prev[i]);
          change = sum / (flat.length - start);
        }
        prev = flat;
        rows.push({ degree: degree, change: change, green: found.green, red: found.red, widths: found.widths });
      }
      last = rows; (window as any).__turnScan = rows;
      let median = [...rows.slice(1).map(row => row.change)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] || 0;
      let spikes = rows.filter(row => row.degree && 2 * median < row.change && 0.3 < row.change).map(row => row.degree);
      info.textContent = `調べました(0〜${to}°、1 度ずつ)。変化の中央値 ${median.toFixed(2)}。中央値の 2 倍を超えて、急に変わった角度: ${spikes.length ? spikes.join('°, ') + '°' : 'なし'}`;
      plot($('scangraph1') as HTMLCanvasElement, rows, '前の角度からの変化(山=急に変わる角度)', row => [row.change], ['#d03a1a'], row => row.degree && 2 * median < row.change && 0.3 < row.change);
      plot($('scangraph2') as HTMLCanvasElement, rows, '緑(青) と 赤(赤) の面積 px', row => [row.green, row.red], ['#2a9d2a', '#d03a1a']);
      plot($('scangraph3') as HTMLCanvasElement, rows, '輪郭の幅 px(高さ 55%・70%・85%)', row => row.widths, ['#1a6fd0', '#888', '#d09a1a']);
    } finally { busy = false; scanning = false; renderer.heldBody = null; }
    show(Number(slider.value));
  };
  for (let id of ['scangraph1', 'scangraph2', 'scangraph3']) {
    let canvas = $(id) as HTMLCanvasElement;
    canvas.onclick = event => {
      if (!last) return;
      let box = canvas.getBoundingClientRect(), x = (event.clientX - box.left) / box.width * canvas.width;
      show(last[Math.max(0, Math.min(last.length - 1, Math.round((x - 6) / (canvas.width - 12) * (last.length - 1))))].degree);
    };
  }
}
