// 視点別の描画素材(研究用)。首を横に向けたときだけ使う、斜めから描いた絵。目・口の差分(variant)とは別に管理する。
// three.js もブラウザも使わない純粋な計算だけを置く。描画は puppet-renderer.ts。
//
// ■ データ(JSON)。制作側の仕様案 p2d-view-materials-proposal をそのまま読む
//   {
//     "format": "p2d-view-materials-proposal", "version": 1, "canvas": [2048, 2048],
//     "coordinate_space": "posed_canvas_before_roll_breath",
//     "forms": [ { "yaw": 28, "pitch": 0, "replace": [
//       { "target": "nose_local", "psd_layer": "nose_local_yaw_p28",
//         "match": [ { "from": [1024, 1067], "to": [1133, 1068] } ] } ] } ]     match は省略できる
//   }
// ■ target は置き換えるレイヤー、psd_layer は PSD に入っている非表示のレイヤー。
// ■ 斜めの絵の座標は「その角度まで変形し終えたキャンバス」。首の傾きと呼吸だけは掛かっていない。だから、もう一度は回さない。
// ■ match: 正面の絵の点 from と、斜めの絵で同じ所に当たる点 to。線の位置を合わせて、途中の角度で二重に見えるのを防ぐ。
//
// ■ 途中の角度
//   正面の網目の点 q は、その角度まで標準の変形で動かすと P(q) に来る。斜めの絵の輪郭や match に合わせたずれを E(q) とすると、
//   斜めの絵の P(q) + E(q) が、正面の絵の q と同じ所を描いている。そこで、同じ網目の上で2枚の絵を混ぜながら、形も E の分だけ少しずつ動かす。
//   位置 = いまの角度の変形(q) + 形の割合 × E(q)。端の角度では P(q) + E(q) になり、斜めの絵がそのままの形で出る。

export interface ViewReplace { target: string; layer: string; match: { from: [number, number], to: [number, number] }[]; }
export interface ViewMaterialData { canvas: [number, number]; forms: { yaw: number, replace: ViewReplace[] }[]; }

// .p2d に入れる1枚。座標は絵の実際の大きさに直したもの
export interface PuppetViewMaterial {
  yaw: number; target: string;
  x: number; y: number; w: number; h: number; offset: number; length: number; mime: string;
  match?: ViewReplace['match'];
}

const MAX_FORMS = 16, MAX_MATCH = 64;

export function isViewMaterials(source: any): boolean {
  return /^p2d-view-materials/.test(source?.format || '');
}

export function parseViewMaterials(source: any): { data: ViewMaterialData, warnings: string[] } {
  let warnings: string[] = [];
  if (!isViewMaterials(source)) return { data: null, warnings: ['視点別素材の形式が違います'] };
  if (1 < source.version) return { data: null, warnings: [`新しい版(${source.version})の視点別素材は読めません`] };
  if (source.coordinate_space && source.coordinate_space !== 'posed_canvas_before_roll_breath') {
    return { data: null, warnings: [`視点別素材の座標「${source.coordinate_space}」には対応していません`] };
  }
  let pair = (value: any): [number, number] => Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1]) ? [value[0], value[1]] : null;
  let canvas = pair(source.canvas);
  if (canvas && (canvas[0] <= 0 || canvas[1] <= 0)) canvas = null;
  let forms: ViewMaterialData['forms'] = [];
  for (let item of Array.isArray(source.forms) ? source.forms.slice(0, MAX_FORMS) : []) {
    let yaw = Number(item?.yaw);
    if (!Number.isFinite(yaw) || !yaw || 90 < Math.abs(yaw)) { warnings.push('視点別素材に、左右の角度が 0 か誤った form があります(使いません)'); continue; }
    if (item.pitch) { warnings.push(`視点別素材の、上下に向けた form(左右 ${yaw}・上下 ${item.pitch})には対応していません`); continue; }
    if (forms.some(form => Math.sign(form.yaw) === Math.sign(yaw))) { warnings.push(`視点別素材は、左右それぞれ1つの角度だけ使えます(左右 ${yaw} は使いません)`); continue; }
    let replace: ViewReplace[] = [];
    for (let entry of Array.isArray(item.replace) ? item.replace : []) {
      if (typeof entry?.target !== 'string' || typeof entry.psd_layer !== 'string') { warnings.push('視点別素材に、target か psd_layer の無い項目があります'); continue; }
      let match = (Array.isArray(entry.match) ? entry.match.slice(0, MAX_MATCH) : [])
        .map((point: any) => ({ from: pair(point?.from), to: pair(point?.to) })).filter((point: any) => point.from && point.to);
      replace.push({ target: entry.target, layer: entry.psd_layer, match: match });
    }
    forms.push({ yaw: yaw, replace: replace });
  }
  return { data: { canvas: canvas, forms: forms }, warnings: warnings };
}

// 角度の進み具合 t(0: 正面 〜 1: 斜めの絵の角度)から、形の割合と、2枚の絵の濃さを決める。
// blend: 面の絵(顔)は、形をそろえた上で足して 1 になるように混ぜる。
// 線の絵(鼻)は、正面の線を先に薄め始めてから斜めの線を出し、別々の線がどちらも濃く並ぶ所を作らない
export function viewWeights(t: number, blend: boolean): { shape: number, front: number, side: number } {
  let ease = (value: number) => { value = Math.min(1, Math.max(0, value)); return value * value * (3 - 2 * value); };
  let shape = ease(t);
  if (blend) return { shape: shape, front: 1 - shape, side: shape };
  return { shape: shape, front: 1 - ease((t - 0.1) / 0.5), side: ease((t - 0.2) / 0.5) };
}

export interface Contour { top: number; left: Float32Array; right: Float32Array; } // 行ごとの左右の端

// 点の列(上から下へ)を、行ごとの輪郭にする
export function makeContour(left: [number, number][], right: [number, number][]): Contour {
  let clean = (points: [number, number][]) => points.filter(point => Number.isFinite(point[0]) && Number.isFinite(point[1])).sort((a, b) => a[1] - b[1]);
  left = clean(left);
  right = clean(right);
  if (left.length < 2 || right.length < 2) return null;
  let top = Math.round(Math.max(left[0][1], right[0][1]));
  let bottom = Math.round(Math.min(left[left.length - 1][1], right[right.length - 1][1]));
  if (bottom <= top) return null;
  let rows = (points: [number, number][]) => {
    let values = new Float32Array(bottom - top + 1);
    for (let i = 0, k = 1; i < values.length; i++) {
      while (k < points.length - 1 && points[k][1] < top + i) k++;
      let [ax, ay] = points[k - 1], [bx, by] = points[k];
      values[i] = ax + (bx - ax) * Math.min(1, Math.max(0, (top + i - ay) / Math.max(0.001, by - ay)));
    }
    // 1画素ごとのぎざぎざを均す
    return values.map((_, i) => {
      let total = 0, count = 0;
      for (let j = Math.max(0, i - 4); j <= Math.min(values.length - 1, i + 4); j++, count++) total += values[j];
      return total / count;
    });
  };
  return { top: top, left: rows(left), right: rows(right) };
}

// 輪郭 from の中の点を、同じ高さの輪郭 to の、同じ割合の位置へ移すときの、横のずれ。輪郭の外は、縁と同じだけずらす
export function contourShift(from: Contour, to: Contour, x: number, y: number): number {
  if (!from || !to) return 0;
  let read = (values: Float32Array, top: number) => {
    let row = Math.min(values.length - 1, Math.max(0, y - top)), i = Math.min(values.length - 2, Math.floor(row));
    return values[i] + (values[i + 1] - values[i]) * (row - i);
  };
  let left = read(from.left, from.top), right = read(from.right, from.top);
  let a = read(to.left, to.top) - left, b = read(to.right, to.top) - right;
  let u = Math.min(1, Math.max(0, (x - left) / Math.max(1, right - left)));
  return a + (b - a) * u;
}
