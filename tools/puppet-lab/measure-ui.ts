// 動きの測定(E25)。実際の時間を使わず、1/60 秒ずつ決まった刻みで動かして、体の目印の点の軌跡を数字にする。
// 録画のコマ落ちや、画面の描画の遅れに左右されない。計算は src/app/class/model/puppet-measure.ts。
import { HEAD_GESTURES, withGesture } from '../../src/app/class/model/head-gesture-data';
import { FaceMotion } from '../../src/app/class/model/face-motion';
import { PuppetRenderer } from '../../src/app/class/model/puppet-renderer';
import { PuppetTuning } from '../../src/app/class/model/puppet-tuning';
import { followOf, MoveStat, relative, summarize, Tracks } from '../../src/app/class/model/puppet-measure';

export interface MeasureHost {
  renderer: () => PuppetRenderer;
  tuning: () => PuppetTuning;
  patch: (values: Partial<PuppetTuning>) => void;
  gestureChoices: () => { id: string, label: string }[];
}

const STEP = 1 / 60, START = 100, WARM = 2.5, TAIL = 0.8;
const $ = (id: string) => document.getElementById(id);
let measuring = false;
// 測っている間は、試験ページの通常の描画を止める(通常の描画が、測定の途中の状態を書き換えないように)
export const isMeasuring = () => measuring;
const wait = () => new Promise<void>(resolve => setTimeout(resolve, 0));

// 原因探しで「切る」まとまり。キーが調整値に無ければ飛ばす
const GROUPS: { label: string, keys: (keyof PuppetTuning)[], body?: boolean }[] = [
  { label: '呼吸', keys: ['breathDepth', 'breathSwell', 'chestSway', 'shoulderFollow', 'bodyBreath', 'headBreath'] },
  { label: '全身の弾み', keys: ['hopBeat', 'hopReact', 'hopSway'] },
  { label: '首や表情への体の追従', keys: ['bodyTurn', 'bodyMood', 'gazeTurn', 'gazeWander'] },
  { label: '腕の遅れ・袖・物理', keys: ['armSwing', 'armFollow', 'sleeveSway', 'armHair'] },
  { label: '体の芯の流れ・回した絵', keys: ['spineFlow', 'bodyArt', 'turnFade', 'turnWarp', 'turnColor', 'turnMix', 'turnNeck', 'bodyDepth', 'turnBreath', 'bodyHead', 'bodyEyes'] },
  { label: '髪の揺れ', keys: ['hairSway', 'hairCommon', 'hairLocal', 'hairDrag'] },
  { label: 'しぐさの体の動き', keys: [], body: true },
];

const baseMotion = (): FaceMotion => ({
  blinkLeft: 0, blinkRight: 0, expressions: {}, eyeYaw: 0, eyePitch: 0, headYaw: 0, headPitch: 0, headRoll: 0,
} as FaceMotion);

async function run(renderer: PuppetRenderer, id: string, noBody: boolean, moving: boolean, progress: (text: string) => void): Promise<{ tracks: Tracks, from: number, to: number } | null> {
  renderer.resetMotion();
  let item = HEAD_GESTURES.find(entry => entry.id === id);
  let canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  let frame = (t: number, motion: FaceMotion) => renderer.draw(canvas, motion, { zoom: 0, time: START + t, delta: STEP, reference: false } as any, {});
  for (let i = 0, n = Math.round(WARM / STEP); i < n; i++) { // 動かす前に、止まった状態へなじませる
    frame(i * STEP, baseMotion());
    if (i % 60 === 59) await wait();
  }
  if (!renderer.probe()) return null;
  let names = Object.keys(renderer.probe().points), unit = renderer.probe().unit;
  let still: { [name: string]: number[][] } = Object.fromEntries(names.map(name => [name, []]));
  for (let i = 0; i < 30; i++) { // 基準の位置: 止まっている間の平均
    frame(WARM + i * STEP, baseMotion());
    let now = renderer.probe().points;
    for (let name of names) still[name].push(now[name]);
  }
  let base = Object.fromEntries(names.map(name => [name, [0, 1].map(axis => still[name].reduce((sum, point) => sum + point[axis], 0) / still[name].length)]));
  let raw: { [name: string]: number[][] } = Object.fromEntries(names.map(name => [name, []]));
  let frames = Math.round((item.seconds + TAIL) / STEP), at = WARM + 30 * STEP;
  for (let i = 0; i < frames; i++) {
    let t = i * STEP, motion = moving && t < item.seconds ? withGesture(baseMotion(), item, t) : baseMotion();
    if (noBody) delete motion.body;
    frame(at + t, motion);
    let now = renderer.probe().points;
    for (let name of names) raw[name].push(now[name]);
    if (i % 60 === 59) { progress(`測っています(${Math.round(i / frames * 100)}%)`); await wait(); }
  }
  let tracks: Tracks = { unit: unit, x: {}, y: {} };
  for (let name of names) {
    tracks.x[name] = relative(raw[name].map(point => point[0]), base[name][0], unit);
    tracks.y[name] = relative(raw[name].map(point => point[1]), base[name][1], unit);
  }
  // しぐさの間だけを数える(あとの静かな間は含めない)。長いしぐさは、始めの 0.9 秒を除く(いつもの拍の弾みが、しぐさの始めに終わりきるまで)
  return { tracks: tracks, from: item.seconds < 2.5 ? 0 : Math.round(0.9 / STEP), to: Math.round(item.seconds / STEP) };
}

// しぐさによる動き = しぐさをしたときの軌跡 − 何もしないときの軌跡。呼吸や弾みなど、いつも動いている分を引いて、しぐさが起こした動きだけにする
// (同じ状態から同じ時刻で動かすので、いつも動いている分は同じになり、引ける)
async function net(renderer: PuppetRenderer, id: string, noBody: boolean, progress: (text: string) => void): Promise<{ net: Tracks, still: Tracks, moved: Tracks, from: number, to: number } | null> {
  let still = await run(renderer, id, noBody, false, text => progress('何もしないとき ' + text));
  let moved = await run(renderer, id, noBody, true, text => progress('しぐさ ' + text));
  if (!still || !moved) return null;
  let out: Tracks = { unit: moved.tracks.unit, x: {}, y: {} };
  for (let name of Object.keys(moved.tracks.x)) for (let axis of ['x', 'y'] as const) out[axis][name] = moved.tracks[axis][name].map((value, i) => value - still.tracks[axis][name][i]);
  return { net: out, still: still.tracks, moved: moved.tracks, from: moved.from, to: moved.to };
}

const LABEL: { [name: string]: string } = {
  neck: '首の付け根', chestU: '芯: 胸の上', chestC: '胸の中心', chestM: '芯: 腹', chestL: '胸の左端(輪郭。画面の左)', chestR: '胸の右端(輪郭)', shoulderL: '左肩(画面の左)', shoulderR: '右肩',
  waist: '腰', hemL: '裾の左', hemR: '裾の右', head: '顔の中心',
  hairFrontTip: '揺れもの: 前髪の毛先', hairSideTipL: '揺れもの: 横髪の毛先(画面の左)', hairSideTipR: '揺れもの: 横髪の毛先(画面の右)', hairBackTip: '揺れもの: 後ろ髪の毛先', earTipL: '揺れもの: 耳の先(画面の左)', earTipR: '揺れもの: 耳の先(画面の右)',
};
const fixed = (value: number) => (Math.round(value * 100) / 100).toFixed(2);
const swayText = (stat: MoveStat) => stat.center < 0.05 ? '体の中心がほとんど動いていません' :
  stat.sway < 0.35 ? 'ひねりに近い(中心が動き、輪郭は動かない)' : 0.7 < stat.sway ? '横揺れに近い(輪郭ごと動く)' : 'ひねりと横揺れの中間';

function cell(text: string, header = false) {
  let td = document.createElement(header ? 'th' : 'td');
  td.textContent = text;
  td.style.cssText = 'padding:1px 6px;text-align:' + (header ? 'left' : 'right') + ';border-bottom:1px solid #ddd;font-weight:' + (header ? '600' : '400');
  return td;
}

function graph(canvas: HTMLCanvasElement, tracks: Tracks, name: string) {
  let g = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  g.clearRect(0, 0, w, h);
  let xs = tracks.x[name], ys = tracks.y[name], limit = Math.max(0.5, ...xs.map(Math.abs), ...ys.map(Math.abs));
  g.strokeStyle = '#bbb'; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  for (let [values, color] of [[xs, '#1a6fd0'], [ys, '#d03a1a']] as [number[], string][]) {
    g.strokeStyle = color; g.beginPath();
    values.forEach((value, i) => { let px = i / Math.max(1, values.length - 1) * w, py = h / 2 - value / limit * (h / 2 - 4); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
    g.stroke();
  }
  g.fillStyle = '#555'; g.font = '11px sans-serif';
  g.fillText(`青: 横(右が正)  赤: 上下(下が正)   縦の幅 ±${fixed(limit)}%`, 4, 12);
}

export function initMeasure(host: MeasureHost) {
  let select = $('measuregesture') as HTMLSelectElement, point = $('measurepoint') as HTMLSelectElement, out = $('measureout'), now = $('measurenow');
  let last: Tracks = null, busy = false;
  select.append(...host.gestureChoices().map(choice => Object.assign(document.createElement('option'), { value: choice.id, textContent: choice.label })));
  select.value = 'wave';
  point.append(...Object.entries(LABEL).map(([name, text]) => Object.assign(document.createElement('option'), { value: name, textContent: text })));
  point.value = 'shoulderL';
  point.onchange = () => { if (last) graph($('measuregraph') as HTMLCanvasElement, last, point.value); };
  let ready = () => {
    let renderer = host.renderer();
    if (!renderer) { now.textContent = '先に PSD か .p2d を開いてください'; return null; }
    if (busy) return null;
    return renderer;
  };
  $('measurego').onclick = async () => {
    let renderer = ready(); if (!renderer) return;
    busy = true; measuring = true; out.replaceChildren();
    try {
      let result = await net(renderer, select.value, false, text => now.textContent = text);
      if (!result) { now.textContent = '体の目印が取れませんでした(絵を開き直してください)'; return; }
      last = result.net;
      let stat = summarize(last, result.from, result.to), ambient = summarize(result.still, result.from, result.to), actual = summarize(result.moved, result.from, result.to);
      now.textContent = `測りました(${select.selectedOptions[0].textContent})。数字は顔の幅に対する % です。長いしぐさは、始めの 0.9 秒を除いて数えます`;
      let lines = [
        `実際の肩の動き(見た目そのまま): 最大 ${fixed(actual.shoulder)}%、小刻みな震え ${fixed(actual.shoulderTremor)}%。何もしないときの肩の動き(呼吸・弾み): ${fixed(ambient.shoulder)}%`,
        `しぐさが足した肩の動き(しぐさ − 何もしない時): 最大 ${fixed(stat.shoulder)}%`,
        `体の揺れ方: 中心 ${fixed(stat.center)}%、輪郭 ${fixed(stat.outline)}% → ${swayText(stat)}`,
      ];
      for (let line of lines) out.append(Object.assign(document.createElement('div'), { textContent: line }));
      let table = document.createElement('table');
      table.style.cssText = 'border-collapse:collapse;margin-top:4px;font-size:12px';
      let head = document.createElement('tr');
      for (let title of ['目印', '横の動き', '上下の動き', '横の震え', '上下の震え']) head.append(cell(title, true));
      table.append(head);
      for (let row of stat.points) {
        let tr = document.createElement('tr');
        tr.append(cell(LABEL[row.name] || row.name, true), cell(fixed(row.rangeX)), cell(fixed(row.rangeY)), cell(fixed(row.tremorX)), cell(fixed(row.tremorY)));
        table.append(tr);
      }
      out.append(table);
      // 揺れもの(毛先・耳の先)が、頭に対して、どれだけ振れ、どれだけ遅れ、どれだけで収まるか(実際の動き)。目標の目安は、動画の研究メモ(揺れもの研究_pino_live2d.md)
      let followers = Object.keys(result.moved.x).filter(name => /Tip/.test(name));
      if (followers.length && result.moved.x.head) {
        let follow = document.createElement('table');
        follow.style.cssText = 'border-collapse:collapse;margin-top:6px;font-size:12px';
        let top = document.createElement('tr');
        for (let title of ['揺れもの(頭に対して)', '振れ幅の倍率', '頭からのずれ(倍率)', '遅れ(秒)', '止まってから収まる(秒)']) top.append(cell(title, true));
        follow.append(top);
        for (let name of followers) {
          let stat = followOf(result.moved.x.head, result.moved.x[name], result.from, result.to), tr = document.createElement('tr');
          tr.append(cell(LABEL[name] || name, true), cell(fixed(stat.ratio) + ' 倍'), cell(fixed(stat.swing) + ' 倍'), cell(fixed(stat.lag)), cell(0.79 < stat.settle ? '0.8 以上' : fixed(stat.settle)));
          follow.append(tr);
        }
        out.append(follow, Object.assign(document.createElement('div'), { className: 'hint', textContent: '目標の目安(動画): 先のほうは、頭の約 3 倍(頭からのずれは、約 2 倍)、遅れ 約 0.1〜0.2 秒、止めてから 約 0.5〜1 秒で収まる(1〜2 往復)。前髪の根元に近い所は、もっと小さい' }));
      }
      graph($('measuregraph') as HTMLCanvasElement, last, point.value);
    } finally { busy = false; measuring = false; }
  };
  $('measurecause').onclick = async () => {
    let renderer = ready(); if (!renderer) return;
    busy = true; measuring = true; out.replaceChildren();
    let original = host.tuning();
    try {
      let rows: { label: string, stat: MoveStat, ambient: MoveStat, actual: MoveStat }[] = [];
      let plan: { label: string, off: Partial<PuppetTuning>, noBody: boolean }[] = [{ label: 'いまのまま', off: {}, noBody: false }];
      for (let group of GROUPS) plan.push({ label: group.label + 'を切る', off: Object.fromEntries(group.keys.filter(key => key in original).map(key => [key, 0])), noBody: !!group.body });
      plan.push({ label: 'ぜんぶ切る', off: Object.assign({}, ...plan.slice(1).map(item => item.off)), noBody: true });
      for (let [i, item] of plan.entries()) {
        host.patch({ ...original, ...item.off });
        let result = await net(renderer, select.value, item.noBody, text => now.textContent = `原因を探しています(${i + 1}/${plan.length}) ${item.label}: ${text}`);
        if (!result) { now.textContent = '体の目印が取れませんでした'; return; }
        rows.push({ label: item.label, stat: summarize(result.net, result.from, result.to), ambient: summarize(result.still, result.from, result.to), actual: summarize(result.moved, result.from, result.to) });
        if (i === 0) last = result.net;
      }
      now.textContent = `原因探しが終わりました(${select.selectedOptions[0].textContent})。数字は顔の幅に対する % です。切ると下がるものが、そのしぐさの動きの原因です。「何もしない時」は、呼吸・弾みなど、しぐさと関係なくいつも動いている分です`;
      let table = document.createElement('table');
      table.style.cssText = 'border-collapse:collapse;margin-top:4px;font-size:12px';
      let head = document.createElement('tr');
      for (let title of ['切ったもの', '実際の肩の動き', '肩の震え', 'しぐさの胸の中心', 'しぐさの輪郭', '揺れ方(0 ひねり〜1 横揺れ)', '何もしない時の肩の動き']) head.append(cell(title, true));
      table.append(head);
      let base = rows[0].stat;
      let diff = (value: number, was: number) => was > 0.01 ? `${fixed(value)}(${value < was ? '' : '+'}${Math.round((value - was) / was * 100)}%)` : fixed(value);
      for (let row of rows) {
        let tr = document.createElement('tr'), s = row.stat;
        tr.append(cell(row.label, true), cell(diff(row.actual.shoulder, rows[0].actual.shoulder)), cell(diff(row.actual.shoulderTremor, rows[0].actual.shoulderTremor)), cell(diff(s.center, base.center)), cell(diff(s.outline, base.outline)), cell(fixed(s.sway)), cell(fixed(row.ambient.shoulder)));
        table.append(tr);
      }
      out.append(table);
      graph($('measuregraph') as HTMLCanvasElement, last, point.value);
    } finally { host.patch(original); busy = false; measuring = false; }
  };
}
