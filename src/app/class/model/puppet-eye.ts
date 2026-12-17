// 瞳の動きの計算(純粋な計算。three.js もブラウザも使わない)。描画は puppet-renderer.ts。
//
// ・移動量は、白目の開口部と虹彩の大きさから、左右の目それぞれに決める。両目が同じ向きを見るよう、目の幅に対する割合をそろえる。
// ・眼球は厳密な3Dにせず、虹彩の絵を球の面にのせて回したときの、横(縦)の縮みだけを付ける。正面では絵を変えない。
// ・絵が途中で切れている虹彩や、虹彩の下が塗られていない(虹彩の縁の線が残った)白目では、穴や切り口が見えないよう移動量を以前の値に抑える。

interface Box { x: number; y: number; w: number; h: number; }
export interface EyePicture { width: number; height: number; data: Uint8ClampedArray; }

export interface EyeShape {
  white: Box;         // 見えている白目の範囲
  iris: Box;          // 虹彩の絵の範囲
  cutTop: boolean;    // 虹彩の上(下)が、まぶたの形に切れている
  cutBottom: boolean;
  hole: boolean;      // 虹彩の下の白目が塗られていない
  seam: boolean;      // 白目に、虹彩の縁の線が残っている(瞳を動かすと輪が見える)
}
// 視線を端まで動かしたときの移動量(キャンバスの画素)。up・down は正の値
export interface Travel { left: number; right: number; up: number; down: number; }

const UNDER = 0.08;    // 虹彩の端が、目頭・目尻の下へ隠れてよい量(虹彩の半径に対する割合)
const RISE = 0.3;      // 上下の移動量(虹彩の縦の半径に対する割合)
const MAX = 0.24;      // 目の幅に対する移動量の上限

// 虹彩と白目の絵から、動かしてよいかを調べる。white は、見せる範囲を掛ける前の白目の絵
export function inspectEye(white: Box, iris: Box, irisPicture: EyePicture, whitePicture: EyePicture, whiteAt: { x: number, y: number }): EyeShape {
  let alpha = (picture: EyePicture, x: number, y: number) =>
    x < 0 || y < 0 || picture.width <= x || picture.height <= y ? 0 : picture.data[(y * picture.width + x) * 4 + 3];
  let span = (y: number) => {
    let count = 0;
    for (let x = 0; x < irisPicture.width; x++) if (128 <= alpha(irisPicture, x, y)) count++;
    return count / Math.max(1, irisPicture.width);
  };
  // 丸い虹彩なら、端から 5% の所の幅は 0.44。まぶたの形に切れていると、もっと広い
  let depth = Math.max(1, Math.round(irisPicture.height * 0.05));
  let missing = 0, total = 0;
  for (let y = 0.25; y <= 0.75; y += 0.05) {
    for (let x = 0.15; x <= 0.85; x += 0.05) {
      total++;
      if (alpha(whitePicture, Math.round(iris.x + iris.w * x - whiteAt.x), Math.round(iris.y + iris.h * y - whiteAt.y)) < 128) missing++;
    }
  }
  // 虹彩の縁があった所を内から外へたどり、内側と外側のどちらよりもはっきり暗い線があるかを、左右の弧で数える
  let light = (angle: number, distance: number) => {
    let x = Math.round(iris.x + iris.w / 2 * (1 + Math.cos(angle) * distance) - whiteAt.x);
    let y = Math.round(iris.y + iris.h / 2 * (1 + Math.sin(angle) * distance) - whiteAt.y);
    if (alpha(whitePicture, x, y) < 200) return NaN;
    let i = (y * whitePicture.width + x) * 4, data = whitePicture.data;
    return (data[i] + data[i + 1] + data[i + 2]) / 3;
  };
  let lines = 0, arcs = 0;
  for (let step = -50; step <= 50; step += 4) {
    for (let base of [0, Math.PI]) {
      let angle = base + step * Math.PI / 180, inside = light(angle, 0.82), outside = light(angle, 1.2), dark = Infinity;
      for (let distance = 0.9; distance <= 1.12; distance += 0.02) {
        let value = light(angle, distance);
        if (value < dark) dark = value;
      }
      if (Number.isNaN(inside) || Number.isNaN(outside)) continue;
      arcs++;
      if (dark < Math.min(inside, outside) - 25) lines++;
    }
  }
  return {
    white: white, iris: iris, seam: 6 <= arcs && 0.2 < lines / arcs, hole: 0.05 < missing / total,
    cutTop: 0.72 < span(depth), cutBottom: 0.72 < span(irisPicture.height - 1 - depth),
  };
}

// eyes: 両目(片目だけのときは1つ)。classic: 以前の移動量(横・縦)
export function gazeTravel(eyes: EyeShape[], index: number, classic: [number, number]): Travel {
  let eye = eyes[index], width = eye.white.w;
  let room = (item: EyeShape, sign: number) => {
    let center = item.iris.x + item.iris.w / 2, radius = item.iris.w / 2;
    let space = sign < 0 ? center - radius - item.white.x : item.white.x + item.white.w - center - radius;
    return Math.min(MAX, Math.max(0, space + radius * UNDER) / item.white.w);
  };
  // 両目のうち、余裕の少ない方に合わせる(片目だけ先に止まって、視線が割れるのを防ぐ)
  let side = (sign: number) => Math.min(...eyes.map(item => room(item, sign))) * width;
  let rise = eye.iris.h / 2 * RISE;
  let travel = { left: side(-1), right: side(1), up: rise, down: rise };
  if (eyes.some(item => item.hole || item.seam)) return { left: Math.min(travel.left, classic[0]), right: Math.min(travel.right, classic[0]), up: Math.min(rise, classic[1]), down: Math.min(rise, classic[1]) };
  if (eyes.some(item => item.cutTop)) travel.down = Math.min(travel.down, classic[1]);
  if (eyes.some(item => item.cutBottom)) travel.up = Math.min(travel.up, classic[1]);
  return travel;
}

// 虹彩の中心 c から d だけ離れた点を、視線の移動 shift のときの、中心からの位置にする。
// radius は眼球の半径。行き先の側ほど縮み、虹彩の中心はちょうど shift だけ動く。sphere 0 で平行移動
export function rollEye(d: number, shift: number, radius: number, sphere: number): number {
  if (!shift || sphere <= 0) return d + shift;
  let limit = (value: number) => Math.min(0.97, Math.max(-0.97, value));
  let turned = Math.sin(limitAngle(Math.asin(limit(shift / radius)) + Math.asin(limit(d / radius)))) * radius;
  // 絵が眼球の半分より外へ出る所は、球に沿わせず、縁の位置から同じ傾きで延ばす
  let outside = d - limit(d / radius) * radius;
  return d + shift + (turned + outside * 0.5 - d - shift) * sphere;
}
function limitAngle(angle: number): number { return Math.min(Math.PI / 2, Math.max(-Math.PI / 2, angle)); }

// 瞳孔の拡大率 [横, 縦]。size は -1〜1。縦長(横長)の瞳孔は、短い方の向きに大きく変える
export function pupilScale(size: number, w: number, h: number): [number, number] {
  let amount = Math.min(1, Math.max(-1, size)) * 0.5;
  let x = Math.max(0.3, Math.min(1, h / Math.max(1, w))), y = Math.max(0.3, Math.min(1, w / Math.max(1, h)));
  return [1 + amount * x, 1 + amount * y];
}

// 視線の上下に合わせた、上まぶたの開き。gazeY は下向きが正(-1〜1)。閉じかけの目ほど効かせない
export function lidOpen(open: number, gazeY: number, strength: number): number {
  if (!strength || !gazeY || open <= 0) return open;
  let amount = 0 < gazeY ? -0.2 * gazeY : 0.04 * -gazeY;
  return Math.max(0, open + amount * strength * Math.min(1, open));
}
