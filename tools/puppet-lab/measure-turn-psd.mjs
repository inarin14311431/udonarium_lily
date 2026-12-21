// 体の回転の絵の「輪郭の寸法」を、PSD の画素から測る(E35)。measure-turn.mjs が箱だけを見るのに対し、
// こちらは、胴の輪郭を、決まった高さごとに測る。顔の幅を 1 として、回転の中心(root_anchor の x)から、左端・右端までの距離を出す。
// 使い方: node tools/puppet-lab/measure-turn-psd.mjs <psd> <manifest.json> [R|L] [部位(既定 garment_chest)]
import fs from 'node:fs';
import { readPsd, initializeCanvas } from 'ag-psd';
// ag-psd は、画素を読むのに canvas の部品を要求する。画素の入れ物だけ作る代用品を渡す
initializeCanvas(
  (w, h) => ({ width: w, height: h, getContext: () => ({ createImageData: (a, b) => ({ width: a, height: b, data: new Uint8ClampedArray(a * b * 4) }), putImageData() {}, getImageData: () => null }) }),
  (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
);
const [psdPath, manPath, dirArg, partArg] = process.argv.slice(2);
if (!psdPath || !manPath) { console.error('PSD と manifest を指定してください'); process.exit(1); }
const dir = (dirArg || 'R').toUpperCase(), part = partArg || 'garment_chest';
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'));
const byId = new Map(man.parts.map(p => [p.id, p]));
const fw = byId.get('face_skin').bbox[2];
const psd = readPsd(fs.readFileSync(psdPath), { skipCompositeImageData: true, skipThumbnail: true, useImageData: true });
const layers = new Map();
(function walk(ls) { for (const l of ls ?? []) { if (l.children) walk(l.children); else layers.set(l.name, l); } })(psd.children);
const stages = [];
const front = byId.get('garment_body');
for (const p of man.parts) {
  if (p.turn?.direction === dir && p.id.replace(/__turn_[RL]\d*$/, '') === part) stages.push([p.turn.degrees, p.id]);
}
stages.sort((a, b) => a[0] - b[0]);
if (part === 'garment_chest') stages.unshift([0, 'garment_body']);
const anchorX = 1038;
const W = psd.width;
function edges(layerName) {
  const l = layers.get(layerName); if (!l?.imageData) return null;
  const { data, width: w, height: h } = l.imageData; const ox = l.left, oy = l.top;
  // 透明は、レイヤーマスクに入っていることがある(R23 以降の描き起こしの多く)。マスクも掛けて、実際に見える画素で測る
  const m = l.mask && l.mask.imageData && !l.mask.disabled ? l.mask : null;
  const mw = m ? m.imageData.width : 0, mdef = m ? (m.defaultColor ?? 0) : 255;
  const alpha = (x, y) => {
    let a = data[(y * w + x) * 4 + 3];
    if (m) {
      const mx = ox + x - m.left, my = oy + y - m.top;
      const inside = mx >= 0 && my >= 0 && mx < mw && my < m.imageData.height;
      const mv = inside ? m.imageData.data[(my * mw + mx) * 4] : mdef;
      a = a * mv / 255;
    }
    return a;
  };
  const rows = new Map();
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (alpha(x, y) > 128) { if (a < 0) a = x; b = x; }
    if (a >= 0) rows.set(oy + y, [ox + a, ox + b]);
  }
  return rows;
}
// 上半身の全体の輪郭(胴 + 両腕)。胴の絵だけでは、袖の下に隠れた部分が分からないので、腕の絵も重ねた幅を、段階ごとに出す
const BODY = ['garment_chest', 'arm_upper_L', 'arm_upper_R', 'arm_lower_L', 'arm_lower_R'];
function silhouette(d) {
  const sets = BODY.map(b => {
    let name = d === 0 ? (b === 'garment_chest' ? 'garment_body' : b) : `${b}__turn_${dir}${d}`;
    if (d !== 0 && !layers.has(name)) name = `${b}__turn_${dir}`;           // 12° は、番号なしの名前
    if (d !== 0 && !layers.has(name)) name = b === 'garment_chest' ? 'garment_body' : b;
    return edges(name);
  });
  const rows = new Map();
  for (const r of sets) for (const [y, e] of r ?? []) { const c = rows.get(y); rows.set(y, c ? [Math.min(c[0], e[0]), Math.max(c[1], e[1])] : [...e]); }
  return rows;
}
// 測る高さ: 襟のすぐ下の肩の上端から、画面の下端までを、顔の幅の 0.5 刻み
const ys = [];
for (let k = 0; k <= 8; k++) ys.push(Math.round(fw * (1.8 + 0.3 * k)));
console.log(`顔の幅=${fw}px 回転の中心 x=${anchorX}  各高さの [左端 / 右端] = 中心からの距離(顔の幅=1。左は負)`);
console.log('高さ(顔の幅): ' + ys.map(y => (y / fw).toFixed(1).padStart(12)).join(''));
const result = {};
for (const [d, id] of stages) {
  const r = edges(id); if (!r) { console.log(String(d).padStart(2) + '° (画素なし ' + id + ')'); continue; }
  const top = Math.min(...r.keys());
  const cells = ys.map(y => { const e = r.get(y); return e ? `${((e[0] - anchorX) / fw).toFixed(2)}/${((e[1] - anchorX) / fw).toFixed(2)}`.padStart(12) : '           -'; });
  console.log(String(d).padStart(2) + '° ' + cells.join('') + `  肩の上端=${(top / fw).toFixed(2)}`);
  result[d] = Object.fromEntries(ys.map(y => [(y / fw).toFixed(1), r.get(y) ? [+((r.get(y)[0] - anchorX) / fw).toFixed(3), +((r.get(y)[1] - anchorX) / fw).toFixed(3)] : null]));
}
// 上半身の全体の「見かけの角度」。正面の幅 W0 に対して、同じ高さの幅が、W0·sqrt(cos²θ + DB²·sin²θ) になるとして、逆算する。
// DB(全体の奥行き比)は、ライラの、承認済みの 48° に合わせて 0.67(環境変数 DEPTH_BODY で変更)。
const DB = +(process.env.DEPTH_BODY || 0.67), sil = new Map(), HS = ys.slice(1, 8);   // 襟の下〜裾の手前
for (const [d] of stages) sil.set(d, silhouette(d));
const wid = (r, y) => { const e = r.get(y); return e ? e[1] - e[0] : null; };
console.log('\n上半身の全体(胴 + 両腕)の輪郭 [左端/右端]');
for (const [d] of stages) { const r = sil.get(d); console.log(String(d).padStart(2) + '° ' + ys.map(y => { const e = r.get(y); return e ? `${((e[0] - anchorX) / fw).toFixed(2)}/${((e[1] - anchorX) / fw).toFixed(2)}`.padStart(12) : '           -'; }).join('')); }
console.log(`\n全体の幅 [実測 / 物差し](奥行き比 ${DB})。物差しから ±0.15 を超えたら ※`);
console.log('高さ(顔の幅): ' + HS.map(y => (y / fw).toFixed(1).padStart(14)).join(''));
const app = [];
for (const [d] of stages) {
  if (d === 0) continue;
  const th = d * Math.PI / 180, es = [];
  const cells = HS.map(y => {
    const w0 = wid(sil.get(0), y), w = wid(sil.get(d), y); if (!w0 || !w) return '             -';
    const tgt = w0 * Math.hypot(Math.cos(th), DB * Math.sin(th));
    const r = (w / w0) ** 2, s2 = (1 - r) / (1 - DB * DB);
    es.push(Math.asin(Math.sqrt(Math.min(1, Math.max(0, s2)))) * 180 / Math.PI);
    const dev = (w - tgt) / fw;
    return `${(w / fw).toFixed(2)}/${(tgt / fw).toFixed(2)}${Math.abs(dev) > 0.15 ? '※' : ' '}`.padStart(14);
  });
  es.sort((x, y) => x - y);
  const med = es.length ? es[Math.floor(es.length / 2)] : NaN;
  app.push(`${d}°→${isNaN(med) ? '-' : med.toFixed(0)}°`);
  console.log(String(d).padStart(2) + '°          ' + cells.join(''));
}
console.log('\n見かけの角度(段階の名前 → 全体の幅から逆算): ' + app.join('  ') + '\n  名前どおりに、12°刻みで増えていけば合格。行ったり来たりするのは、段階の間の二重像と、切り替えの乱れの原因');
// 物差し: 胴を、横長の楕円の筒と見なして、各角度で、輪郭の幅が、どのくらいになるはずかを出す(奥行き比 DEPTH = 前後の厚み / 左右の幅。ライラの、承認済みの 48° に合わせて 0.70)。
// 幅(θ) = sqrt((W cosθ)^2 + (DEPTH·W sinθ)^2)。W は、正面(0°)の、同じ高さの幅。ずれが TOL を超えた所に ※ を付ける。
const DEPTH = +(process.env.DEPTH || 0.70), TOL = +(process.env.TOL || 0.10);
if (result[0]) {
  console.log(`\n物差し(奥行き比 ${DEPTH}、許容 ±${TOL}): 角度ごとの、幅の「実測 − 物差し」(顔の幅=1)。※ = 許容を超えた`);
  console.log('高さ(顔の幅): ' + ys.map(y => (y / fw).toFixed(1).padStart(10)).join(''));
  for (const d of Object.keys(result).map(Number).filter(d => d > 0)) {
    const th = d * Math.PI / 180;
    const cells = ys.map(y => {
      const k = (y / fw).toFixed(1), f0 = result[0][k], a = result[d][k];
      if (!f0 || !a) return '         -';
      const w0 = f0[1] - f0[0], tgt = Math.hypot(w0 * Math.cos(th), DEPTH * w0 * Math.sin(th)), dev = (a[1] - a[0]) - tgt;
      return ((dev >= 0 ? '+' : '') + dev.toFixed(2) + (Math.abs(dev) > TOL ? '※' : ' ')).padStart(10);
    });
    console.log(String(d).padStart(2) + '°          ' + cells.join(''));
  }
}
// 「相当の角度」: 実測の幅から、同じ物差しで、何度に見えるかを逆算する(高さごとに出して、中央値を取る)。段階の名前の角度とのずれを見る
if (result[0]) {
  const out = [];
  for (const d of Object.keys(result).map(Number).filter(d => d > 0)) {
    const es = [];
    for (const y of ys) {
      const k = (y / fw).toFixed(1), f0 = result[0][k], a = result[d][k]; if (!f0 || !a) continue;
      const w0 = f0[1] - f0[0], r = ((a[1] - a[0]) / w0) ** 2;       // = cos² + DEPTH² sin²
      const s2 = (1 - r) / (1 - DEPTH * DEPTH);                        // = sin²θ
      es.push(Math.asin(Math.sqrt(Math.min(1, Math.max(0, s2)))) * 180 / Math.PI);
    }
    es.sort((x, y) => x - y);
    out.push(`${d}°→${es.length ? es[Math.floor(es.length / 2)].toFixed(0) : '-'}°`);
  }
  console.log('\n相当の角度(段階の名前 → 幅から逆算した、見かけの角度): ' + out.join('  '));
}
if (process.env.MEASURE_JSON) fs.writeFileSync(process.env.MEASURE_JSON, JSON.stringify(result, null, 1));
