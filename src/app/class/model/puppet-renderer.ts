// 2Dの顔(.p2d)を動かして描く。パーツを網目に分け、頂点を動かすことで表す(puppet-gl.ts)。
// ・顔の向き: 汎用の頭の立体(puppet-head.ts)に絵をのせて回す。輪郭・顎・目・鼻・口は同じ面に沿って変形する
// ・首: 上端は頭、下端は体に付き、その間を混ぜて曲げる
// ・髪: 毛束(レイヤー)ごとに根元を固定して、毛先ほど大きく揺れる(束ごとに2段の振り子)
// ・まばたき: 上まつ毛を、下まぶたの曲線に沿うまで下ろして曲げる
// ・口: 口の端を固定して下唇を下げ、唇の線にはさまれた形で中を見せる
// 閉じ目や口の形の絵がなくても動く。動きは VRM と同じ FaceMotion で受け取る。
// 手動で選んだ表情は、口角・眉の角度・目の細めと三日月・頬の赤みとして重ねる(puppet-expression.ts)。
import { FaceMotion } from './face-motion';
import { emptyShape, expressionShape, ExpressionShape, shapePace, speakingShape, withoutSmile } from './puppet-expression';
import { GazeFollow } from './puppet-gaze';
import { defaultGroup, variantOf, Puppet, PuppetConfig, PuppetBone, PuppetLabSettings, PuppetLayer, PuppetMarks, PuppetRole, PuppetSide } from './puppet-format';
import { Mesh, PuppetGL, PuppetWindow } from './puppet-gl';
import { EyeShape, gazeTravel, inspectEye, lidOpen, pupilScale, rollEye, Travel } from './puppet-eye';
import { DepthBasis, DepthEstimate, DepthSpace, estimateDepth, parseDepthProfile, PuppetDepthProfile } from './puppet-depth';
import { faceDepth, HeadShape, makeHead, skullDepth, softLimit, turn } from './puppet-head';
import { KeyformData, Keyforms, KeyPoint, parseKeyforms } from './puppet-keyform';
import { earMap, EarMap, earMove, parseShapeKeys, ShapeCheck, ShapeGroup, ShapeKeys } from './puppet-shape';
import { baseMesh, BASE_GRID, BlendMesh, bendShape, blendShape, curveShape, follow, sideMove, inspectMouth, MouthHint, MouthKey, MouthShape, mouthWeights, ORIGINAL_KEY, placeKeys, ridge, waveOf, smileKey, teethMesh, TEETH_GRID, textureWeights } from './puppet-mouth';
import { PuppetTuning, tuningOf } from './puppet-tuning';
import { holdVariant, ORIGINAL_MOUTH, pickEyeVariant, pickMouthVariant } from './puppet-variant';
import { Bounce } from './puppet-bounce';
import { armAngles, ArmAngles, ArmJoint, armJoints, Arms, bendArm, handJoints, HandPhysics, HandPose } from './puppet-arm';
import { bendBody, Body, BodyFrame, BodyPose, emptyBody, moodPose } from './puppet-body';
import { BodyTurnData, BodyTurnField, parseBodyTurn, TurnDirection, turnBracket, turnStrength } from './puppet-bodyturn';
import { drawToon, isToonVariant, popScale, toonMotion, ToonSymbol, toonsOf } from './puppet-toon';
import { Contour, contourShift, makeContour, PuppetViewMaterial, viewWeights } from './puppet-view';
import { layerWindow, PuppetPictures, visiblePicture } from './puppet-window';

interface Box { x: number; y: number; w: number; h: number; }

// 奥行き。顔のパーツは「顔の面」、髪などは「頭蓋の面」の奥行きに bulge を掛け、z だけ手前へずらす(顔の幅の半分を 1)
export const DEPTH: { [role in PuppetRole]: { z: number, bulge: number } } = {
  face: { z: 0, bulge: 1 }, blush: { z: 0, bulge: 1 }, nose: { z: 0.16, bulge: 1 },
  lipUpper: { z: 0.02, bulge: 1 }, lipLower: { z: 0.02, bulge: 1 }, teethUpper: { z: 0, bulge: 1 },
  teethLower: { z: 0, bulge: 1 }, tongue: { z: 0, bulge: 1 }, mouthInside: { z: 0, bulge: 1 }, mouthShape: { z: 0.02, bulge: 1 },
  eyeWhite: { z: 0, bulge: 1 }, iris: { z: 0, bulge: 1 }, pupil: { z: 0, bulge: 1 }, eyeHighlight: { z: 0, bulge: 1 },
  lashUpper: { z: 0.02, bulge: 1 }, lashLower: { z: 0.02, bulge: 1 }, crease: { z: 0.02, bulge: 1 }, eyeShape: { z: 0.01, bulge: 1 },
  brow: { z: 0.04, bulge: 1 }, hairShadow: { z: 0.02, bulge: 1 },
  hairFront: { z: 0.12, bulge: 1 }, hairHighlight: { z: 0.12, bulge: 1 }, hairSide: { z: 0.06, bulge: 0.8 },
  hairBack: { z: -0.45, bulge: 0.15 }, ear: { z: -0.1, bulge: 0.3 }, hat: { z: 0.1, bulge: 1 },
  neck: { z: -0.1, bulge: 0 }, body: { z: 0, bulge: 0 },
};
const EYE = new Set<PuppetRole>(['eyeWhite', 'iris', 'pupil', 'eyeHighlight']);
// 顔の面の上で、ひとまとまりとして動くもの。keep は面の丸みにどれだけ沿うか(1 で皮膚と同じ、小さいほど形を保つ)
type PatchName = 'eyeL' | 'eyeR' | 'browL' | 'browR' | 'mouth' | 'nose';
interface Patch { box: Box; z: number; keep: number; }
const KEEP: { [kind: string]: number } = { eye: 0.75, brow: 0.8, mouth: 0.85, nose: 0.4 };
const PATCH: { [role: string]: string } = {
  eyeWhite: 'eye', iris: 'eye', pupil: 'eye', eyeHighlight: 'eye', lashUpper: 'eye', lashLower: 'eye', crease: 'eye', eyeShape: 'eye', brow: 'brow',
  lipUpper: 'mouth', lipLower: 'mouth', teethUpper: 'mouth', teethLower: 'mouth', tongue: 'mouth', mouthInside: 'mouth', mouthShape: 'mouth', nose: 'nose',
};
const MOUTH = new Set<PuppetRole>(['mouthInside', 'teethUpper', 'teethLower', 'tongue']);
// 髪の揺れの大きさ(前髪は目にかからないよう小さめ)
const SWAY: { [role: string]: number } = { hairBack: 1, hairSide: 0.85, hairFront: 0.4, hairHighlight: 0.4, hairShadow: 0.4 };

// 前髪全体の動きに付くもの
const COMMON = new Set<PuppetRole>(['hairFront', 'hairSide', 'hairHighlight', 'hairShadow']);
const HAIR = new Set<PuppetRole>(['hairFront', 'hairSide', 'hairBack', 'hairHighlight']);

// 髪の、形状キーの頭への追随率(研究用。E8.1 の試験値)。root: 頭頂・毛束の根元、front・side・back: 前髪・横髪・後ろ髪の毛先、shoulder: 肩に接する髪
export interface HairWeights { root: number; front: number; side: number; back: number; shoulder: number; }
export const HAIR_WEIGHTS: HairWeights = { root: 1, front: 0.95, side: 0.8, back: 0.45, shoulder: 0.1 };

// 節のある骨: 区間の数と、毛先が骨の長さに対して離れてよい割合
export const BONE_JOINTS = 4, BONE_REACH = 0.18;

// 骨の節の指定を、数で、上から下へ並んだものだけにする(2 点未満なら null = 自動)
// 塗った量を、自動で決めた量に混ぜる(塗りが無い・枠の外・塗りの形が壊れていれば auto のまま)
export function paintedFollow(layer: PuppetLayer, x: number, y: number, auto: number): number {
  let paint = layer?.paint;
  if (!paint || !(0 < layer.w) || !(0 < layer.h)) return auto;
  let { cols, rows, value, amount } = paint, count = (cols + 1) * (rows + 1);
  if (!(0 < cols) || !(0 < rows) || value?.length !== count || amount?.length !== count) return auto;
  let u = (x - layer.x) / layer.w * cols, v = (y - layer.y) / layer.h * rows;
  if (u < 0 || v < 0 || cols < u || rows < v) return auto;
  let i = Math.min(cols - 1, Math.floor(u)), j = Math.min(rows - 1, Math.floor(v)), fu = u - i, fv = v - j;
  let at = (list: number[]) => {
    let k = j * (cols + 1) + i;
    let top = list[k] + (list[k + 1] - list[k]) * fu, bottom = list[k + cols + 1] + (list[k + cols + 2] - list[k + cols + 1]) * fu;
    return top + (bottom - top) * fv;
  };
  let mix = Math.min(1, Math.max(0, at(amount)));
  return mix ? auto + (Math.min(1, Math.max(0, at(value))) - auto) * mix : auto;
}

export function bonePoints(bone: PuppetBone, size: { w: number, h: number }): number[][] {
  let list = Array.isArray(bone?.points) ? bone.points : null;
  if (!list) return null;
  let ok = list.filter(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && Number.isFinite(v))
    && -size.w * 0.5 <= p[0] && p[0] <= size.w * 1.5 && -size.h * 0.5 <= p[1] && p[1] <= size.h * 1.5).map(p => [p[0], p[1]]).sort((a, b) => a[1] - b[1]);
  let out: number[][] = [];
  for (let p of ok) if (!out.length || 2 <= p[1] - out[out.length - 1][1]) out.push(p);
  return 2 <= out.length ? out : null;
}

// 根元から毛先へ、髪の真ん中を一続きの道筋でたどる。行ごとに、見えている画素のつながった区間のうち、
// 一つ上の行の真ん中に重なる(無ければいちばん近い)区間を選び、その真ん中を道筋にする。同じ高さに巻いた髪の別の輪が
// あっても、平均せずに一本の道筋を追う。道筋はならしてから、count 区間に分けた高さで節を取る。座標は PSD の画素
export function traceCenter(data: { width: number, height: number, data: ArrayLike<number> }, left: number, topOfImage: number,
  top: number, bottom: number, count: number): number[][] {
  const STEP = 2;
  let rows: number[] = [], heights: number[] = [], last: number = null;
  for (let y = top; y <= bottom; y += STEP) {
    let py = Math.round(y - topOfImage), runs: number[][] = [];
    if (0 <= py && py < data.height) {
      let start = -1;
      for (let px = 0; px <= data.width; px += STEP) {
        let solid = px < data.width && 128 <= data.data[(py * data.width + px) * 4 + 3];
        if (solid && start < 0) start = px;
        if (!solid && 0 <= start) { runs.push([start, px - STEP]); start = -1; }
      }
    }
    let pick: number[] = null;
    if (runs.length && last === null) pick = runs.reduce((a, b) => b[1] - b[0] > a[1] - a[0] ? b : a); // 根元はいちばん広い区間
    else if (runs.length) {
      let distance = (run: number[]) => last < run[0] ? run[0] - last : run[1] < last ? last - run[1] : 0;
      pick = runs.reduce((a, b) => distance(b) < distance(a) || distance(b) === distance(a) && b[1] - b[0] > a[1] - a[0] ? b : a);
      if (data.width / 4 < distance(pick)) pick = null; // 離れすぎた区間には飛ばない
    }
    if (pick) last = (pick[0] + pick[1]) / 2;
    if (last !== null) { rows.push(last); heights.push(y); }
  }
  if (!rows.length) return Array.from({ length: count + 1 }, (_, k) => [Math.round(left + data.width / 2), Math.round(top + (bottom - top) * k / count)]);
  // ならす(節の間の半分ほどの幅で平均)
  let half = Math.max(1, Math.round((bottom - top) / (4 * count * STEP))), smooth: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    let from = Math.max(0, i - half), to = Math.min(rows.length - 1, i + half), sum = 0;
    for (let j = from; j <= to; j++) sum += rows[j];
    smooth.push(sum / (to - from + 1));
  }
  let out: number[][] = [];
  for (let k = 0; k <= count; k++) {
    let y = top + (bottom - top) * k / count, i = Math.min(rows.length - 1, Math.max(0, Math.round((y - heights[0]) / STEP)));
    out.push([Math.round(left + smooth[i]), Math.round(y)]);
  }
  return out;
}

// 自動の骨の区間の数。指定が無ければ 0(既定の BONE_JOINTS 区間で、以前と同じ計算)
export function boneJoints(bone: PuppetBone): number {
  let joints = bone?.joints;
  return typeof joints === 'number' && Number.isFinite(joints) ? Math.min(12, Math.max(3, Math.round(joints))) : 0;
}

// 節の数を変えても、毛先までの曲がりの合計・遅れ・揺れの収まり方が、既定の 4 区間とほぼ同じになるようにする倍率。
// 1 節の曲がりはおよそ 4/n 倍、1 節ごとの遅れ(減衰 ÷ ばね)は 4/n 倍。節が多いと、節ごとの行き過ぎが重なって毛先が大きく振れるので、
// 減衰を強め((n/4)^1.5)、残る分(最大 2 割。首を左右に振って止める動きで測った値)は曲がりを減らして合わせる
export function jointScale(joints: number): { bend: number, spring: number, damping: number } {
  let k = joints ? joints / BONE_JOINTS : 1;
  return { bend: 1 / k / (1.2 - 0.2 / (k * k * k)), spring: Math.pow(k, 2.5), damping: Math.pow(k, 1.5) };
}

// 節のある骨の振り子を dt 秒進める。joints を指定した骨だけ、1/120 秒以下に刻む(コマ数が変わっても同じ揺れになり、節を増やしても発散しない)
export function stepChain(swings: Swing[], goal: number, stiff: number, pace: number, dt: number, joints = 0) {
  let n = swings.length, firm = 0.6 + 0.8 * stiff, scale = jointScale(joints), count = joints ? Math.max(1, Math.ceil(dt * 120 - 1e-6)) : 1, h = dt / count;
  for (let k = 0; k < count; k++) swings.forEach((item, i) => {
    let to = i === 0 ? goal : swings[i - 1].angle, follow = i === 0 ? 1 : scale.spring, calm = i === 0 ? 1 : scale.damping;
    item.speed += ((to - item.angle) * (40 * pace * (1 - 0.7 * i / n) * firm) * follow - item.speed * (5 * Math.sqrt(pace) * (0.8 + 0.4 * stiff)) * calm) * h;
    item.angle += item.speed * h;
  });
}

export function boneContact(bone: PuppetBone): number {
  let contact = bone?.contact;
  return typeof contact === 'number' && Number.isFinite(contact) ? Math.min(1, Math.max(0, contact)) : 0;
}

export function boneStiff(bone: PuppetBone): number {
  let stiff = bone?.stiff;
  return typeof stiff === 'number' && Number.isFinite(stiff) ? Math.min(1, Math.max(0, stiff)) : 0.5;
}

// 目印の点(config.marks)を、数で、キャンバスの近くにあるものだけにする
export function marksOf(source: any, size: { w: number, h: number }): PuppetMarks {
  let out: PuppetMarks = {};
  if (!source || typeof source !== 'object') return out;
  let inside = (value: any, max: number) => typeof value === 'number' && Number.isFinite(value) && -max * 0.5 <= value && value <= max * 1.5;
  let point = (value: any) => Array.isArray(value) && value.length === 2 && inside(value[0], size.w) && inside(value[1], size.h) ? [value[0], value[1]] as [number, number] : null;
  if (inside(source.jaw, size.h)) out.jaw = source.jaw;
  if (inside(source.neck, size.h)) out.neck = source.neck;
  let pivot = point(source.pivot);
  if (pivot) out.pivot = pivot;
  for (let side of ['L', 'R'] as PuppetSide[]) {
    let list = source.ears?.[side];
    if (!Array.isArray(list) || list.length !== 2) continue;
    let both = list.map(point);
    if (both.every(Boolean)) out.ears = { ...(out.ears || {}), [side]: both };
  }
  return out;
}

// .p2d の config.lab(試験ページで決めた変形の設定)を、描画器の study の値にする。知らない項目と、範囲の外・型の違う値は使わない
const LAB_NUMBERS: { [key: string]: [number, number] } = {
  shapeHair: [0, 1], earMode: [0, 3], earKeep: [0, 1], earLeast: [0.2, 1], earLock: [0, 1], earDepth: [0, 2.5], earFar: [0, 1], earNear: [0, 1],
  hairStick: [0, 1], hairFeature: [0, 1], seamReach: [10, 160], backDepth: [0, 1.5],
};
const LAB_FLAGS = ['shapes', 'hybrid', 'hairFollow', 'hairEar', 'seams'];
export function labSettingsOf(source: PuppetLabSettings): { [key: string]: any } {
  let out: { [key: string]: any } = {};
  if (!source || typeof source !== 'object') return out;
  for (let [key, [min, max]] of Object.entries(LAB_NUMBERS)) {
    let value = (source as any)[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.min(max, Math.max(min, key === 'earMode' ? Math.round(value) : value));
  }
  for (let key of LAB_FLAGS) if (typeof (source as any)[key] === 'boolean') out[key] = (source as any)[key];
  let weights = source.hairWeights;
  if (weights && typeof weights === 'object') {
    let merged: any = { ...HAIR_WEIGHTS };
    for (let key of Object.keys(HAIR_WEIGHTS)) {
      let value = (weights as any)[key];
      if (typeof value === 'number' && Number.isFinite(value)) merged[key] = Math.min(1, Math.max(0, value));
    }
    out.hairWeights = merged;
  }
  return out;
}

const YAW = 28;   // 首を横に向ける最大の角度(度)。PuppetConfig.yaw で差し替えられる
const PITCH = 14; // 上下(度)。PuppetConfig.pitch
// 実際に動かす範囲は、これより狭い(puppet-tuning.ts の yawLimit / pitchLimit)
// 顔の面にのるもの(それ以外は頭蓋の面)
const FACE_KEYS = ['face', 'head'];
const DEGREE = 180 / Math.PI;
const ON_FACE = new Set<PuppetRole>(['face', 'blush', 'hairShadow', ...Object.keys(PATCH) as PuppetRole[]]);
const MASK_EYE = 1, MASK_LID = 2, MASK_MOUTH = 4, MASK_NECK = 8;
const STRIP = 32; // 切り抜き用の形の分割数

export interface PuppetView {
  zoom: number; // 0: 全身 〜 1: 顔のアップ
  time: number; // 秒
  delta: number;
  reference?: boolean; // 原画の口(開口笑顔)で描く。口の差分を持つ PSD でも、口の開き 0 の閉口とは別に原画を確かめられる
}

// 毛束。(x, y) が根元、(dx, dy) が根元から毛先への向き、length が長さ。光沢や影のレイヤーは、重なっている髪と同じ束として動かす
const SEAM_PAD = 3;
interface Seam { upper: PuppetLayer; y: number; x0: number; x1: number; } // 水平な境目: upper の絵の下端 = このレイヤーの絵の上端(y)、x0〜x1 で重なる
interface Strand { x: number; y: number; dx: number; dy: number; length: number; phase: number; root: Swing; tip: Swing; chain?: Chain; }
// 節のある骨(layer.bone)。xs・ys は節の位置(上から下へ)、auto は絵の中心線から決めた位置。th・px・py は、いまの節ごとの曲がり(累積の角度)と位置
interface Chain { layer: PuppetLayer; xs: number[]; ys: number[]; auto: number[][]; swings: Swing[]; stiff: number; contact: number; joints: number; th: number[]; px: number[]; py: number[]; }
// 頭の弧で動く割合(役割ごと。目鼻は 1、輪郭は小さく。ここに無い役割は 0.35)
const ARC: { [role: string]: number } = {
  eyeWhite: 1, iris: 1, pupil: 1, eyeHighlight: 1, lashUpper: 1, lashLower: 1, crease: 1, brow: 1, nose: 1, blush: 1,
  lipUpper: 1, lipLower: 1, teethUpper: 1, teethLower: 1, tongue: 1, mouthInside: 1, mouthShape: 1, eyeShape: 1,
  face: 0.3, hairShadow: 0.3, ear: 0.5, hairFront: 0.5, hairHighlight: 0.5, hairSide: 0.35, hairBack: 0.1, hat: 0.35,
};
const BODY_CELL = 20; // 体・首の網目の粗さ(基準の長さ ×単位)。14 → 20 で頂点が約半分、絵の差は縁の 0.1〜0.2% の画素(E39)
export interface Swing { angle: number; speed: number; }
interface Part { layer: PuppetLayer; mesh: Mesh; texture: WebGLTexture; window?: PuppetWindow; }
// 視点別素材の1枚。states は、補正の有無ごとに用意した網目(upload の後、使うときに作る)
interface Side { material: PuppetViewMaterial; image: ImageBitmap; edges: Contour; texture: WebGLTexture; states: Map<boolean, SideState>; }
// shift: 斜めの絵に合わせるためのずれ E(点ごと)。front・side: 点ごとの、正面の絵・斜めの絵の中の位置
interface SideState { mesh: Mesh; shift: Float32Array; front: Float32Array; side: Float32Array; }
interface Line { left: number; values: Float32Array; } // 列ごとの高さ(キャンバス座標)を持つ線
interface Eye { left: number; right: number; top: Line; closed: Line; bottom: number; }
// 瞳の形。range は端まで見たときの移動量、x・y は虹彩の中心、radius は眼球の半径
interface Look { shape: EyeShape; range: Travel; x: number; y: number; radius: number; pupil: { [name: string]: Box }; }
interface Mouth { left: number; width: number; upper: Line; lower: Line; color: string; }
// 口の差分をつなぐための、見本の絵と網目、ならした入力の値
interface MouthMix {
  keys: MouthKey[]; textures: Map<MouthKey, WebGLTexture>; original: HTMLCanvasElement; base: Mesh; teeth: Mesh; replaced: Set<string>; layer: PuppetLayer;
  inputs: { [name: string]: number }; talk: number; smile: number; quiet: number; largest: number; rest: number;
}
// いま描いている口
export interface MouthNow { weights: Map<MouthKey, number>; shape: MouthShape; open: number; }
type Warp = (x: number, y: number, out: number[]) => void;

export class PuppetRenderer {
  private layers: PuppetLayer[];
  private images: ImageBitmap[];
  private pictures: PuppetPictures;
  private size: { w: number, h: number };
  private headBounds: Box;
  private edges: { left: number[], right: number[] };
  private keyforms: Keyforms = null; // キャラクター固有の角度別の補正
  private keyCache = new Map<string, string[]>();
  private weightSamples = new Map<PuppetLayer, number[][]>();
  private plainKeys: ShapeKeys = null; // 多視点の形状キー(研究用)。study.shapes が true のときだけ使う
  private hybridKeys: ShapeKeys = null; // 固有の奥行きを土台にした形状キー(E10)。study.hybrid が true のときだけ使う
  private depthData: PuppetDepthProfile = null;
  private depthError = '固有の奥行きのデータがありません';
  private shapeError = '';
  private ears = new Map<string, { roots: number[][], outer: number[], size: number, guessed: boolean, auto: number[][] }>();
  private auto: { jaw: number, neck: Box, pivot: { x: number, y: number }, head: Box } = null; // 目印の点の、自動で決めた位置(config.marks で上書きする前)
  private chest = { x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0, full: 0, lagX: 0, lagY: 0, carryX: 0, carryY: 0, tilt: 0, swayX: 0, swayY: 0, ready: false }; // 体の呼吸(E9)の、いまの状態
  private readonly bounce = new Bounce(); // 全身の弾む動き(E11)の、いまの状態
  private readonly body = new Body(); // 体の芯の動き(E13)の、いまの状態
  private bodyFrame: BodyFrame = null;
  private readonly arms = new Arms(); // 腕の揺れの、いまの状態
  private joints: Map<PuppetLayer, ArmJoint>; // 上腕・前腕に分かれた腕(無ければ空)
  private hands: Map<PuppetLayer, ArmJoint>; // 手のポーズの絵(E15。無ければ空)
  private handNow: HandPose = null;
  private bodyTurn: BodyTurnField = null; // 体を回した絵の対応点(E30。無ければ使わない)
  private turnLayers = new Map<PuppetLayer, { direction: TurnDirection, base: PuppetLayer, full: boolean, degrees?: number, above?: string, below?: string }>(); // 回した絵のレイヤー(名前が 〜__turn_R、〜__turn_R24 など)
  private turnChains = new Map<PuppetLayer, { R: { layer: PuppetLayer, degrees: number, full: boolean }[], L: { layer: PuppetLayer, degrees: number, full: boolean }[] }>(); // 元の絵ごとの、回した絵の列(角度の小さい順)
  private turnAfter = new Map<PuppetLayer, PuppetLayer[]>(); // その層の直後に描く、回した絵
  private turnBefore = new Map<PuppetLayer, PuppetLayer[]>(); // その層の直前に描く、回した絵
  private coversBefore = new Map<PuppetLayer, PuppetLayer[]>(); // 補完を描く直前のレイヤー(追従先の腕の手前。胴の補完は、最初の上腕の手前)
  private coverLayers = new Map<PuppetLayer, PuppetLayer>(); // 回すときに下へ敷く補完(名前が 〜__cover)と、追従先
  // いまの体のひねりで使う回した絵。moves: 層ごとの、対応点での動き(段階 from の形から to の形へ、fraction の分) / draws: 描く回した絵とその濃さ / alpha: 元の絵の濃さ(入れ替わると 0)
  private turnNow = { direction: 'R' as TurnDirection, pose: emptyBody(), covers: false, neck: 0, moves: new Map<PuppetLayer, { from: number, to: number, fraction: number }>(), draws: new Map<PuppetLayer, number>(), alpha: new Map<PuppetLayer, number>() };
  private handPhysics = new HandPhysics();
  private handSway = 0; // 袖の慣性の角度(E22)
  private armNow: { [side: string]: ArmAngles } = null; // いまの腕の角度。動いていなければ null
  heldBody: Partial<BodyPose> = null; // 点検用: 時刻によらず、体をこの姿勢に止める
  private seamList: Map<PuppetLayer, Seam[]> = null; // 髪の水平な境目(study.seams のとき、はじめに作る)
  private stitching = false;
  private featureCache: { key: string, value: { eyes: { x: number, excess: number[] }[], face: number[], ears: { [side: string]: number[] } } } = null; // 目に合わせる量(study.hairFeature・earNear)
  private earGrids: { side: string, x0: number, y0: number, step: number, w: number, h: number, weight: Float32Array }[] = null; // 耳に重なる重み(study.hairEar)
  private shadeArt = new Map<PuppetLayer, { dark: WebGLTexture, light: WebGLTexture }>(); // 体のひねりの明暗(E46)。色を塗った同じ形の絵
  private shadeRamp: { far: PuppetWindow, near: PuppetWindow, cx: number, wide: number } = null; // 明暗を横に滑らかに掛ける型
  private jawMasks = new Map<PuppetLayer, { core: PuppetWindow, left: PuppetWindow, right: PuppetWindow, keep: PuppetWindow }>(); // 顎の下の縁(輪郭線)を、斜め上で首へなじませる型(E50)
  private turnPlain = new Map<number, ImageBitmap>(); // 色を合わせる前の、回した絵(E43。study.turnColor を 0 にしたら戻す)
  private turnColorDone = 0;
  private plainImages: ImageBitmap[] = null; // 境目の下の毛束を上へ延ばす前の絵(study.seams を切ったら戻す)
  private holeSamples: { layer: PuppetLayer, x: number, y: number }[] = null; // 中立の髪の芯の点(穴の検査用) // 耳の付け根など(形状キーを入れたときに作る)
  private earMaps = new Map<string, EarMap>(); // いまの角度での耳の写し方(study.earMode が 1 以上のとき)
  private lastView: PuppetView = null;
  private now: Parameters = null;
  private frame = { scale: 1, x: 0, y: 0 };
  private alphas = new Map<PuppetLayer, ImageData>();
  private painted = new Set<Mesh>(); // 直前に描いた網目
  // 動きの調整値(puppet-tuning.ts)と、研究用(試験ページ)の切り替え。solo は1枚だけ描くレイヤーの名前、hairBase は前髪の下地を描くか
  // shapes: 顔・耳・首の向きを形状キーで変形する。shapeHair: 髪の根元を、形状キーの顔に合わせる強さ(0〜1)。only: 研究用に描く範囲
  // earMode・earKeep・earLeast: 耳の写し方(puppet-shape.ts の earMap)。hairFollow: 髪の頭への追随を、毛束の根元〜毛先の重み(hairWeights)で決める
  readonly study: PuppetTuning & { keyforms: boolean, solo: string, views: boolean, limit: boolean, hairBase: boolean, shapes: boolean, hybrid: boolean, shapeHair: number, shapeMethod: number,
    only: '' | 'face' | 'neck' | 'nohair' | 'body', earMode: number, earKeep: number, earLeast: number, hairFollow: boolean, hairWeights: HairWeights,
    earLock: number, earDepth: number, earFar: number, hairEar: boolean, hairStick: number, hairFeature: number, earNear: number, seams: boolean, seamReach: number, backDepth: number, hide: string };
  // E8.2(研究用): earLock・earDepth は奥の耳の付け根を留める率・顔の下へ滑らせる量(puppet-shape.ts の EarTuning)。earFar 1 で、奥の耳を向きの角度で決める(左右対称。0 は縮み具合 = E8.1)。
  // seams: 髪のレイヤーを水平に切り分けた境目(上のレイヤーの絵が終わり、下のレイヤーの絵が始まる所)で、下の毛束の変形を上に合わせる。seamReach はその効く距離(PSD の px)。
  // hairEar: 耳に重なる前髪・横髪は、耳の場(付け根を顔に合わせた後の耳の動き)で動かし、追従率も 1 に寄せる。耳と、耳にかかる毛束がずれないように(E9)
  // hairStick: 髪の追随(hairFollow)のとき、髪が顔より手前にある分の視差(奥行き)を消す割合。1 で、追従率 1 の所は顔・耳の場と同じに動き、斜めで頭から離れない(E9)
  // hairFeature: 形状キーで目が顔の面より大きく動く分を、顔の上の髪にも足す割合。目の所で 1、顔の輪郭で 0。前髪が目から取り残されて、かつらのようにずれないように(E9)
  // earNear: 手前の耳を、目の動きに寄せる割合。斜めで、目と手前の耳が離れすぎないように(E9)
  // backDepth: 後ろ髪の奥行き(立体の視差)の倍率。hide: 描かないレイヤーの名前(見える画素を数えるため)
  private sides: Side[] = []; // 視点別素材。study.views が true のときだけ使う
  private unit: number;     // 顔の幅を基準にした大きさ(顔の幅 265px のときに 1)
  private head: Box;        // 顔まわり(ズームの基準)
  private whole: Box;       // 全体
  private pivot: { x: number, y: number };  // 首の付け根(首を傾ける中心)
  private jaw: number;      // 顎の高さ(ここから下は、頭の動きへの追随を弱める)
  private face: HeadShape;  // 汎用の頭の立体
  private relief: number;   // 立体の強さ
  private patches: { [name: string]: Patch } = {};
  private neck: Box;
  private strands = new Map<PuppetLayer, Strand>();
  private chainOut = [0, 0];
  private autoBones = new Map<PuppetLayer, { key: string, points: number[][] }>(); // 絵の中心線から決めた節(絵ごとに一度だけ求める)
  private eyes: { [side: string]: Eye } = {};
  private looks: { [side: string]: Look } = {};
  private bangs: { top: number, length: number, root: Swing, tip: Swing } = null; // 前髪全体に共通の動き
  private eyeAt = new Map<PuppetLayer, Float32Array>();
  private gazeAway: { [side: string]: boolean } = { L: false, R: false };
  private mouth: Mouth = null;
  private parts: Part[] = [];
  private shadow: Part = null;                    // 顎が首に落とす影(自動)
  private cast: Part = null;                      // 顎が首に落とす影(顎の形と一緒に動く版。E52)
  private shapes: { [key: string]: Mesh } = {};   // 切り抜き用の形
  private fill: WebGLTexture = null;              // 口の中の地の色
  private generation = 0;
  private lastYaw: number = null;  // 首を振る速さ(髪が遅れてなびく向きと大きさに使う)
  private yawSpeed = 0;
  private lastPitch: number = null;
  private pitchSpeed = 0;
  private chosenCorner = 1;         // 手動の表情だけの口角。カメラの微笑みでは、原画の(開いた)笑顔の口にせず、閉じたまま口角を上げる
  private speaking = 0;             // 話しているか(0〜1)。speechStyle を使うときだけ
  private gaze = new GazeFollow();  // 視線についてくる頭と体
  private shape: ExpressionShape = emptyShape(); // 表情は急に切り替えず、少し遅れて追いつく
  private config: PuppetConfig;
  private depthTable: { [role: string]: { z: number, bulge: number } };
  private yawMax: number;           // ラジアン
  private pitchMax: number;
  private mouthVariants: string[] = [];                      // 描き込み済みの口の差分('closed' など)
  private mouthState = { current: null as string, since: -1 }; // 選んでいる差分(細かく行き来しない)
  private eyeVariants: { [side: string]: string[] } = { L: [], R: [] };
  private eyeState: { [side: string]: { current: string, since: number } } = { L: { current: null, since: -1 }, R: { current: null, since: -1 } };
  private mix: MouthMix = undefined;      // 差分を連続でつなげないキャラクターでは null
  private mouthNow: MouthNow = null;
  private toonParts = new Map<string, Part>();   // 漫画風の基本素材(使うときに描く)
  private toonSince = new Map<string, number>(); // 選んだ時刻
  private toonTalking = false;                   // 話している間は、口の記号をふつうの口に戻す
  private toonIndex = -1;                        // 顔の上の記号を描く所(目・口のいちばん手前のレイヤーの番号)
  private toonLine = '';                         // 線の色
  private toonIris: ToonSymbol = null;           // 瞳に重ねる記号(drawEye で描く)
  private flatMouth = false; // 原画の口を、曲線で動かさずそのまま描いているか

  constructor(puppet: Puppet) {
    this.layers = puppet.header.layers;
    this.images = puppet.images;
    this.size = { w: puppet.header.width, h: puppet.header.height };
    this.pictures = { layers: this.layers, images: puppet.images, masks: puppet.header.masks || [], maskImages: puppet.masks || [] };
    this.config = puppet.header.config || {};
    if (this.config.marks) this.config = { ...this.config, marks: marksOf(this.config.marks, { w: puppet.header.width, h: puppet.header.height }) };
    this.depthTable = { ...DEPTH, ...(this.config.depth || {}) };
    this.study = { keyforms: true, solo: null, views: false, limit: true, hairBase: true, shapes: false, hybrid: false, shapeHair: 0, shapeMethod: 0, only: '',
      earMode: 0, earKeep: 0.7, earLeast: 0.6, hairFollow: false, hairWeights: { ...HAIR_WEIGHTS },
      earLock: 0, earDepth: 1, earFar: 0, hairEar: false, hairStick: 0, hairFeature: 0, earNear: 0, seams: false, seamReach: 60, backDepth: 1, hide: '', ...tuningOf(this.config), ...labSettingsOf(this.config.lab) };
    this.yawMax = (Number.isFinite(this.config.yaw) ? this.config.yaw : YAW) * Math.PI / 180;
    this.pitchMax = (Number.isFinite(this.config.pitch) ? this.config.pitch : PITCH) * Math.PI / 180;
    for (let layer of this.layers) {
      if (layer.role === 'eyeShape' && layer.variant && !isToonVariant(layer.variant) && this.eyeVariants[layer.side]) this.eyeVariants[layer.side].push(layer.variant);
    }
    this.mouthVariants = this.layers.filter(layer => layer.role === 'mouthShape' && layer.variant && !isToonVariant(layer.variant)).map(layer => layer.variant);
    let boxes = (test: (layer: PuppetLayer) => boolean) => union(this.layers.filter(layer => !(layer.hidden && layer.role === 'hat') && test(layer))); // 漫符の絵は、構図に数えない
    this.whole = boxes(() => true) || { x: 0, y: 0, w: puppet.header.width, h: puppet.header.height };
    let face = boxes(layer => layer.role === 'face');
    let headBox = face || boxes(layer => layer.role !== 'body' && layer.role !== 'neck') || this.whole;
    this.unit = Math.max(0.2, headBox.w / 265);
    this.joints = armJoints(this.layers, this.whole.y + this.whole.h);
    this.hands = handJoints(this.layers, this.joints);
    this.findTurnLayers();
    // 顔に髪・帽子を少し足した範囲をアップの構図にする
    let around = boxes(layer => !['body', 'neck', 'hairBack', 'hairSide'].includes(layer.role)) || headBox;
    this.head = expand(merge(headBox, { x: headBox.x, y: around.y, w: headBox.w, h: headBox.y + headBox.h - around.y }), 0.18);
    this.jaw = headBox.y + headBox.h * 0.98;
    this.neck = boxes(layer => layer.role === 'neck') || { x: headBox.x, y: headBox.y + headBox.h * 0.85, w: headBox.w, h: headBox.h * 0.3 };
    // 首を傾ける中心は、顎ではなく首の途中に置く。傾けると顎も少し横へ動く
    let below = Math.min(headBox.h * 0.3, Math.max(0, this.neck.y + this.neck.h - this.jaw));
    this.pivot = { x: headBox.x + headBox.w / 2, y: this.jaw + below * 0.4 };
    this.auto = { jaw: this.jaw, neck: { ...this.neck }, pivot: { ...this.pivot }, head: headBox };
    this.applyMarks();
    let faceIndex = this.layers.findIndex(layer => layer.role === 'face');
    this.headBounds = headBox;
    this.edges = 0 <= faceIndex && face.h === this.layers[faceIndex].h ? this.outline(faceIndex) : null;
    this.shapeHead(Number.isFinite(this.config.relief) ? this.config.relief : 1);
    for (let layer of this.layers) if (SWAY[layer.role]) this.strands.set(layer, this.makeStrand(layer));

    for (let side of ['L', 'R'] as PuppetSide[]) this.eyes[side] = this.makeEye(side);
    this.makeLooks();
    this.makeBangs();
    this.mouth = this.makeMouth();
    this.makePatches();
    if (puppet.header.keyforms) this.setKeyforms(puppet.header.keyforms);
    if (puppet.header.bodyTurn) this.setBodyTurn(puppet.header.bodyTurn);
    if (puppet.header.shapes) this.setShapeKeys(puppet.header.shapes);
    if (puppet.header.depth) this.setDepthProfile(puppet.header.depth);
    this.sides = (puppet.header.views || []).map((material, index) =>
      ({ material: material, image: puppet.views[index], edges: null, texture: null, states: new Map() }));
  }

  get hasArms(): boolean { return 0 < this.joints.size; }
  hasHand(name: string): boolean { return [...this.hands.keys()].some(layer => this.isHand(layer, name)); }
  private isHand(layer: PuppetLayer, name: string): boolean { return this.hands.get(layer)?.handName === name; }
  // 上げた上腕の絵(E18)まである手のポーズか
  // 手振りの疑似物理(E22): 上げた上腕の絵があるときだけ、腕の値をばねでならし、袖の慣性と髪へ渡す速さを求める
  private physicalHand(view: PuppetView) {
    let s = this.study, hand = this.handNow;
    this.handSway = 0;
    this.handKick = 0;
    let piece = hand && [...this.hands.values()].find(joint => joint.piece?.drawn !== undefined && joint.handName === hand.name)?.piece;
    if (!hand || !piece || !(s.armFollow || s.sleeveSway || s.armHair)) { this.handPhysics.reset(); return; }
    let p = this.handPhysics;
    p.step(view.delta, hand, s.armFollow, s.sleeveSway, piece.flat);
    this.handNow = { ...hand, raise: p.raise, fold: p.fold, swing: p.swing, raisedWrist: p.wrist };
    this.handSway = p.sway;
    this.handKick = p.kick * s.armHair;
  }
  private handKick = 0;
  private handRaised(side: PuppetSide): boolean { return this.handOn(side) && [...this.hands.entries()].some(([layer, joint]) => layer.side === side && this.isHand(layer, this.handNow.name) && joint.piece?.drawn !== undefined); }
  private handOn(side: PuppetSide): boolean { return !!this.handNow && [...this.hands.keys()].some(layer => layer.side === side && this.isHand(layer, this.handNow.name)); }

  private shapeHead(relief: number) {
    this.resetSides();
    this.relief = Math.min(3, Math.max(0, relief));
    this.face = makeHead(this.headBounds, this.edges, { relief: this.relief, yaw: this.yawMax, pitch: this.pitchMax });
  }

  // 立体の強さを変える
  setRelief(relief: number) {
    this.shapeHead(relief);
    this.makePatches();
    if (this.keyforms) this.setKeyforms(this.keyforms.data);
    this.setDepthProfile(this.depthData); // 推定したときと立体の強さが違えば、使わない(戻せばまた使う)
  }

  // 体を回した絵(〜__turn_R、〜__turn_R24 など)と、その下に敷く補完(〜__cover)のレイヤーを探す。どちらも普段は描かない。
  // 回した絵は、置き換わる元の絵(replace_ids。無ければ名前の前半)と同じ役割・グループにする。描く順は、既定では元の絵の直後。
  // turn.above / turn.below があれば、そのレイヤーの直後・直前(腕が胴の前・後ろに回るとき)。
  // 元の絵とほぼ同じ範囲の回した絵(襟など)は、全体の入れ替え。範囲が狭いもの(胸・肩)は、元の絵の上に重ねる(manifest の full_replace が優先)
  private findTurnLayers() {
    this.turnLayers.clear();
    this.coverLayers.clear();
    let near = (a: number, b: number) => Math.abs(a - b) <= 12;
    for (let layer of this.layers) {
      let found = /^(.*)__turn_([LR])\d*$/.exec(layer.name);
      if (found) {
        let base = (layer.replaces || []).map(name => this.layers.find(item => item.name === name)).find(Boolean) || this.layers.find(item => item.name === found[1]);
        if (!base) continue;
        layer.hidden = true;
        layer.role = base.role;
        if (base.group) layer.group = base.group;
        let full = layer.turn?.full ?? (near(layer.x, base.x) && near(layer.y, base.y) && near(layer.w, base.w) && near(layer.h, base.h));
        this.turnLayers.set(layer, { direction: layer.turn?.direction ?? found[2] as TurnDirection, base: base, full: full, degrees: layer.turn?.degrees, above: layer.turn?.above, below: layer.turn?.below });
        continue;
      }
      let cover = /^(.*)__cover$/.exec(layer.name);
      let target = cover && this.layers.find(item => item.name === cover[1]);
      if (!target) continue;
      layer.hidden = true;
      layer.role = target.role;
      if (target.group) layer.group = target.group;
      this.coverLayers.set(layer, target);
    }
    this.coversBefore.clear();
    let firstArm = this.layers.find(layer => this.joints.get(layer)?.part === 'upper');
    for (let [cover, target] of this.coverLayers) {
      let before = this.joints.get(target)?.part === 'upper' ? target : firstArm || target;
      this.coversBefore.set(before, [...(this.coversBefore.get(before) || []), cover]);
    }
  }

  private layerNamed(name: string): PuppetLayer {
    return this.layers.find(item => item.name === name) || this.layers.find(item => item.name.split('/').pop() === name);
  }

  // 体を回した絵の対応点を入れ替える。null で無くす。戻り値は注意書き
  setBodyTurn(source: BodyTurnData | any): string[] {
    this.bodyTurn = null;
    this.turnChains.clear();
    this.turnAfter.clear();
    this.turnBefore.clear();
    if (!source) return [];
    let { data, warnings } = parseBodyTurn(source);
    if (!data) return warnings;
    if (!this.turnLayers.size) return [...warnings, '体を回した絵のレイヤー(〜__turn_R、〜__turn_L、〜__turn_R24 など)が無いので、対応点は使いません'];
    let field = new BodyTurnField(data, this.size.w / data.canvas[0]);
    this.bodyTurn = field;
    // 元の絵ごとに、向きごとの回した絵の列を作る。角度が書かれていない絵は、対応点の最初の段階(12°)
    for (let [layer, info] of this.turnLayers) {
      let degrees = info.degrees ?? data.stages[0];
      if (!field.stagesOf(info.direction).includes(degrees)) {
        warnings.push(`${layer.name}: 対応点に ${degrees}° の段階(${info.direction} 向き。見えている点が 3 つ以上)が無いので、使いません`);
        continue;
      }
      let chain = this.turnChains.get(info.base) || { R: [], L: [] };
      chain[info.direction].push({ layer: layer, degrees: degrees, full: info.full });
      this.turnChains.set(info.base, chain);
      let anchor = (info.above && this.layerNamed(info.above)) || (info.below && this.layerNamed(info.below));
      if (info.above && !this.layerNamed(info.above) || info.below && !this.layerNamed(info.below)) warnings.push(`${layer.name}: 描く順の相手(${info.above || info.below})が見つかりません。元の絵の直後に描きます`);
      let map = anchor && info.above && this.layerNamed(info.above) ? this.turnAfter : anchor ? this.turnBefore : this.turnAfter;
      let key = anchor || info.base;
      map.set(key, [...(map.get(key) || []), layer]);
    }
    for (let chain of this.turnChains.values()) for (let list of [chain.R, chain.L]) list.sort((a, b) => a.degrees - b.degrees);
    for (let map of [this.turnAfter, this.turnBefore]) for (let list of map.values()) list.sort((a, b) => (this.turnLayers.get(a).degrees ?? 0) - (this.turnLayers.get(b).degrees ?? 0));
    return warnings;
  }

  // 体を回した絵を使うか(研究用の bodyArt が入っていて、対応点と、その向きの絵があるとき)。いまのひねりから、層ごとの動かし方と濃さを決める。
  // 元の絵ごとに「下の絵 A(いまの角度以下で、いちばん大きい角度の絵。無ければ元の絵)」と「上の絵 B(次の角度の絵)」を重ね、
  // A は B の形へ、B は A の形へ、進み具合に合わせて動かす。最後の段階を越えた分のひねりだけを、いままでの変形で動かす
  private turning() {
    let now = this.turnNow, field = this.bodyTurn;
    now.moves.clear();
    now.draws.clear();
    now.alpha.clear();
    now.covers = false;
    now.neck = 0;
    if (!field || !(0 < this.study.bodyArt) || !this.body.moving) return;
    let twist = this.body.now.twist, s = Math.abs(twist), direction: TurnDirection = 0 < twist ? 'R' : 'L';
    let stages = field.stagesOf(direction);
    if (!(0 < s) || !stages.length) return;
    let last = stages[stages.length - 1], warp = this.study.turnWarp;
    now.direction = direction;
    for (let [base, chain] of this.turnChains) {
      let arts = chain[direction];
      if (!arts.length) continue;
      // 手を振っている側の上腕は、手振りの絵に入れ替わっているので、回した絵は使わない
      if (this.joints.get(base)?.part === 'upper' && this.handRaised(base.side)) continue;
      let list = [{ layer: base, degrees: 0, full: false }, ...arts];
      let { from, to, amount } = turnBracket(s, list.map(item => item.degrees));
      let a = list.find(item => item.degrees === from), b = to === undefined ? null : list.find(item => item.degrees === to);
      let high = to ?? stages.find(stage => stage > s); // 次の段階(最後を越えていれば、無い)
      let strength = b ? turnStrength(amount, this.study.turnFade) : 0;
      let fade = b?.full ? 1 - smooth((strength - 0.75) / 0.25) : 1; // 全体を入れ替える絵へは、混ざっている間は下の絵を残し(透けない)、ほぼ入れ替わってから消す
      if (a.layer !== base) {
        now.draws.set(a.layer, fade);
        if (high !== undefined) now.moves.set(a.layer, { from: a.degrees, to: high, fraction: warp * (s - a.degrees) / (high - a.degrees) });
        now.alpha.set(base, a.full ? 0 : 1); // 全体を入れ替える絵なら、元の絵は描かない。上に重ねる絵なら、元の絵を下に残す
      } else if (b?.full) now.alpha.set(base, fade);
      // 元の絵(下に残すとき)は、正面から、次の段階の形へ
      let top = high ?? last;
      now.moves.set(base, { from: 0, to: top, fraction: warp * Math.min(1, s / top) });
      if (b && 0 < strength) {
        now.draws.set(b.layer, b.full ? Math.min(1, strength / 0.75) : strength); // 全体を入れ替える絵は、下の絵が消え始める(0.75)までに、不透明にする。さもないと、混ざり終わりに、一瞬、透けて細く見える(E42)
        now.moves.set(b.layer, { from: b.degrees, to: a.degrees, fraction: warp * (1 - (s - a.degrees) / (b.degrees - a.degrees)) });
      }
      let mix = this.study.turnMix;
      if (mix < 1) { // 回した絵を薄め、その下に、正面の絵(補正で変形したもの)を、不透明で残す(E44)
        if (a.layer !== base) now.draws.set(a.layer, now.draws.get(a.layer) * mix);
        if (b && now.draws.has(b.layer)) now.draws.set(b.layer, now.draws.get(b.layer) * mix);
        now.alpha.set(base, 1);
      }
      if (a.layer !== base || 0 < strength) now.covers = s <= stages[0] + 1e-6; // 補完(〜__cover)は、最初の段階(12°)までの形に合わせて描かれているので、それより大きく回すときは敷かない
    }
    if (!now.moves.size) return;
    // 首は、いちばん上にある体の絵(襟・胸)の上端が動く分だけ、横へついていく(E45)
    if (0 < this.study.turnNeck) {
      let top: PuppetLayer = null;
      for (let layer of now.moves.keys()) if (this.turnChains.has(layer) && (!top || layer.y < top.y)) top = layer;
      if (top) {
        let move = now.moves.get(top), at = [this.neck.x + this.neck.w / 2, top.y + top.h * 0.1];
        let out = [at[0], at[1]];
        field.add(direction, move.from, move.to, at[0], at[1], move.fraction, out);
        now.neck = (out[0] - at[0]) * this.study.turnNeck;
      }
    }
    // 絵が受け持つ分を引いた、残りのひねり(最後の段階を越えた分)だけを、いままでの変形で動かす
    Object.assign(now.pose, this.body.now);
    now.pose.twist = Math.sign(twist) * Math.max(0, s - last);
  }

  // 回した絵を描く(その後ろに、それを基準に描く絵も)
  private paintTurnArts(gl: PuppetGL, list: PuppetLayer[] | undefined, partOf: Map<PuppetLayer, Part>, m: Parameters, view: PuppetView) {
    for (let art of list || []) {
      this.paintTurnArts(gl, this.turnBefore.get(art), partOf, m, view);
      let strength = this.turnNow.draws.get(art);
      if (0 < strength) this.paint(gl, partOf.get(art), this.warpFor(art, m, view), undefined, undefined, strength);
      this.paintTurnArts(gl, this.turnAfter.get(art), partOf, m, view);
    }
  }

  // 角度別の補正を入れ替える。null で無くす。戻り値は注意書き
  setKeyforms(source: any): string[] {
    this.resetSides();
    this.keyforms = null;
    if (!source) return [];
    let { data, warnings } = parseKeyforms(source);
    if (!data) return warnings;
    data.canvas = data.canvas || [this.size.w, this.size.h];
    this.keyforms = new Keyforms(data, this.size.w / data.canvas[0], this.face.half,
      (point, x, y, yaw, pitch) => this.standard(point.target, x, y, yaw, pitch));
    return warnings;
  }

  // 多視点の形状キーを入れ替える。null で無くす。check を省くと、絵の大きさだけを照合する。戻り値は注意書きと、拒否した理由
  setShapeKeys(source: any, check: ShapeCheck = { width: this.size.w, height: this.size.h }): { warnings: string[], error: string } {
    this.plainKeys = null;
    this.setDepthProfile(null);
    this.shapeError = '';
    if (!source) return { warnings: [], error: null };
    let { data, warnings, error } = parseShapeKeys(source, check);
    if (!data) { this.shapeError = error; return { warnings: warnings, error: error }; }
    this.plainKeys = new ShapeKeys(data, this.size.w / data.canvas[0]);
    this.makeEars();
    return { warnings: warnings, error: null };
  }

  // ---- キャラクター固有の奥行き(E10。研究用。仕組みは puppet-depth.ts) ----

  private get shapeKeyset(): ShapeKeys { return this.study.hybrid && this.hybridKeys || this.plainKeys; }
  private get hybrid(): boolean { return this.study.shapes && this.study.hybrid && !!this.hybridKeys; }

  // 推定・残差・描画が同じ式になるよう、いまの頭の立体と回し方を渡す
  private get depthSpace(): DepthSpace {
    return { head: this.face, relief: this.relief, yawMax: this.yawMax * DEGREE, pitchMax: this.pitchMax * DEGREE, drift: 8 * this.unit, scale: this.plainKeys?.scale ?? 1 };
  }

  // いまの形状キーから、固有の奥行きを推定する(使うには setDepthProfile へ渡す)。skip は、推定に使わない角度(比較の試験用)
  estimateDepth(skip?: (yaw: number, pitch: number) => boolean): DepthEstimate {
    return this.plainKeys ? estimateDepth(this.plainKeys.data, this.depthSpace, skip) : null;
  }

  // 固有の奥行きを入れ替える。null で無くす。合わなければ使わず、理由を返す(study.hybrid でも、形状キーだけの変形に戻る)。
  // omit は、使わないキー(比較の試験用)
  setDepthProfile(source: any, omit?: (yaw: number, pitch: number) => boolean): string {
    this.hybridKeys = null;
    this.featureCache = null;
    this.depthData = source || null;
    if (!source) return this.depthError = '固有の奥行きのデータがありません';
    let { data, error } = parseDepthProfile(source, this.plainKeys?.data, this.depthSpace);
    if (!data) return this.depthError = error;
    this.hybridKeys = new ShapeKeys(this.plainKeys.data, this.plainKeys.scale, { basis: new DepthBasis(data, this.plainKeys.data, this.depthSpace), omit: omit });
    return this.depthError = '';
  }

  get depthProfile(): PuppetDepthProfile { return this.hybridKeys ? this.depthData : null; }

  // 頭の向きの動かし方: 選んだもの(asked)と、実際に使っているもの(used)。A 汎用の立体、B 形状キー、C 固有の奥行き＋残差。違うときは理由が入る
  get deformation(): { asked: 'A' | 'B' | 'C', used: 'A' | 'B' | 'C', reason: string } {
    let asked = !this.study.shapes ? 'A' as const : this.study.hybrid ? 'C' as const : 'B' as const;
    let used = this.hybrid ? 'C' as const : this.shaping ? 'B' as const : 'A' as const;
    return { asked: asked, used: used, reason: asked === used ? '' : !this.plainKeys ? this.shapeError || '形状キーのデータがありません' : this.depthError };
  }

  // 固有の奥行きの、顔の面(試験ページの表示用)。x・y は絵の座標
  surfaceDepth(x: number, y: number): { own: number, generic: number } {
    let basis = this.hybridKeys?.options.basis;
    return { own: basis ? basis.depth(x, y) : NaN, generic: faceDepth(this.face, x, y) };
  }

  // ---- 目印の点(config.marks) ----

  // 書いてある目印で、自動の位置を置き換える。首を傾ける中心は、書いていなければ顎と首の付け根から決め直す
  private applyMarks() {
    let marks = this.config.marks || {}, { head } = this.auto;
    this.jaw = marks.jaw ?? this.auto.jaw;
    this.neck = { ...this.auto.neck };
    if (marks.neck !== undefined) this.neck.h = Math.max(1, marks.neck - this.neck.y);
    let below = Math.min(head.h * 0.3, Math.max(0, this.neck.y + this.neck.h - this.jaw));
    this.pivot = marks.pivot ? { x: marks.pivot[0], y: marks.pivot[1] } : { x: head.x + head.w / 2, y: this.jaw + below * 0.4 };
  }

  // 目印の点を入れ替える(試験ページで動かしたとき)。null で全部自動に戻す
  setMarks(source: PuppetMarks) {
    let marks = marksOf(source, this.size);
    this.config = { ...this.config, marks: Object.keys(marks).length ? marks : undefined };
    this.applyMarks();
    this.featureCache = null;
    if (this.shapeKeyset) this.makeEars();
  }

  // 目印の点の、自動の位置といまの位置(PSD の座標)。耳の付け根は、形状キーがあるときだけ
  get landmarks(): { auto: { jaw: number, neck: number, pivot: number[] }, now: { jaw: number, neck: number, pivot: number[] }, ears: { side: string, auto: number[][], roots: number[][] }[], head: Box } {
    let a = this.auto;
    return {
      auto: { jaw: a.jaw, neck: a.neck.y + a.neck.h, pivot: [a.pivot.x, a.pivot.y] },
      now: { jaw: this.jaw, neck: this.neck.y + this.neck.h, pivot: [this.pivot.x, this.pivot.y] },
      ears: [...this.ears].map(([side, ear]) => ({ side: side, auto: ear.auto, roots: ear.roots })),
      head: a.head,
    };
  }

  // 耳ごとの付け根・中心・いちばん外の点。付け根は目印(config.marks.ears)、データ(role が attachment)、PSD の耳と顔の重なりの上端・下端の順
  private makeEars() {
    this.ears.clear();
    let face = this.layers.find(layer => layer.role === 'face' && !layer.hidden);
    let faceData = face && pixels(this.images[this.layers.indexOf(face)]);
    for (let side of ['L', 'R']) {
      let group = ('ear_' + side) as ShapeGroup, points = this.shapeKeyset.pointsOf(group);
      let layer = this.layers.find(item => item.role === 'ear' && item.side === side && !item.hidden);
      if (!layer || !points.length) continue;
      let outer = points.reduce((a, b) => Math.abs(b[0] - this.face.x) > Math.abs(a[0] - this.face.x) ? b : a);
      let roots: number[][] = this.shapeKeyset.rootsOf(group), guessed = false;
      if (!roots) {
        guessed = true;
        let data = pixels(this.images[this.layers.indexOf(layer)]), found: number[][] = [];
        for (let y = 0; data && faceData && y < data.height; y += 2) for (let x = 0; x < data.width; x += 2) {
          if (data.data[(y * data.width + x) * 4 + 3] < 128) continue;
          let fx = layer.x + x - face.x, fy = layer.y + y - face.y;
          if (fx < 0 || fy < 0 || faceData.width <= fx || faceData.height <= fy || faceData.data[(fy * faceData.width + fx) * 4 + 3] < 128) continue;
          found.push([layer.x + x, layer.y + y]);
        }
        if (20 <= found.length) {
          found.sort((a, b) => a[1] - b[1]);
          let mean = (list: number[][]) => [list.reduce((s, p) => s + p[0], 0) / list.length, list.reduce((s, p) => s + p[1], 0) / list.length];
          let part = Math.max(3, Math.floor(found.length * 0.1));
          roots = [mean(found.slice(0, part)), mean(found.slice(-part))];
        } else {
          // 重なりが無ければ、耳の顔側の縁の 30% と 80% の高さ
          let inner = layer.x + (layer.x + layer.w / 2 < this.face.x ? layer.w : 0);
          roots = [[inner, layer.y + layer.h * 0.3], [inner, layer.y + layer.h * 0.8]];
        }
      }
      let auto = roots, marked = this.config.marks?.ears?.[side as PuppetSide];
      if (marked?.length === 2) { roots = marked.map(point => point.slice()); guessed = false; }
      this.ears.set(side, { roots: roots, outer: outer, size: Math.max(layer.w, layer.h), guessed: guessed, auto: auto });
    }
  }

  // 耳の付け根(研究用の表示): 元の位置、いまの位置、推定か
  get earRoots(): { side: string, roots: number[][], now: number[][], guessed: boolean }[] {
    let out: { side: string, roots: number[][], now: number[][], guessed: boolean }[] = [];
    for (let [side, ear] of this.ears) {
      let now = ear.roots.map(root => {
        let at = [0, 0];
        if (this.now && this.lastView) this.warp(root[0], root[1], 'face', this.now, this.lastView, at);
        else at = root.slice();
        return at;
      });
      out.push({ side: side, roots: ear.roots, now: now, guessed: ear.guessed });
    }
    return out;
  }

  get shapeKeys(): ShapeKeys { return this.shapeKeyset; }
  private get shaping(): boolean { return !!this.shapeKeyset && this.study.shapes; }

  get headBox(): Box { return this.head; }

  dispose() {
    this.release();
    if (this.plainImages) this.images = this.plainImages;
    for (let [index, image] of this.turnPlain) { this.images[index] = image; }
    this.turnPlain.clear();
    for (let image of [...this.images, ...this.pictures.maskImages, ...this.sides.map(side => side.image)]) (image as ImageBitmap).close?.();
    this.images = [];
  }

  draw(canvas: HTMLCanvasElement, motion: FaceMotion, view: PuppetView, manual: { [name: string]: number } = {}) {
    let gl = PuppetGL.instance;
    // WebGLの文脈が失われている間は、消さずに最後の絵を残す(復帰したら generation が変わって入れ直す)
    if (!this.images.length || !gl.gl || gl.gl.isContextLost() || !canvas.width || !canvas.height) return;
    let context = canvas.getContext('2d');
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    this.padSeams();
    this.matchTurnColors();
    if (this.generation !== gl.generation) this.upload(gl);

    let tune = this.study;
    if (tune.cameraSmile && motion) motion = { ...motion, expressions: withoutSmile(motion.expressions, tune.cameraSmile) };
    let goal = expressionShape(manual, motion?.expressions, tune.cameraSmile);
    this.chosenCorner = tune.cameraSmile ? expressionShape(manual).corner : 1;
    // delta が NaN だと rate も NaN になり、表情が二度と動かなくなるので有限な値に直す
    let delta = Number.isFinite(view.delta) ? Math.min(0.1, Math.max(0.001, view.delta)) : 0.033;
    let rate = 1 - Math.exp(-delta / 0.09);
    if (tune.speechStyle) {
      // 音節の切れ目で口元がちらつかないよう、話し終えてから少しの間は「話している」とみなす
      let voice = Math.max(0, ...['aa', 'ih', 'ou', 'ee', 'oh'].map(name => motion?.expressions?.[name] || 0));
      this.speaking = follow(this.speaking, 0.08 < voice ? 1 : 0, delta, 0.06, 0.35, 0);
      if (this.speaking < 0.001) this.speaking = 0;
      goal = speakingShape(goal, this.speaking, tune.speechStyle);
    } else this.speaking = 0;
    for (let key of Object.keys(this.shape) as (keyof ExpressionShape)[]) {
      if (!Number.isFinite(this.shape[key])) this.shape[key] = goal[key]; // 壊れていたら目標へ戻す
      else this.shape[key] += (goal[key] - this.shape[key]) * (tune.faceOrder ? 1 - Math.exp(-delta / shapePace(key, tune.faceOrder)) : rate);
    }
    // 視線につられて、頭と体が遅れて向く(puppet-gaze.ts)
    if (view.time && !view.reference) this.gaze.step(delta, tune, { yaw: motion?.eyeYaw || 0, pitch: motion?.eyePitch || 0 }, motion?.idle || 0);
    else this.gaze.reset();
    if (motion && (tune.gazeTurn || tune.gazeWander)) {
      let g = this.gaze;
      motion = { ...motion, eyeYaw: motion.eyeYaw + g.eyeYaw, eyePitch: motion.eyePitch + g.eyePitch, headYaw: motion.headYaw + g.headYaw, headPitch: motion.headPitch + g.headPitch };
    }
    let m = this.now = toParameters(motion, this.shape);
    let limited = (angle: number, full: number, max: number, limit: number) =>
      softLimit((angle || 0) / full * max, this.study.limit ? limit : max, max, this.study.limitKnee) / max || 0;
    m.yaw = limited(motion?.headYaw, 30, this.yawMax * DEGREE, this.study.yawLimit);
    m.pitch = limited(motion?.headPitch, 20, this.pitchMax * DEGREE, this.study.pitchLimit);
    if (this.hybrid) {
      // キーのある範囲で止める。顔だけが端で止まり、髪や汎用の立体だけが先へ回ることのないようにする。範囲を広く設定していても、ゆるやかに近づける
      let { yaws, pitches } = this.hybridKeys.data, reach = (list: number[]) => Math.min(-list[0], list[list.length - 1]);
      let hold = (now: number, angle: number, full: number, max: number, limit: number, range: number) => {
        let soft = this.study.limit && range < limit ? limited(angle, full, max, range) : now;
        return Math.min(range / max, Math.max(-range / max, soft));
      };
      m.yaw = hold(m.yaw, motion?.headYaw, 30, this.yawMax * DEGREE, this.study.yawLimit, reach(yaws));
      m.pitch = hold(m.pitch, motion?.headPitch, 20, this.pitchMax * DEGREE, this.study.pitchLimit, reach(pitches));
    }
    this.hopping(m, view, manual, !!(motion?.body || motion?.hand));
    this.posing(m, motion, view, manual);
    this.turning();
    this.handNow = motion?.hand && view.time && !view.reference && this.hasHand(motion.hand.name) ? motion.hand : null;
    this.physicalHand(view);
    this.swingArms(view);
    this.keyforms?.pose(m.yaw * this.yawMax * DEGREE, m.pitch * this.pitchMax * DEGREE);
    // 形状キーは pitch 正が上向き(エンジンは下向き)
    if (this.shapeKeyset) this.shapeKeyset.method = this.study.shapeMethod;
    this.shapeKeyset?.pose(m.yaw * this.yawMax * DEGREE, -m.pitch * this.pitchMax * DEGREE);
    this.lastView = view;
    this.earMaps.clear();
    if (this.shaping && 0 < this.study.earMode) {
      let tuning = { mode: this.study.earMode, keep: this.study.earKeep, least: this.study.earLeast, lock: this.study.earLock, depth: this.study.earDepth };
      let reach = Math.max(...this.shapeKeyset.data.yaws.map(Math.abs)) || 1;
      for (let [side, ear] of this.ears) {
        let group = ('ear_' + side) as ShapeGroup;
        if (!this.shapeKeyset.has(group)) continue;
        // 向かって右を向く(yaw 正)と、向かって右の耳が奥になる
        let far = this.study.earFar ? Math.min(1, Math.max(0, (side === 'R' ? 1 : -1) * this.shapeKeyset.yaw / reach)) : undefined;
        let moves = ear.roots.map(root => { let move = [0, 0]; this.shapeKeyset.move('face', root[0], root[1], move); return move; });
        this.earMaps.set(group, earMap(this.shapeKeyset.affineOf(group), ear.roots, moves, ear.outer, ear.size, { ...tuning, far: far }));
      }
    }
    this.swing(m, view);
    this.breathe(m, view);
    // 構図: zoom 0 で全体、1 で顔のアップ
    let target = this.frame = frame(this.whole, this.head, canvas.width, canvas.height, view.zoom);
    gl.begin(canvas.width, canvas.height, target.scale, target.x, target.y);

    // 口の差分を選ぶ。選ばれたら、その差分が置き換えるレイヤー(唇・歯・舌・口内)は描かない
    let mode = Math.round(this.study.mouthMode);
    let mixing = this.mouthNow = mode === 0 || mode === 2 || view.reference || this.study.solo !== null ? null : this.mixMouth(m, motion, view);
    let variant = mixing || mode === 2 && !view.reference ? null : this.chooseMouth(m, motion, view);
    m.jaw = m.mouth * (mode === 0 ? 1 : this.study.jawFollow);
    if (mixing) m.jaw = mixing.open * this.study.jawFollow;
    this.flatMouth = variant === ORIGINAL_MOUTH;
    let replaced = variant && !this.flatMouth ? this.replacedBy('mouthShape', '', variant) : null;
    if (mixing) replaced = this.mix.replaced;
    // 目の差分(閉じ目・半目・笑い目)。選ばれた側は、置き換えるレイヤーを描かない
    let eyeChoice: { [side: string]: string } = { L: null, R: null };
    for (let side of ['L', 'R']) {
      let chosen = this.chooseEye(side, m, view);
      if (chosen === 'half' && !this.bakedHalf(side)) this.holdHalf(side, m);
      if (!chosen) continue;
      eyeChoice[side] = chosen;
      replaced = new Set([...(replaced || []), ...this.replacedBy('eyeShape', side, chosen)]);
    }

    // 漫画風の目・口・漫符(E12)。PSD に専用の絵(variant が toon_ で始まる差分)があればそれを、無ければ基本素材を描く
    let toons = this.study.solo === null && !view.reference ? this.pickToons(manual, motion, view) : [];
    let onFace: ToonSymbol[] = [], onTop: ToonSymbol[] = [], marks = new Set<string>();
    this.toonIris = null;
    for (let symbol of toons) {
      let own = this.layers.filter(layer => layer.hidden && layer.variant === symbol.id);
      if (symbol.place === 'iris') { this.toonIris = symbol; continue; }
      if (symbol.place === 'eye') for (let side of ['L', 'R']) {
        eyeChoice[side] = symbol.id;
        let names = own.some(layer => layer.side === side) ? this.replacedBy('eyeShape', side, symbol.id) : this.featureNames('eye', side);
        replaced = new Set([...(replaced || []), ...names]);
      } else if (symbol.place === 'mouth') {
        mixing = this.mouthNow = null;
        this.flatMouth = false;
        m.jaw = 0;
        variant = symbol.id;
        replaced = new Set([...(replaced || []), ...(own.length ? this.replacedBy('mouthShape', '', symbol.id) : this.featureNames('mouth', ''))]);
      } else if (own.length) marks.add(symbol.id);
      if (symbol.place === 'face') onFace.unshift(symbol); // 涙や影は、記号の目・口より奥
      else (symbol.place === 'top' ? onTop : onFace).push(symbol);
    }

    for (let side of ['L', 'R']) {
      if (eyeChoice[side]) continue;
      let key = side === 'L' ? 'openL' as const : 'openR' as const;
      m[key] = lidOpen(m[key], m.gazeY, this.study.lidFollow);
    }

    let done: { [key: string]: boolean } = {};
    this.painted.clear();
    let partOf = this.turnLayers.size || this.coverLayers.size ? new Map(this.parts.map(item => [item.layer, item] as [PuppetLayer, Part])) : null;
    for (let [index, part] of this.parts.entries()) {
      let role = part.layer.role, side = part.layer.side;
      // 体を回すときに下へ敷く補完は、追従先(上腕の手前に描く腕の下)の前に描く
      if (partOf && this.turnNow.covers) for (let cover of this.coversBefore.get(part.layer) || []) this.paint(gl, partOf.get(cover), this.warpFor(cover, m, view));
      if (partOf && this.turnNow.draws.size) this.paintTurnArts(gl, this.turnBefore.get(part.layer), partOf, m, view);
      if (index === this.toonIndex + 1) for (let symbol of onFace.splice(0)) this.paintToon(gl, symbol, m, view);
      if (this.study.solo !== null) {
        // 研究用: 1枚だけを、切り抜きなしで描く
        if (part.layer.name === this.study.solo && !this.paintSide(gl, part, m, view)) this.paint(gl, part, this.warpFor(part.layer, m, view), 'normal', null);
        continue;
      }
      if (part.layer.sway === 'common' && !this.study.hairBase) continue;
      if (this.study.only && !this.within(part.layer)) continue;
      if (this.study.hide && part.layer.name === this.study.hide) continue;
      if (part.layer.hidden) {
        if (mixing && role === 'mouthShape') {
          if (!done.mix) this.drawMouthMix(gl, mode, m, view);
          done.mix = true;
          continue;
        }
        // 非表示のレイヤー(差分)は、選ばれた口・目の差分だけを描く
        let picked = role === 'mouthShape' ? variant && part.layer.variant === variant
          : role === 'eyeShape' ? eyeChoice[side] && part.layer.variant === eyeChoice[side]
          : this.turnLayers.has(part.layer) || this.coverLayers.has(part.layer) ? false // 回した絵・補完は、正面の絵の前後で描く
          : this.hands.has(part.layer) ? this.handNow && 0 < this.handNow.show && this.isHand(part.layer, this.handNow.name) : marks.has(part.layer.variant);
        if (!picked) continue;
      } else if (replaced?.has(part.layer.name)) {
        continue;
      }
      if (role === 'face' && this.shadow && !done.shadow) {
        done.shadow = true;
        // 顎が下がった分だけ、影も下げる(首の下端では動かさない)
        let sink = (mixing ? m.jaw * 5 * this.unit : 0) + this.jawShadowDrop(m), { y: top, h: long } = this.neck;
        let strength = Math.min(1, this.study.chinShadow), castShare = this.cast ? Math.min(1, this.study.chinCast) : 0;
        if (castShare < 1) this.paint(gl, this.shadow, (x, y, out) => this.warp(x, y + sink * (1 - smooth((y - top) / long)), 'neck', m, view, out, null), 'multiply', undefined, strength * (1 - castShare));
        if (0 < castShare) this.paintCast(gl, part, m, view, strength * castShare);
      }
      if (EYE.has(role) && this.eyes[side]) {
        if (!done[side]) this.drawEye(gl, side, m, view);
        done[side] = true;
      } else if (MOUTH.has(role) && this.mouth && !this.flatMouth) {
        if (!done.mouth) this.drawMouthInside(gl, m, view);
        done.mouth = true;
      } else if (this.handNow && (this.hands.has(part.layer) || (this.joints.get(part.layer)?.part === 'lower' && this.handOn(part.layer.side) || this.joints.get(part.layer)?.part === 'upper' && this.handRaised(part.layer.side)))) {
        // 手のポーズ: 普通の前腕と、手のポーズの絵を、短い間に入れ替える
        let strength = Math.min(1, 2 * (part.layer.hidden ? this.handNow.show : 1 - this.handNow.show)); // 途中で腕全体が透けないよう、どちらかは必ず濃く描く
        if (0 < strength) this.paint(gl, part, this.warpFor(part.layer, m, view), undefined, undefined, strength);
      } else if (!this.paintSide(gl, part, m, view)) {
        // 全体を入れ替える回した絵があるときは、元の絵を薄くしていく(入れ替わると描かない)
        let alpha = this.turnNow.alpha.get(part.layer) ?? 1, fade = role === 'face' && !part.window ? this.jawFade(m) : null;
        if (0 < alpha && fade) {
          // 顎の下の縁(輪郭線)だけを薄くして、後ろの首の肌が透けるようにする(E50)
          let mask = this.jawMask(gl, part), warp = this.warpFor(part.layer, m, view);
          this.paint(gl, part, warp, undefined, mask.keep, alpha);
          this.paint(gl, part, warp, undefined, mask.core, alpha * (1 - fade.core));
          this.paint(gl, part, warp, undefined, mask.left, alpha * (1 - fade.left));
          this.paint(gl, part, warp, undefined, mask.right, alpha * (1 - fade.right));
        } else if (0 < alpha) this.paint(gl, part, this.warpFor(part.layer, m, view), undefined, undefined, alpha);
      }
      if (this.study.bodyDepth && (role === 'body' || role === 'neck') && !part.layer.hidden && !part.window) this.paintShade(gl, part, m, view);
      // 体を回した絵は、元の絵の次に、ひねりの量に合わせて重ねる
      if (partOf && this.turnNow.draws.size) this.paintTurnArts(gl, this.turnAfter.get(part.layer), partOf, m, view);
    }
    for (let symbol of [...onFace, ...onTop]) this.paintToon(gl, symbol, m, view);
    context.imageSmoothingQuality = 'high';
    context.drawImage(gl.canvas, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  }

  // ---- 顎が首に落とす影(E52) ----

  // 顎の形を下へずらしてぼかした影を、顔と同じ変形で動かし、首の形の内側だけに描く。
  // 横を向けば顎と一緒に横へ、上を向けば顎と一緒に上へ動き、下の縁は首と同じ動きへ移っていく
  private paintCast(gl: PuppetGL, face: Part, m: Parameters, view: PuppetView, strength: number) {
    let neck = this.parts.find(part => part.layer.role === 'neck' && part.layer.blend === 'normal' && !part.layer.hidden);
    if (!neck) return;
    let drop = this.jawShadowDrop(m), { y: top, h: long } = this.neck, faceWarp = this.warpFor(face.layer, m, view);
    neck.mesh.deform(this.warpFor(neck.layer, m, view));
    gl.clearMasks();
    gl.mask(MASK_NECK, 0, () => gl.draw(neck.mesh, neck.texture, 'normal', 1, 0.5, neck.window));
    gl.clipped(MASK_NECK, () => this.paint(gl, this.cast, (x, y, out) => {
      faceWarp(x, y, out);
      out[1] += drop * (1 - smooth((y - top) / long));
    }, 'multiply', undefined, strength));
  }

  // ---- 顎から首へのなじみ(E50) ----

  // 斜め上を向くほど、顎の下の縁(輪郭線)を薄くする割合(0〜1)。中央から先に消え、上を向くほど横へ広がる。
  // 向いた側は早く消え、反対側(頬の側)の線は残りやすい。左・右は画面の左・右
  private jawFade(m: Parameters): { core: number, left: number, right: number } {
    let amount = this.study.jawBlend;
    if (!(0 < amount)) return null;
    // 1 を超えた分は、浅い角度から効かせる(横を向くだけでも少し効く)。反対側に残す線も減らす
    let more = Math.max(1, amount), strength = Math.min(1, amount);
    let up = Math.min(1.5, Math.max(0, -m.pitch) / 0.7 * more + 0.5 * (more - 1) * Math.abs(m.yaw));
    let core = strength * smooth(up / 0.6), outer = strength * smooth((up - 0.25) / 0.75);
    let side = (towards: number) => outer * (1 - 0.6 / more * smooth(towards)); // 向きとは反対の側は、4 割だけ(1 を超えると減る)
    return { core: Math.min(1, core), left: Math.min(1, side(m.yaw)), right: Math.min(1, side(-m.yaw)) };
  }

  // 上を向くほど、顎の下の影を下へ下げる量(絵の座標。顎の裏が明るく見える分)
  private jawShadowDrop(m: Parameters): number {
    let amount = this.study.jawShadow;
    return 0 < amount ? amount * smooth(Math.max(0, -m.pitch) / 0.7) * 0.06 * this.headBounds.h : 0;
  }

  // 顔の絵の、顎に近い下の縁(輪郭線)だけの型を、中央・左・右に分けたものと、その残り。首の幅のあたりを対象にする
  private jawMask(gl: PuppetGL, part: Part): { core: PuppetWindow, left: PuppetWindow, right: PuppetWindow, keep: PuppetWindow } {
    let found = this.jawMasks.get(part.layer);
    if (found) return found;
    let layer = part.layer, index = this.layers.indexOf(layer), source = (this.plainImages ? this.plainImages[index] : this.images[index]) as ImageBitmap;
    let w = source.width, h = source.height, scale = w / layer.w;
    let sharp = document.createElement('canvas'), soft = document.createElement('canvas');
    sharp.width = soft.width = w;
    sharp.height = soft.height = h;
    let a = sharp.getContext('2d'), b = soft.getContext('2d');
    a.drawImage(source, 0, 0);
    b.filter = `blur(${Math.max(1, 0.007 * this.headBounds.w * scale)}px)`;
    b.drawImage(source, 0, 0);
    let from = a.getImageData(0, 0, w, h).data, blurred = b.getImageData(0, 0, w, h).data;
    let centre = this.neck.x + this.neck.w / 2, half = this.neck.w / 2, head = this.headBounds;
    let start = this.jaw - 0.32 * head.h, ramp = 0.12 * head.h;
    let names = ['core', 'left', 'right', 'keep'], canvases = names.map(() => { let canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return canvas; });
    let datas = canvases.map(canvas => canvas.getContext('2d').createImageData(w, h));
    for (let y = 0; y < h; y++) {
      let vertical = smooth((layer.y + y / scale - start) / ramp);
      for (let x = 0; x < w; x++) {
        let at = (y * w + x) * 4 + 3;
        let edge = from[at] ? Math.min(1, Math.max(0, (1 - blurred[at] / 255) * 2.2)) : 0;
        let dx = layer.x + x / scale - centre;
        let narrow = 1 - smooth((Math.abs(dx) - half * 0.9) / (half * 0.7)), wide = 1 - smooth((Math.abs(dx) - half * 1.5) / (half * 0.9));
        let ring = Math.max(0, wide - narrow), base = edge * vertical;
        let core = base * narrow, left = dx < 0 ? base * ring : 0, right = 0 <= dx ? base * ring : 0;
        datas[0].data[at] = Math.round(255 * core);
        datas[1].data[at] = Math.round(255 * left);
        datas[2].data[at] = Math.round(255 * right);
        datas[3].data[at] = Math.round(255 * (1 - core - left - right));
      }
    }
    canvases.forEach((canvas, i) => canvas.getContext('2d').putImageData(datas[i], 0, 0));
    let make = (canvas: HTMLCanvasElement): PuppetWindow => ({ texture: gl.texture(canvas), x: layer.x, y: layer.y, w: layer.w, h: layer.h });
    found = { core: make(canvases[0]), left: make(canvases[1]), right: make(canvases[2]), keep: make(canvases[3]) };
    this.jawMasks.set(layer, found);
    return found;
  }

  // ---- 体のひねりの奥行き(E46) ----

  // ひねりで、前の面に乗る割合。後ろ髪は逆向きに動かす(奥の物は、手前と逆へずれる)。
  // 襟・留め具など、体の面に付いた小物を、体より大きく動かすと、止め布から離れて見えるので、動かさない(試して、やめた)
  private depthFront(layer: PuppetLayer, role: PuppetRole): number {
    let depth = this.study.bodyDepth;
    if (role === 'hairBack') return -0.4 * depth;
    return role === 'ear' ? 0 : 1;
  }

  // 回る側を明るく、反対側を暗くする。部品と同じ形に色を塗った絵を、横に滑らかな型で重ねる
  private paintShade(gl: PuppetGL, part: Part, m: Parameters, view: PuppetView) {
    let twist = this.body.now.twist, frame = this.bodyFrame;
    if (!twist || !frame) return;
    let amount = this.study.bodyDepth * Math.min(1, Math.abs(twist) / 15);
    if (amount < 0.01) return;
    let index = this.layers.indexOf(part.layer), art = this.shadeArt.get(part.layer);
    if (!art) {
      let tint = (color: string) => {
        let source = this.plainImages ? this.plainImages[index] : this.images[index];
        let canvas = document.createElement('canvas');
        canvas.width = (source as ImageBitmap).width;
        canvas.height = (source as ImageBitmap).height;
        let context = canvas.getContext('2d');
        context.drawImage(source as CanvasImageSource, 0, 0);
        context.globalCompositeOperation = 'source-in';
        context.fillStyle = color;
        context.fillRect(0, 0, canvas.width, canvas.height);
        return gl.texture(canvas);
      };
      art = { dark: tint('#1b2140'), light: tint('#ffffff') };
      this.shadeArt.set(part.layer, art);
    }
    if (!this.shadeRamp || this.shadeRamp.cx !== frame.cx || this.shadeRamp.wide !== frame.wide) {
      this.freeRamp(gl);
      let ramp = (far: boolean) => {
        let canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 1;
        let context = canvas.getContext('2d'), data = context.createImageData(64, 1);
        for (let i = 0; i < 64; i++) {
          let u = (i + 0.5) / 64, t = Math.min(1, Math.max(0, far ? 1 - 2 * u : 2 * u - 1));
          data.data[i * 4 + 3] = Math.round(255 * t * t * (3 - 2 * t));
        }
        context.putImageData(data, 0, 0);
        return { texture: gl.texture(canvas), x: frame.cx - 1.3 * frame.wide, y: -20000, w: 2.6 * frame.wide, h: 40000 };
      };
      this.shadeRamp = { far: ramp(true), near: ramp(false), cx: frame.cx, wide: frame.wide };
    }
    // ひねりが正のとき、右側が近づく(筒の上で、右の点は外へ、左の点は中心へ動く)
    let far = 0 < twist ? this.shadeRamp.far : this.shadeRamp.near, near = 0 < twist ? this.shadeRamp.near : this.shadeRamp.far; // far: 左が濃い型、near: 右が濃い型(ひねりが負なら入れ替える)
    let warp = this.warpFor(part.layer, m, view);
    this.paint(gl, { ...part, texture: art.dark, window: far }, warp, 'normal', far, 0.4 * amount);
    this.paint(gl, { ...part, texture: art.light, window: near }, warp, 'normal', near, 0.12 * amount);
  }

  private freeRamp(gl: PuppetGL) {
    if (!this.shadeRamp) return;
    gl.gl.deleteTexture(this.shadeRamp.far.texture);
    gl.gl.deleteTexture(this.shadeRamp.near.texture);
    this.shadeRamp = null;
  }

  private paint(gl: PuppetGL, part: Part, warp: Warp, blend = part.layer?.blend, window = part.window, strength = 1) {
    part.mesh.deform(warp);
    this.painted.add(part.mesh);
    let opacity = (part.layer?.opacity ?? 1) * strength;
    // 照れ・笑顔では頬の赤みを濃くする。表情がなければ元の濃さのまま
    if (part.layer?.role === 'blush' && 0 < this.shape.blush) {
      opacity = Math.min(1, opacity + (1 - opacity) * this.shape.blush * 0.85);
    }
    gl.draw(part.mesh, part.texture, blend, opacity, 0, window);
  }

  // ---- 漫画風の表情(E12。絵は puppet-toon.ts) ----

  // 選んでいる記号。口は、カメラで話している間だけ、ふつうの口に戻す
  private pickToons(manual: { [name: string]: number }, motion: FaceMotion, view: PuppetView): ToonSymbol[] {
    let found = toonsOf(manual), now = Number.isFinite(view.time) ? view.time : 0;
    for (let id of [...this.toonSince.keys()]) if (!found.some(symbol => symbol.id === id)) this.toonSince.delete(id);
    for (let symbol of found) if (!this.toonSince.has(symbol.id)) this.toonSince.set(symbol.id, now);
    let talk = ['aa', 'ih', 'ou', 'ee', 'oh'].reduce((sum, name) => sum + (motion?.expressions?.[name] || 0), 0);
    this.toonTalking = (this.toonTalking ? 0.08 : 0.2) < talk;
    return found.filter(symbol => symbol.place !== 'mouth' || !this.toonTalking);
  }

  // 目・口をつくるレイヤーの名前(記号に差し替えるとき、描かない)
  private featureNames(kind: string, side: string): string[] {
    return this.layers.filter(layer => !layer.hidden && PATCH[layer.role] === kind && (!side || layer.side === side)).map(layer => layer.name);
  }

  // 置く所(絵の座標。中心と、半分の大きさ)
  private toonSpots(symbol: ToonSymbol): { x: number, y: number, half: number, side: PuppetSide }[] {
    let eyes = (['L', 'R'] as PuppetSide[]).map(side => ({ side: side, box: this.patches['eye' + side]?.box })).filter(item => item.box);
    if (symbol.place === 'eye') return eyes.map(({ side, box }) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2, half: box.w / 2 * 1.15, side: side }));
    if (symbol.place === 'iris') {
      return eyes.map(({ side }) => ({ side: side, iris: this.looks[side]?.shape.iris })).filter(item => item.iris)
        .map(({ side, iris }) => ({ x: iris.x + iris.w / 2, y: iris.y + iris.h / 2, half: Math.min(iris.w, iris.h) / 2, side: side }));
    }
    let head = this.headBounds, wide = head.w;
    if (symbol.place === 'mouth') {
      let box: Box = this.layers.find(item => item.role === 'mouthShape' && item.variant === 'closed') || this.patches.mouth?.box;
      return box ? [{ x: box.x + box.w / 2, y: box.y + box.h / 2, half: wide / 10, side: '' }] : [];
    }
    let cx = head.x + wide / 2, cy = eyes.length ? eyes.reduce((sum, item) => sum + item.box.y + item.box.h / 2, 0) / eyes.length : head.y + head.h * 0.5;
    if (symbol.at) return symbol.at.map(([x, y, size]) => ({ x: cx + x * wide, y: cy + y * wide, half: size * wide, side: x < 0 ? 'L' : 'R' }));
    // 置く所の指定が無い漫符(涙)は、目の下から顎の手前まで
    return eyes.map(({ side, box }) => {
      let from = box.y + box.h * 0.72, half = (this.jaw - from) * 0.46;
      return { x: box.x + box.w / 2, y: from + half, half: half, side: side };
    });
  }

  private toonPart(gl: PuppetGL, symbol: ToonSymbol, spot: { x: number, y: number, half: number, side: PuppetSide }, index: number): Part {
    let key = symbol.id + index, part = this.toonParts.get(key);
    if (part) return part;
    if (!this.toonLine) {
      let lash = this.layers.findIndex(layer => layer.role === 'lashUpper' && !layer.hidden);
      let color = 0 <= lash ? averageColor(this.images[lash]).match(/\d+/g)?.map(Number) : null;
      // 明るいまつ毛でも線が見えるように、暗くする
      this.toonLine = `rgb(${(color?.length === 3 ? color : [80, 50, 55]).map(value => Math.round(Math.min(value, 110) * 0.75)).join(', ')})`;
    }
    let roles: { [place: string]: PuppetRole } = { eye: 'eyeShape', iris: 'iris', mouth: 'mouthShape', face: 'blush', top: 'hat' };
    let { x, y, half, side } = spot;
    let mesh = new Mesh(x - half, y - half, half * 2, half * 2, 10, 10), texture = gl.texture(drawToon(symbol, this.toonLine, half * 3, symbol.mirror && side === 'R'));
    let layer: PuppetLayer = { name: symbol.id, role: roles[symbol.place], side: side, blend: 'normal', opacity: 1, x: x - half, y: y - half, w: half * 2, h: half * 2, offset: 0, length: 0, mime: '' };
    this.toonParts.set(key, part = { layer: layer, mesh: mesh, texture: texture });
    return part;
  }

  // 基本素材を描く。only は、片目だけ描くとき。before は、顔の向きを掛ける前の動き(瞳の視線)
  private paintToon(gl: PuppetGL, symbol: ToonSymbol, m: Parameters, view: PuppetView, only: string = null, before: Warp = null) {
    let t = view.time ? view.time - (this.toonSince.get(symbol.id) ?? 0) : 0, pop = view.time ? popScale(t) : 1;
    this.toonSpots(symbol).forEach((spot, index) => {
      if (only && spot.side !== only) return;
      // 専用の絵がある所は、レイヤーの順番で描いてある
      if (this.layers.some(layer => layer.hidden && layer.variant === symbol.id && (symbol.place !== 'eye' || layer.side === spot.side))) return;
      let part = this.toonPart(gl, symbol, spot, index), move = toonMotion(symbol.move, t, index);
      let turn = symbol.mirror && spot.side === 'R' ? -move.turn : move.turn;
      let cos = Math.cos(turn) * move.scale * pop, sin = Math.sin(turn) * move.scale * pop;
      this.paint(gl, part, (x, y, out) => {
        let dx = x - spot.x, dy = y - spot.y;
        out[0] = spot.x + dx * cos - dy * sin + move.dx * spot.half;
        out[1] = spot.y + dx * sin + dy * cos + move.dy * spot.half;
        before?.(out[0], out[1], out);
        this.warp(out[0], out[1], part.layer.role, m, view, out, null, spot.side);
      }, 'normal', undefined, move.opacity);
    });
  }

  // ---- 視点別素材(研究用。仕組みは puppet-view.ts) ----

  get hasSides(): boolean { return 0 < this.sides.length; }

  private resetSides() { for (let side of this.sides) side.states.clear(); }

  // 斜めの絵があって、その向きへ首を回していれば、正面の絵と混ぜて描く。正面では何もしない(原画のまま描かせる)
  private paintSide(gl: PuppetGL, part: Part, m: Parameters, view: PuppetView): boolean {
    if (!this.study.views || this.shaping || part.layer.blend !== 'normal') return false;
    let yaw = m.yaw * this.yawMax * DEGREE;
    let side = this.sides.find(item => item.material.target === part.layer.name && 0 < item.material.yaw * yaw);
    if (!side) return false;
    let { shape, front, side: amount } = viewWeights(Math.min(1, yaw / side.material.yaw), !PATCH[part.layer.role]);
    let state = this.sideState(side, part.layer), warp = this.warpFor(part.layer, m, view);
    if (!side.texture) side.texture = gl.texture(side.image);
    let sin = Math.sin(m.roll) * shape, cos = Math.cos(m.roll) * shape, out = [0, 0];
    for (let i = 0; i < state.shift.length; i += 2) {
      let ex = state.shift[i], ey = state.shift[i + 1];
      warp(state.mesh.base[i], state.mesh.base[i + 1], out);
      state.mesh.moved[i] = out[0] + ex * cos - ey * sin;
      state.mesh.moved[i + 1] = out[1] + ex * sin + ey * cos;
    }
    this.painted.add(state.mesh);
    gl.drawMix(state.mesh, part.texture, state.front, front * part.layer.opacity, side.texture, state.side, amount * part.layer.opacity);
    return true;
  }

  // 斜めの絵と正面の絵の対応を求める。網目は、張り出した頬や、広くなった鼻の絵まで覆うように、正面の絵より広げる
  private sideState(side: Side, layer: PuppetLayer): SideState {
    let keys = !!this.keyforms && this.study.keyforms, state = side.states.get(keys);
    if (state) return state;
    let { material } = side, u = this.unit;
    // 斜めの絵の角度での、標準の変形と補正(傾き・呼吸なし)
    let still: Parameters = { ...toParameters(null), yaw: material.yaw / DEGREE / this.yawMax };
    let view: PuppetView = { zoom: 0, time: 0, delta: 0 };
    let project = (x: number, y: number): [number, number] => { let out = [0, 0]; this.warp(x, y, layer.role, still, view, out, layer); return [out[0], out[1]]; };
    this.keyforms?.pose(material.yaw, 0);

    let from: Contour = null;
    if (layer.role === 'face' || layer.role === 'neck') {
      if (!side.edges) side.edges = this.contourOf(side.image, material);
      let edges = this.outline(this.layers.indexOf(layer));
      from = edges && makeContour(edges.left.map((x, row) => project(x, layer.y + row)), edges.right.map((x, row) => project(x, layer.y + row)));
    }
    let base = (x: number, y: number): [number, number] => {
      let [px, py] = project(x, y);
      return [px + contourShift(from, side.edges, px, py), py];
    };
    // 対応点は、キーフォームと同じ補間で面に広げる
    let match: Keyforms = null;
    if (material.match?.length) {
      let offsets: { [id: string]: [number, number] } = {};
      let points = material.match.map((pair, index) => {
        let [x, y] = base(pair.from[0], pair.from[1]);
        offsets[index] = [pair.to[0] - x, pair.to[1] - y];
        return { id: String(index), target: 'match', at: pair.from };
      });
      match = new Keyforms({ format: 'p2d-keyforms', version: 1, canvas: [1, 1], points: points, forms: [{ yaw: 1, pitch: 0, offsets: offsets }] }, 1, this.face.half, null);
      match.pose(1, 0);
    }
    let goal = (x: number, y: number) => { let out = base(x, y); match?.add('match', x, y, 1, out); return out; };

    // 斜めの絵の縁まで届く広さを探す
    let pad = 4 * u;
    for (; pad < 80 * u; pad += 4 * u) {
      let left = layer.x - pad, right = layer.x + layer.w + pad, top = layer.y - pad, bottom = layer.y + layer.h + pad, covered = true;
      for (let t = 0; t <= 1; t += 0.125) {
        let x = left + (right - left) * t, y = top + (bottom - top) * t;
        covered = covered && goal(left, y)[0] < material.x && material.x + material.w < goal(right, y)[0]
          && goal(x, top)[1] < material.y && material.y + material.h < goal(x, bottom)[1];
      }
      if (covered) break;
    }
    let w = layer.w + pad * 2, h = layer.h + pad * 2, cell = 9 * u;
    let mesh = new Mesh(layer.x - pad, layer.y - pad, w, h, Math.min(48, Math.max(8, Math.round(w / cell))), Math.min(48, Math.max(8, Math.round(h / cell))));
    let count = mesh.base.length;
    state = { mesh: mesh, shift: new Float32Array(count), front: new Float32Array(count), side: new Float32Array(count) };
    for (let i = 0; i < count; i += 2) {
      let x = mesh.base[i], y = mesh.base[i + 1], [px, py] = project(x, y), [gx, gy] = goal(x, y);
      state.shift[i] = gx - px;
      state.shift[i + 1] = gy - py;
      state.front[i] = (x - layer.x) / layer.w;
      state.front[i + 1] = (y - layer.y) / layer.h;
      state.side[i] = (gx - material.x) / material.w;
      state.side[i + 1] = (gy - material.y) / material.h;
    }
    this.refreshKeyforms();
    side.states.set(keys, state);
    return state;
  }

  private contourOf(image: ImageBitmap, box: Box): Contour {
    let { left, right } = edgesOf(image, box);
    return makeContour(left.map((x, row) => [x, box.y + row]), right.map((x, row) => [x, box.y + row]));
  }

  // ---- 動き ----

  // パーツの役割ごとの変形
  private warpFor(layer: PuppetLayer, m: Parameters, view: PuppetView): Warp {
    let role = layer.role, u = this.unit;
    let eye = this.eyes[layer.side];
    let open = layer.side === 'R' ? m.openR : m.openL;
    let local: Warp = null; // 顔の向きを掛ける前の、パーツだけの動き

    let narrow = layer.side === 'R' ? m.narrowR : m.narrowL;
    let arc = layer.side === 'R' ? m.arcR : m.arcL;
    if (role === 'lashUpper' && eye) {
      // 下まぶたの曲線まで下りながら、少し細くなる。にっこりでは真ん中を持ち上げて三日月にする
      local = (x, y, out) => {
        let top = at(eye.top, x);
        let t = Math.min(1, Math.max(0, (x - eye.left) / Math.max(1, eye.right - eye.left)));
        let crescent = arc * Math.sin(t * Math.PI) * (at(eye.closed, x) - top) * 0.55 * (1 - open);
        out[0] = x;
        out[1] = top + (at(eye.closed, x) - top) * (1 - open) - crescent + (y - top) * (1 - (1 - open) * 0.3);
      };
    } else if (role === 'crease' && eye) {
      local = (x, y, out) => { out[0] = x; out[1] = y + (at(eye.closed, x) - at(eye.top, x)) * (1 - open) * 0.25; };
    } else if (role === 'lashLower' && eye) {
      // 細め・頬の持ち上がりで下まぶたを上げる
      let raise = (1 - open) * 3 * u + Math.max(0, narrow) * 5 * u + m.cheek * 2 * u;
      local = (x, y, out) => { out[0] = x; out[1] = y - raise; };
    } else if (role === 'brow') {
      let lift = -m.browUp * 6 * u + (1 - Math.min(m.openL, m.openR)) * 2 * u;
      // 内側(顔の中心に近い側)ほど大きく動かして角度を付ける
      let innerAtRight = layer.x + layer.w / 2 < this.face.x;
      local = (x, y, out) => {
        let t = Math.min(1, Math.max(0, (x - layer.x) / Math.max(1, layer.w)));
        let inner = innerAtRight ? t : 1 - t;
        out[0] = x;
        out[1] = y + lift + m.browAngle * (inner * inner - 0.3) * 9 * u;
      };
    } else if ((role === 'lipLower' || role === 'lipUpper') && this.mouth && !this.flatMouth) {
      // 口角を上げ下げする。端ほど大きく、真ん中は動かさない
      let mouth = this.mouth;
      local = (x, y, out) => {
        let t = (x - mouth.left) / Math.max(1, mouth.width) * 2 - 1;
        out[0] = x;
        out[1] = y - m.corner * t * t * 8 * u + (m.peak * ridge(t) * 5 + m.wave * waveOf(t) * 14 - sideMove(t, m.side)) * u + (role === 'lipLower' ? this.drop(x, m) : 0);
      };
    } else if (role === 'blush') {
      local = (x, y, out) => { out[0] = x; out[1] = y - m.cheek * 3 * u; };
    } else if (role === 'face' && this.mouth) {
      // 口を開くと、顎が少し下がる
      let from = at(this.mouth.upper, this.face.x), length = Math.max(1, this.jaw - from);
      local = (x, y, out) => { out[0] = x; out[1] = y + smooth((y - from) / length) * m.jaw * 6 * u; };
      if (this.mouthNow) {
        // 口が縦に伸びると、口の横から下の頬が、わずかに内へ寄る。顎の先と、口より上は動かさない
        let half = this.face.half, sink = local;
        local = (x, y, out) => {
          let t = Math.min(1, Math.max(0, (y - from + 12 * u) / (length + 12 * u))), side = (x - this.face.x) / half;
          sink(x, y, out);
          out[0] = x - Math.sin(t * Math.PI) * side * Math.min(1, Math.abs(side) * 1.5) * m.jaw * 1.6 * u;
        };
      }
    }
    return (x, y, out) => {
      if (local) {
        local(x, y, out);
        x = out[0];
        y = out[1];
      }
      this.warp(x, y, role, m, view, out, layer);
    };
  }

  // 呼吸・髪の揺れ・顔の向き・首の傾き。体の呼吸(E9)は、その上に重ねる
  private warp(x: number, y: number, role: PuppetRole, m: Parameters, view: PuppetView, out: number[], layer: PuppetLayer = null, side: string = layer?.side) {
    this.warpPart(x, y, role, m, view, out, layer, side);
    if (this.shaping && (this.study.hairFeature || this.study.earNear) && (role === 'ear' || HAIR.has(role) && role !== 'hairBack')) this.followFeatures(x, y, role, side, m, view, layer, out);
    // 回した絵・補完は、正面の絵(追従先)と同じ腕の動きにする
    let ref = layer && (this.turnLayers.get(layer)?.base || this.coverLayers.get(layer)) || layer;
    let joint = this.armNow && ref && this.joints.get(ref), hand = this.handNow && ref && this.hands.get(ref);
    if (joint) bendArm(joint, this.armNow[joint.side], x, y, out);
    else if (hand?.piece?.drawn !== undefined) bendArm(hand, { upper: 0, lower: 0, raise: this.handNow.raise, fold: this.handNow.fold, swing: this.handNow.swing, sway: this.handSway, wrist: this.handNow.raisedWrist ?? (this.handNow.wrist || 0) }, x, y, out); // 上げた上腕の絵(E18)
    else if (hand) bendArm(hand, { upper: this.armNow[hand.side].upper, lower: (hand.side === 'L' ? -1 : 1) * this.handNow.turn, wrist: (hand.side === 'L' ? -1 : 1) * (this.handNow.wrist || 0) }, x, y, out); // 上げた腕では、外へ倒す向きが逆になる
    if (this.breathing) this.carry(x, y, (layer?.group ?? defaultGroup(role)) === 'body', out);
    if (view.time && this.bounce.moving) this.lift(x, y, role, layer, out);
    if ((view.time || this.heldBody) && this.body.moving) {
      let front = this.depthFront(ref || layer, role);
      // 回した絵がある所は、対応点で動かす(絵の角度から、次の角度の形へ。補完は、追従先と同じ)
      let move = layer && (this.turnNow.moves.get(layer) || (this.coverLayers.has(layer) ? this.turnNow.moves.get(ref) : undefined));
      let turned = !!move || !!layer && this.turnNow.draws.has(layer); // 回した絵は、最後の段階を越えた分のひねりだけ、いままでの変形で動かす
      if (move) this.bodyTurn.add(this.turnNow.direction, move.from, move.to, x, y, move.fraction, out);
      if (role === 'neck' && this.turnNow.neck) out[0] += this.turnNow.neck * smooth((y - this.neck.y) / Math.max(1, this.neck.h)); // 首の下ほど、胸についていく(E45)
      bendBody(this.bodyFrame, turned ? this.turnNow.pose : this.body.now, ref && (this.joints.has(ref) || this.hands.has(ref)) ? 0 : this.body.hem, x, y, front, out, this.study.spineFlow); // 腕は、裾の代わりに肩から揺れる
    }
  }

  // ---- 目に合わせる(E9。研究用) ----

  // 形状キーでは、目が顔の面(輪郭の場)より大きく動く。その差を、顔の上の髪と手前の耳にも足す
  private followFeatures(x: number, y: number, role: PuppetRole, side: string, m: Parameters, view: PuppetView, layer: PuppetLayer, out: number[]) {
    let f = this.featureMotion(m, view);
    if (!f) return;
    if (role === 'ear') {
      let ear = f.ears[side];
      if (ear) { out[0] += ear[0]; out[1] += ear[1]; }
      return;
    }
    let shift = [0, 0], amount = this.study.hairFeature;
    let [left, right] = f.eyes, [x0, x1] = f.face;
    if (amount && left && right && x0 < x && x < x1) {
      let a: number[], t: number;
      if (x <= left.x) { a = left.excess; t = smooth((x - x0) / Math.max(1, left.x - x0)); }
      else if (right.x <= x) { a = right.excess; t = smooth((x1 - x) / Math.max(1, x1 - right.x)); }
      else { let k = (x - left.x) / Math.max(1, right.x - left.x); a = [left.excess[0] + (right.excess[0] - left.excess[0]) * k, left.excess[1] + (right.excess[1] - left.excess[1]) * k]; t = 1; }
      shift = [a[0] * t * amount, a[1] * t * amount];
    }
    // 耳に重なる髪は耳と同じだけ
    let onEar = this.study.hairEar ? this.earWeight(x, y) : null;
    if (onEar) {
      let ear = f.ears[onEar.side] ?? [0, 0]; // 奥の耳は足さない(0)。どちらでも耳に寄せるので、向きが変わる所でつながる
      shift[0] += (ear[0] - shift[0]) * onEar.w;
      shift[1] += (ear[1] - shift[1]) * onEar.w;
    }
    let follow = layer?.follow ?? 1;
    out[0] += shift[0] * follow;
    out[1] += shift[1] * follow;
  }

  // いまの角度で、左右の目が顔の面より余分に動く量(excess)と、手前の耳に足す量。角度ごとに一度だけ求める
  private featureMotion(m: Parameters, view: PuppetView): { eyes: { x: number, excess: number[] }[], face: number[], ears: { [side: string]: number[] } } {
    let key = m.yaw + ',' + m.pitch + ',' + m.roll + ',' + this.study.earNear + ',' + this.study.earMode + ',' + this.shaping + this.hybrid;
    if (this.featureCache?.key === key) return this.featureCache.value;
    let face = this.layers.find(layer => !layer.hidden && layer.role === 'face');
    let value: { eyes: { x: number, excess: number[] }[], face: number[], ears: { [side: string]: number[] } } = null;
    if (face) {
      let eyes = ['L', 'R'].map(side => {
        let eye = this.layers.find(layer => !layer.hidden && layer.role === 'eyeWhite' && layer.side === side);
        if (!eye) return null;
        let cx = eye.x + eye.w / 2, cy = eye.y + eye.h / 2, at = [0, 0], plain = [0, 0];
        this.warpPart(cx, cy, eye.role, m, view, at, eye);
        this.warpPart(cx, cy, 'face', m, view, plain, face);
        return { x: cx, y: cy, excess: [at[0] - plain[0], at[1] - plain[1]] };
      }).sort((a, b) => (a?.x ?? 0) - (b?.x ?? 0));
      let ears: { [side: string]: number[] } = {};
      for (let side of ['L', 'R']) {
        let ear = this.layers.find(layer => !layer.hidden && layer.role === 'ear' && layer.side === side);
        let eye = this.layers.find(layer => !layer.hidden && layer.role === 'eyeWhite' && layer.side === side);
        if (!ear || !eye || !this.study.earNear) continue;
        let ex = eye.x + eye.w / 2, ey = eye.y + eye.h / 2, rx = ear.x + ear.w / 2, ry = ear.y + ear.h / 2;
        let eyeAt = [0, 0], earAt = [0, 0];
        this.warpPart(ex, ey, eye.role, m, view, eyeAt, eye);
        this.warpPart(rx, ry, 'ear', m, view, earAt, ear);
        // 横だけ。目が耳から離れていく側(手前の耳)だけ(向きが変わる所で 0 を通るので、つながる)
        let dx = (eyeAt[0] - ex) - (earAt[0] - rx);
        if ((rx < ex) === (0 < dx)) ears[side] = [dx * this.study.earNear, 0];
      }
      value = { eyes: eyes[0] && eyes[1] ? eyes : [null, null], face: [face.x, face.x + face.w], ears: ears };
    }
    this.featureCache = { key: key, value: value };
    return value;
  }

  // ---- 体の呼吸(E9) ----

  // 頭だけの呼吸の上下。体の呼吸で肩が上下するときは、頭は肩に乗って一緒に動くので、頭だけでは動かさない(首の長さを変えない)
  private get headBob(): number {
    return this.study.breathDepth ? 0 : this.study.headBreath;
  }

  private get breathing(): boolean {
    let s = this.study;
    return !!(s.breathDepth || s.breathSwell || s.chestSway || s.shoulderFollow);
  }

  // 胸と腰の位置(顔の幅から決める)。胸は左右の中心と半径、腰から下は動かさない。
  // shoulder は首の下端。そこから顔の幅の 1/4 下(タートルネックの襟や鎖骨のあたり)までは、首と一緒に伸び縮みさせずに動かす
  get chestGuide(): { centers: number[][], r: number, shoulder: number, waist: number } {
    let w = this.headBounds.w, cx = this.neck.x + this.neck.w / 2, shoulder = this.neck.y + this.neck.h, s = this.study;
    let cy = shoulder + s.chestY * w;
    return { centers: [[cx - s.chestX * w, cy], [cx + s.chestX * w, cy]], r: s.chestSize * w, shoulder: shoulder + 0.25 * w, waist: shoulder + 2 * w };
  }

  // 肩から上は 1、腰で 0
  private lifted(y: number, guide = this.chestGuide): number {
    return y <= guide.shoulder ? 1 : 1 - smooth((y - guide.shoulder) / Math.max(1, guide.waist - guide.shoulder));
  }

  // 1コマごとに、呼吸の位置と、胸のばねを進める
  private breathe(m: Parameters, view: PuppetView) {
    if (!this.breathing) { this.chest.ready = false; return; }
    let s = this.study, c = this.chest, u = this.unit, guide = this.chestGuide;
    let inhale = -Math.sin(view.time * 1.6); // 頭の呼吸(headBreath)と同じ周期・向き。正で吸う(上がる)
    let yaw = m.yaw * this.yawMax * DEGREE, pitch = m.pitch * this.pitchMax * DEGREE;
    c.carryX = s.shoulderFollow * yaw * 0.2 * u; // 首を振るときの肩の横の移動は小さく(輪郭ごと動くと、ひねりでなく横揺れに見える。E25)
    c.carryY = -s.breathDepth * u * inhale + s.shoulderFollow * Math.max(0, pitch) * 0.15 * u;
    c.tilt = s.shoulderFollow * 0.2 * (m.roll || 0);
    let dt = Number.isFinite(view.delta) ? Math.min(0.1, Math.max(0, view.delta)) : 0.033;
    // 胸の膨らみは、肩より少し遅れる
    c.full = c.ready ? c.full + (inhale - c.full) * (1 - Math.exp(-dt / 0.35)) : inhale;
    // 胸の中心が動く先。ばねで追わせ、遅れと行き過ぎの分を揺れにする
    let weight = this.lifted(guide.centers[0][1], guide), ax = c.carryX * weight, ay = c.carryY * weight;
    if (!c.ready) { c.x = c.lagX = ax; c.y = c.lagY = ay; c.vx = c.vy = 0; c.ready = true; }
    // 呼吸はゆっくりなので、ばねだけでは遅れが見えない。柔らかさに合わせた遅れでも追わせる
    let follow = 1 - Math.exp(-dt * Math.max(0.3, s.chestSoft) / 0.6);
    c.lagX += (ax - c.lagX) * follow;
    c.lagY += (ay - c.lagY) * follow;
    let omega = 2 * Math.PI * Math.max(0.3, s.chestSoft), damping = 0.3;
    for (let left = dt; 0 < left; left -= 1 / 120) {
      let h = Math.min(left, 1 / 120);
      c.vx += (omega * omega * (ax - c.x) - 2 * damping * omega * c.vx) * h;
      c.vy += (omega * omega * (ay - c.y) - 2 * damping * omega * c.vy) * h;
      c.x += c.vx * h;
      c.y += c.vy * h;
    }
    let limit = 12 * u; // ばねが暴れても、胸の大きさを超えて動かさない
    c.swayX = Math.max(-limit, Math.min(limit, (c.x - ax + c.lagX - ax) * s.chestSway));
    c.swayY = Math.max(-limit, Math.min(limit, (c.y - ay + c.lagY - ay) * s.chestSway));
  }

  // 肩と一緒に動く分を足す。体のレイヤーには、胸の膨らみと揺れも足す
  private carry(x: number, y: number, body: boolean, out: number[]) {
    let c = this.chest, guide = this.chestGuide, w = this.lifted(y, guide);
    if (c.tilt) {
      // 首の傾きに合わせて、肩を腰の中心のまわりにわずかに傾ける
      let px = this.neck.x + this.neck.w / 2, py = guide.waist, a = c.tilt * w, cos = Math.cos(a), sin = Math.sin(a);
      let dx = out[0] - px, dy = out[1] - py;
      out[0] = px + dx * cos - dy * sin;
      out[1] = py + dx * sin + dy * cos;
    }
    out[0] += c.carryX * w;
    out[1] += c.carryY * w;
    if (!body) return;
    let calm = this.calmBreath, swell = this.study.breathSwell * c.full * calm, near = 0;
    for (let [cx, cy] of guide.centers) {
      let d = Math.hypot(x - cx, y - cy), g = 1 - smooth(d / Math.max(1, guide.r));
      out[0] += (x - cx) * swell * g;
      out[1] += (y - cy) * swell * g;
      near = Math.max(near, 1 - smooth(d / Math.max(1, guide.r * 1.25)));
    }
    out[0] += c.swayX * near * calm;
    out[1] += c.swayY * near * calm;
  }

  // 体を大きく回しているときは、胸の膨らみと揺れを弱める。胸の中心は正面の位置で決めているので、回した絵では、ずれた所が膨らんで見える(E34)
  private get calmBreath(): number {
    let k = this.study.turnBreath;
    if (!k || !this.bodyTurn || !this.study.bodyArt) return 1;
    return 1 - k * smooth(Math.abs(this.body.now.twist) / 36);
  }

  // ---- 全身の弾む動き(E11。動きそのものは puppet-bounce.ts) ----

  // 一度はねる(試験ページの「はねる」ボタン用)
  hop() { if (this.study.hopReact) this.bounce.hop(); }

  // 1コマごとに進める。頭の遅れは、うなずきと、傾きの打ち消しにする。時刻 0(点の編集・計測)と原画の表示では、弾ませない
  // gesture: 体や手のしぐさの間は、拍の弾みを、いまの拍の切れ目で止める(肩や体が、しぐさと関係なく上下しないように。E25)
  private hopping(m: Parameters, view: PuppetView, manual: { [name: string]: number }, gesture = false) {
    let s = this.study, b = this.bounce;
    if (!s.hopBeat && !s.hopReact && !s.hopSway || !view.time || view.reference) { b.reset(); return; }
    let face = Object.keys(manual || {}).filter(name => 0.3 < manual[name]).sort().join();
    b.step(view.delta, s, m.mouth, face, 1 + Math.min(0, m.corner) * 0.8, gesture); // 口角の下がった表情では控えめに。しぐさの間は、いまの拍を終えて止める
    // 体が沈むと顎が残って上がり、止まると前へうなずく(pitch は正が下)
    let full = this.pitchMax * DEGREE, reach = Math.min(full, s.limit ? s.pitchLimit : full, ...(this.hybrid ? this.hybridKeys.data.pitches.filter(Boolean).map(Math.abs) : []));
    let nod = Math.max(-3, Math.min(3, (b.chest - b.head) * 0.6));
    m.pitch = Math.max(Math.min(m.pitch, -reach / full), Math.min(Math.max(m.pitch, reach / full), m.pitch + nod / full));
    m.roll -= b.tilt * 0.7 / DEGREE; // 頭は、体の傾きに遅れて起き上がる
  }

  // 腰・胸・頭の動きを、元の位置の高さだけで決めて全レイヤーに掛ける(重なりに隙間ができない)。つなぎ目(お腹と首)だけが、わずかに伸び縮みする
  private lift(x: number, y: number, role: PuppetRole, layer: PuppetLayer, out: number[]) {
    let b = this.bounce, u = this.unit, top = this.neck.y + this.neck.h, bottom = this.whole.y + this.whole.h, long = Math.max(1, bottom - top);
    let cx = this.neck.x + this.neck.w / 2, up = b.hip + (b.chest - b.hip) * smooth((bottom - y) / long);
    // 首は短いので、高さの差は少しだけ受け持つ
    up += Math.max(-1.5, Math.min(1.5, (b.head - b.chest) * 0.15)) * smooth((top - y) / Math.max(1, top - this.jaw));
    if (0 < up) up *= smooth((bottom - y) / (0.7 * long)); // 元の位置より上がる分だけは、下端を残して伸びる
    // 足まで描いた絵は、足を動かさず、脚で沈む
    let legs = 4.5 * this.headBounds.w < long ? smooth((bottom - y) / (0.4 * long)) : 1;
    out[0] += (out[0] - cx) * Math.max(-0.04, Math.min(0.04, (b.hip - b.chest) * u / long * this.study.hopSquash)) * legs;
    // 傾きは、腰より下を中心に回す(体の形は変わらない)
    let a = b.lean / DEGREE * legs, py = bottom + (legs < 1 ? 0 : 0.4 * long), dx = out[0] - cx, dy = out[1] - py;
    out[0] = cx + dx * Math.cos(a) - dy * Math.sin(a);
    out[1] = py + dx * Math.sin(a) + dy * Math.cos(a) - up * u * legs;
    // 横髪・後ろ髪は、根元から毛先へ向けて遅れを足す
    let strand = (role === 'hairBack' || role === 'hairSide') && layer && layer.sway !== 'common' && layer.sway !== 'none' && this.strands.get(layer);
    if (!strand) return;
    let t = Math.min(1, Math.max(0, ((x - strand.x) * strand.dx + (y - strand.y) * strand.dy) / strand.length)), limit = strand.length * 0.08;
    let late = Math.max(-limit, Math.min(limit, b.lag * u * Math.min(2, Math.max(0, layer.swing ?? 1)))) * t * t;
    if (late < 0) late *= smooth((bottom - y) / (0.2 * long)); // 下へ遅れる毛先が、絵の下端からはみ出さないように
    out[1] -= late;
  }

  // ---- 動きの測定(E25。試験ページの「動きの測定」) ----

  // 動きの状態(弾み・体・腕・呼吸のばね)を、止まった状態へ戻す。測定を、毎回同じ状態から始めるため
  resetMotion() {
    this.bounce.reset(); this.body.reset(); this.arms.reset(); this.handPhysics.reset(); this.gaze.reset();
    this.chest.ready = false;
    this.handNow = null; this.armNow = null; this.handSway = 0; this.handKick = 0;
  }

  // 最後に描いた姿勢での、体の目印の点の位置(元絵の座標)と、顔の幅(測る単位)。描いていなければ null
  probe(): { unit: number, points: { [name: string]: number[] } } | null {
    if (!this.now || !this.lastView || !this.headBounds || !this.neck) return null;
    let top = this.neck.y + this.neck.h, bottom = this.whole.y + this.whole.h, wide = this.headBounds.w, cx = this.neck.x + this.neck.w / 2;
    let pelvis = Math.max(top + 0.5 * wide, Math.min(bottom, top + 1.9 * wide)), long = pelvis - top;
    let body = this.layers.find(layer => layer.role === 'body') || null, head = this.headBounds;
    let at = (x: number, y: number, role: PuppetRole, layer: PuppetLayer) => { let out = [x, y]; this.warp(x, y, role, this.now, this.lastView, out, layer); return out; };
    let spots: [string, number, number][] = [
      ['neck', 0, 0], ['chestU', 0, 0.12], ['chestC', 0, 0.3], ['chestM', 0, 0.55], ['chestL', -1.4 * wide, 0.3], ['chestR', 1.4 * wide, 0.3], // 胸の左右は、体の輪郭のあたり(肩幅。顔の幅の 1.4 倍)
      ['shoulderL', -0.5 * wide, 0.04], ['shoulderR', 0.5 * wide, 0.04], ['waist', 0, 0.8], ['hemL', -0.5 * wide, 1], ['hemR', 0.5 * wide, 1],
    ];
    let points: { [name: string]: number[] } = {};
    for (let [name, dx, k] of spots) points[name] = at(cx + dx, top + k * long, 'body', body);
    points.head = at(head.x + head.w / 2, head.y + head.h / 2, 'face', this.layers.find(layer => layer.role === 'face') || null);
    // 揺れもの(髪の毛先・耳の先)の目印(E38)。同じ役割・同じ側の絵をまとめた箱の、下(耳は上)の中央。いちばん大きい絵の揺れ方で動かす
    let tips: [string, PuppetRole[], string | null, boolean][] = [
      ['hairFrontTip', ['hairFront'], null, false], ['hairSideTipL', ['hairSide'], 'L', false], ['hairSideTipR', ['hairSide'], 'R', false],
      ['hairBackTip', ['hairBack'], null, false], ['earTipL', ['ear'], 'L', true], ['earTipR', ['ear'], 'R', true],
    ];
    for (let [name, roles, side, upper] of tips) {
      let list = this.layers.filter(layer => roles.includes(layer.role) && !layer.hidden && !layer.turn && layer.w && layer.h && (side === null || layer.side === side));
      if (!list.length) continue;
      let x0 = Math.min(...list.map(layer => layer.x)), x1 = Math.max(...list.map(layer => layer.x + layer.w)), y0 = Math.min(...list.map(layer => layer.y)), y1 = Math.max(...list.map(layer => layer.y + layer.h));
      let main = list.reduce((a, b) => a.w * a.h < b.w * b.h ? b : a);
      points[name] = at((x0 + x1) / 2, upper ? y0 + 0.05 * (y1 - y0) : y1 - 0.03 * (y1 - y0), main.role, main);
    }
    return { unit: wide, points: points };
  }

  // ---- 体の芯の動き(E13。動きと曲げ方は puppet-body.ts) ----

  // 1コマごとに進める。頭は、体の傾きを少し打ち消して起こす
  private posing(m: Parameters, motion: FaceMotion, view: PuppetView, manual: { [name: string]: number }) {
    let s = this.study, b = this.body;
    if (!this.heldBody && (!view.time || view.reference || !s.bodyTurn && !s.bodyMood && !s.gazeTurn && !motion?.body && !b.moving)) { b.reset(); return; }
    let top = this.neck.y + this.neck.h, bottom = this.whole.y + this.whole.h, wide = this.headBounds.w;
    this.bodyFrame = { cx: this.neck.x + this.neck.w / 2, jaw: this.jaw, top: top, pelvis: Math.max(top + 0.5 * wide, Math.min(bottom, top + 1.9 * wide)), bottom: bottom, wide: wide, unit: this.unit };
    if (this.heldBody) { b.reset(); Object.assign(b.now, emptyBody(), this.heldBody); this.headFollows(m, s); return; }
    let head = { yaw: m.yaw * this.yawMax * DEGREE, pitch: m.pitch * this.pitchMax * DEGREE, roll: m.roll * DEGREE };
    b.step(view.delta, s, head, moodPose(manual, view.time), motion?.body, { yaw: this.gaze.bodyYaw, pitch: this.gaze.bodyPitch });
    m.roll -= b.now.lean * 0.45 / DEGREE;
    this.headFollows(m, s);
  }

  // 体が回ると、顔も同じ向きへ少しついていく(E32)。顔の向きの上限(yawLimit、素材の範囲)の中で止め、ついていった分だけ目をカメラ側へ戻す
  private headFollows(m: Parameters, s: PuppetTuning & { limit: boolean }) {
    let twist = this.body.now.twist;
    if (!s.bodyHead || !twist) return;
    let max = this.yawMax * DEGREE, cap = (s.limit ? Math.min(s.yawLimit, max) : max) / max;
    if (this.hybrid) { let yaws = this.hybridKeys.data.yaws; cap = Math.min(cap, Math.min(-yaws[0], yaws[yaws.length - 1]) / max); }
    let before = m.yaw;
    m.yaw = Math.min(cap, Math.max(-cap, m.yaw + s.bodyHead * twist / max));
    if (s.bodyEyes) m.gazeX = Math.min(1, Math.max(-1, m.gazeX - s.bodyEyes * (m.yaw - before) * max / 25));
  }

  // 腕(puppet-arm.ts)。体の姿勢に、体と弾みからの遅れを足す。体も弾みも止まっていれば、元の絵のまま
  private swingArms(view: PuppetView) {
    this.armNow = null;
    if (!this.joints.size) return;
    let { now, hem } = this.body;
    if (this.heldBody || !view.time || view.reference) this.arms.reset();
    else this.arms.step(view.delta, this.study.armSwing, hem, now.lean, this.bounce.moving ? this.bounce.lag : 0);
    if (!this.arms.moving && !now.armOut && !now.elbowIn && !this.handNow) return;
    this.armNow = {};
    for (let side of ['L', 'R'] as PuppetSide[]) {
      let hand = this.handOn(side) && !this.handRaised(side) ? this.handNow : null; // 上げた上腕の絵がある手のポーズでは、普通の腕は動かさない
      this.armNow[side] = armAngles(side, now.armOut + (hand?.upper || 0), now.elbowIn - 14 * (hand?.lift || 0), this.arms);
    }
  }

  // 呼吸・髪の揺れ・顔の向き・首の傾き
  // layer があれば、そのレイヤーの可動グループ・奥行き・追随率を使う
  // 試験ページの塗りの表示用: この点が頭と一緒に動く量(塗りの前の自動の量と、いまの量。レイヤーの追従率は掛けない)
  followOf(layer: PuppetLayer, x: number, y: number): [number, number] {
    let role = layer.role, group = layer.group ?? defaultGroup(role);
    if (group === 'body') return [0, 0];
    if (group === 'neck') role = 'neck';
    else if (role === 'body' || role === 'neck') role = 'hat';
    let bottomOfNeck = this.neck.y + this.neck.h;
    let auto = this.shaping && this.study.hairFollow && HAIR.has(role) ? this.hairWeight(layer, role, x, y) : headFollow(role, y, this.jaw, bottomOfNeck);
    return [auto, paintedFollow(layer, x, y, auto)];
  }

  private warpPart(x: number, y: number, role: PuppetRole, m: Parameters, view: PuppetView, out: number[], layer: PuppetLayer = null, side: string = layer?.side) {
    let u = this.unit;
    // 可動グループ: BODY は頭を動かしても動かさず、NECK は上端だけ追い、HEAD は頭と一体。役割とは別に上書きできる
    let group = layer?.group ?? defaultGroup(role);
    if (group === 'body') role = 'body';
    else if (group === 'neck') role = 'neck';
    else if (role === 'body' || role === 'neck') role = 'hat'; // 頭につくもの(役割が体・首でも、グループが頭なら)
    let breath = Math.sin(view.time * 1.6);
    if (role === 'body') {
      let bottom = this.whole.y + this.whole.h;
      out[0] = x;
      out[1] = bottom + (y - bottom) * (1 + breath * 0.004 * this.study.bodyBreath);
      return;
    }
    let bottomOfNeck = this.neck.y + this.neck.h;
    let depth = layer?.depth || this.depthTable[role] || this.depthTable.body;
    if (role === 'neck' && this.shaping && this.shapeKeyset.has('neck')) {
      this.shapeNeck(x, y, m, out, layer);
      out[1] += breath * this.headBob * 1.2 * u * smooth((bottomOfNeck - y) / Math.max(1, bottomOfNeck - this.jaw));
      return;
    }
    if (role === 'neck') {
      // 首の上端は頭の付け根なので、顎ほど横へずれない。頭と一緒に動いた位置と、体に残った位置を、高さで混ぜて曲げる
      let blend = paintedFollow(layer, x, y, headFollow('neck', y, this.jaw, bottomOfNeck)) * (layer?.follow ?? 1);
      this.moveHead(x, y, depth.z * this.relief, 1, m, out);
      let dx = out[0] - x;
      // 上下は顎と同じだけ動かす(付け根のままだと、上を向いたときに顎と首の間が空く)
      this.moveHead(x, y, faceDepth(this.face, this.face.x, this.jaw), 1, m, out, this.face.x, this.jaw, FACE_KEYS);
      out[0] = x + dx * blend;
      out[1] = y + (out[1] - y - Math.abs(m.yaw) * 8 * u) * blend // 横向きでは少し持ち上げ、顎の付け根の隙間を塞ぐ
        + breath * this.headBob * 1.2 * u * smooth((bottomOfNeck - y) / Math.max(1, bottomOfNeck - this.jaw));
      return;
    }
    // 顎より下は、頭の動きへの追随を弱める。肩にかかる後ろ髪・横髪や耳・顎まわりを下ほど控えめにして、首周りが一緒に動く感じを減らす
    let hairing = this.shaping && this.study.hairFollow && HAIR.has(role);
    let follow = paintedFollow(layer, x, y, hairing ? this.hairWeight(layer, role, x, y) : headFollow(role, y, this.jaw, bottomOfNeck)) * (layer?.follow ?? 1);
    let onEar = this.shaping && this.study.hairEar && (hairing || this.study.shapeHair) && HAIR.has(role) && role !== 'hairBack' ? this.earWeight(x, y) : null;
    if (onEar) follow += (1 - follow) * onEar.w;
    let surface = this.depthAt(x, y, role, side); // 奥行きは、揺れる前の位置で決める
    let parallax = this.shaping && role === 'hairBack' ? this.study.backDepth : 1;
    let strand = SWAY[role] && layer?.sway !== 'common' && layer?.sway !== 'none' && this.strands.get(layer);
    let restX = x, restY = y;
    if (strand?.chain) {
      this.chainAt(strand.chain, x, y, this.chainOut);
      x = this.chainOut[0]; y = this.chainOut[1];
    } else if (strand) {
      // 根元から毛先への向きに沿った割合 t。曲がる向きは、毛束に直角
      let t = Math.min(1.2, Math.max(0, ((x - strand.x) * strand.dx + (y - strand.y) * strand.dy) / strand.length));
      let wind = Math.sin(view.time * 1.3 + strand.phase) * 0.012;
      // 毛束ごとの動き。根元側(hairRoot まで)は動かさず、隣の毛束から離れないようにする
      let from = this.study.hairRoot, free = from ? smooth((t - from) / Math.max(0.1, 1 - from)) : 1;
      let bend = SWAY[role] * (strand.root.angle * t * t + (strand.tip.angle + wind) * t * t * t) * strand.length * free * this.study.hairLocal * this.study.hairSway * Math.min(2, Math.max(0, layer?.swing ?? 1));
      x += bend * strand.dy;
      y -= bend * strand.dx;
    }
    if (this.bangs && this.study.hairCommon && layer?.sway !== 'none' && COMMON.has(role)) {
      // 前髪全体に共通の動き。位置だけで決まるので、重なった毛束と下地は同じだけ動き、隙間ができない。横髪は、付け根が動いた分だけ付いていく
      let height = role === 'hairSide' && strand ? Math.min(restY, strand.y) : restY;
      let t = Math.min(1, Math.max(0, (height - this.bangs.top) / this.bangs.length));
      x += SWAY.hairFront * (this.bangs.root.angle * t * t + this.bangs.tip.angle * t * t * t) * this.bangs.length * this.study.hairCommon * this.study.hairSway;
    }
    let kind = this.shaping ? this.shapeKind(role, side) : null;
    if (kind) this.shapeMove(kind, x, y, follow, m, out);
    else {
      let z = (depth.z * this.relief + depth.bulge * surface) * parallax;
      if (this.study.lowerDepth !== 1 && (PATCH[role] === 'nose' || PATCH[role] === 'mouth')) z *= this.study.lowerDepth;
      this.moveHead(x, y, z, follow, m, out, restX, restY, this.keysFor(role, side, layer),
        hairing ? this.hairShift(restX, restY, follow, m, follow, onEar, z)
          : this.shaping && this.study.shapeHair && HAIR.has(role) ? this.hairShift(restX, restY, follow, m, this.study.shapeHair * follow, onEar, z) : null,
        !hairing && this.study.hairTilt && (role === 'hairBack' || role === 'hairSide') ? this.tiltFollow(restX, restY, role, follow) : follow);
    }
    if (this.shaping && this.study.seams && layer && !this.stitching && HAIR.has(role)) this.stitch(layer, restX, restY, m, view, out);
    this.headArc(m, follow * (ARC[role] ?? 0.35), out);
    // 耳は頭の横の面にあり、顔の前の面より奥にあるので、上を向くと下がり、下を向くと上がる(うなずきの下げ上げを、耳だけ打ち消す)
    if (role === 'ear' && this.study.earPitch) out[1] -= this.study.earPitch * m.pitch * follow * 8 * this.unit;
    out[1] += breath * this.headBob * 1.2 * u;
  }

  // 頭の弧(E41)。本物の頭は、首の軸(顔の後ろ・下)を中心に回るので、顔の表面にある目鼻は、軸から手前に離れた分だけ、大きく横へ動く。
  // 輪郭(顔の面・髪・耳)は、軸に近い分だけ、動きが小さい。首は動かさない(動かすと、首が伸びる)。weight は、頭への追随率に、役割ごとの割合(ARC)を掛けたもの
  private headArc(m: Parameters, weight: number, out: number[]) {
    let k = this.study.headSwing;
    if (!k || !weight) return;
    let angle = m.yaw * this.yawMax * DEGREE, wide = this.headBounds.w;
    out[0] += k * weight * 0.234 * wide * Math.sin(angle);
    out[1] -= k * weight * 0.12 * wide * (1 - Math.cos(angle));
  }

  // ---- 多視点の形状キー(研究用。仕組みは puppet-shape.ts) ----

  // 形状キーで動かす相手。顔の面は face の場、目・眉・口・鼻は局所の枠、耳は耳の場。それ以外(髪・帽子)は null(従来の変形)
  private shapeKind(role: PuppetRole, side: string): string {
    let kind = PATCH[role];
    if (kind === 'eye' || kind === 'brow') return side ? kind + side : 'face';
    if (kind) return kind;
    if (role === 'face' || role === 'blush' || role === 'hairShadow') return 'face';
    if (role === 'ear') return side && this.shapeKeyset.has(('ear_' + side) as ShapeGroup) ? 'ear_' + side : 'face';
    return null;
  }

  // 形状キーの変位(追随率を掛ける)の後に、首の傾きを掛ける
  private shapeMove(kind: string, x: number, y: number, follow: number, m: Parameters, out: number[]) {
    let move = [0, 0];
    let ear = this.earMaps.get(kind);
    if (ear) earMove(ear, x, y, move);
    else if (kind === 'face' || kind.startsWith('ear_')) this.shapeKeyset.move(kind as ShapeGroup, x, y, move);
    else this.shapeKeyset.moveFeature(kind, x, y, move);
    this.roll(x + move[0] * follow, y + move[1] * follow, m.roll * follow, out);
  }

  // 首: 首の場で動かし、固定の点より下は体へ戻す。傾きは高さで弱める
  private shapeNeck(x: number, y: number, m: Parameters, out: number[], layer: PuppetLayer) {
    let bottom = this.neck.y + this.neck.h, low = this.shapeKeyset.neckBase * this.shapeKeyset.scale, move = [0, 0];
    this.shapeKeyset.move('neck', x, y, move);
    let keep = y <= low ? 1 : 1 - smooth((y - low) / Math.max(1, bottom - low));
    let blend = paintedFollow(layer, x, y, headFollow('neck', y, this.jaw, bottom)) * (layer?.follow ?? 1);
    this.roll(x + move[0] * keep, y + move[1] * keep, m.roll * blend, out);
  }

  // 髪の根元を形状キーの顔に合わせる分: 正面の位置で、顔の面が形状キーで動く量と、汎用の立体で動く量の差(amount 倍)
  // ear があれば、耳に重なる分(ear.w)だけ、顔の場の代わりに耳の動きを使う
  // z は髪の奥行き。study.hairStick の分、髪が顔より手前にある視差も打ち消す
  private hairShift(x: number, y: number, follow: number, m: Parameters, amount: number, ear: { side: string, w: number } = null, z: number = null): number[] {
    let generic = [0, 0], move = [0, 0], surface = this.depthAt(x, y, 'face', '');
    if (z !== null && this.study.hairStick) surface += (z - surface) * this.study.hairStick;
    this.turnHead(x, y, surface, m.yaw * follow, m.pitch * follow, generic);
    this.shapeKeyset.move('face', x, y, move);
    if (ear && this.shapeKeyset.has(('ear_' + ear.side) as ShapeGroup)) {
      let along = [0, 0], map = this.earMaps.get('ear_' + ear.side);
      if (map) earMove(map, x, y, along);
      else this.shapeKeyset.move(('ear_' + ear.side) as ShapeGroup, x, y, along);
      move[0] += (along[0] - move[0]) * ear.w;
      move[1] += (along[1] - move[1]) * ear.w;
    }
    return [(x + move[0] * follow - generic[0]) * amount, (y + move[1] * follow - generic[1]) * amount];
  }

  // 耳の不透明な所は 1、外へ耳の大きさの 3 割で 0 になる重み(左右の耳のうち大きい方)。はじめに粗い格子で作っておく
  private earWeight(x: number, y: number): { side: string, w: number } {
    if (!this.earGrids) {
      this.earGrids = [];
      for (let side of ['L', 'R']) {
        let ears = this.layers.filter(layer => !layer.hidden && layer.role === 'ear' && layer.side === side);
        let box = union(ears);
        if (!box) continue;
        let step = Math.max(2, Math.round(this.unit * 2)), reach = Math.max(box.w, box.h) * 0.3;
        let pad = Math.ceil(reach / step), w = Math.ceil(box.w / step) + pad * 2, h = Math.ceil(box.h / step) + pad * 2;
        let x0 = box.x - pad * step, y0 = box.y - pad * step, solid = new Float32Array(w * h);
        for (let layer of ears) {
          let data = pixels(this.images[this.layers.indexOf(layer)]);
          for (let gy = 0; data && gy < h; gy++) for (let gx = 0; gx < w; gx++) {
            let px = Math.round(x0 + gx * step - layer.x), py = Math.round(y0 + gy * step - layer.y);
            if (0 <= px && 0 <= py && px < data.width && py < data.height && 128 <= data.data[(py * data.width + px) * 4 + 3]) solid[gy * w + gx] = 1;
          }
        }
        // 耳までの距離(格子の 8 方向の近似)から重みにする
        let far = new Float32Array(w * h).map((_, i) => solid[i] ? 0 : 1e9);
        for (let pass = 0; pass < 2; pass++) for (let k = 0; k < w * h; k++) {
          let i = pass ? w * h - 1 - k : k, gx = i % w, gy = (i - gx) / w, d = pass ? 1 : -1;
          for (let [dx, dy, c] of [[d, 0, 1], [0, d, 1], [d, d, 1.414], [-d, d, 1.414]]) {
            let nx = gx + dx, ny = gy + dy;
            if (0 <= nx && nx < w && 0 <= ny && ny < h) far[i] = Math.min(far[i], far[ny * w + nx] + c);
          }
        }
        let weight = far.map(d => 1 - smooth(d * step / reach));
        this.earGrids.push({ side: side, x0: x0, y0: y0, step: step, w: w, h: h, weight: weight });
      }
    }
    let best: { side: string, w: number } = null;
    for (let grid of this.earGrids) {
      let gx = Math.round((x - grid.x0) / grid.step), gy = Math.round((y - grid.y0) / grid.step);
      if (gx < 0 || gy < 0 || grid.w <= gx || grid.h <= gy) continue;
      let w = grid.weight[gy * grid.w + gx];
      if (0 < w && (!best || best.w < w)) best = { side: grid.side, w: w };
    }
    return best;
  }

  // ---- 髪の水平な境目(E8.2。研究用) ----

  // 境目の下の毛束は、境目の上で、上のレイヤーと同じ位置に来るようにずらす。境目から seamReach 離れると 0。横は、境目の端から seamReach / 2 で 0
  private stitch(layer: PuppetLayer, x: number, y: number, m: Parameters, view: PuppetView, out: number[]) {
    let seams = this.seams().get(layer);
    if (!seams) return;
    let reach = this.study.seamReach * this.size.w / 2048, own = [0, 0], upper = [0, 0];
    this.stitching = true;
    for (let seam of seams) {
      if (y < seam.y - 1 || seam.y + reach < y) continue;
      let side = x < seam.x0 ? seam.x0 - x : x > seam.x1 ? x - seam.x1 : 0;
      if (reach / 2 <= side) continue;
      let sx = Math.min(seam.x1, Math.max(seam.x0, x));
      this.warp(sx, seam.y, layer.role, m, view, own, layer);
      this.warp(sx, seam.y, seam.upper.role, m, view, upper, seam.upper);
      let w = (1 - smooth((y - seam.y) / reach)) * (1 - smooth(side / (reach / 2)));
      out[0] += (upper[0] - own[0]) * w;
      out[1] += (upper[1] - own[1]) * w;
    }
    this.stitching = false;
  }

  // 回した絵(〜__turn_R5 など)の色・明るさを、置き換わる元の絵に合わせる(E43)。
  // 不透明な画素の、明るさの平均と幅、色の偏りの平均を、元の絵にそろえる(割合 study.turnColor)。AI 画像生成で段階ごとに描いた絵の、色味のずれを消す
  private matchTurnColors() {
    let amount = this.turnLayers.size ? this.study.turnColor : 0;
    if (amount === this.turnColorDone) return;
    this.turnColorDone = amount;
    let stats = (data: ImageData) => {
      let d = data.data, n = 0, y = 0, yy = 0, r = 0, b = 0;
      for (let i = 0; i < d.length; i += 16) {
        if (d[i + 3] < 200) continue;
        let l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        n++; y += l; yy += l * l; r += d[i] - l; b += d[i + 2] - l;
      }
      if (n < 50) return null;
      let m = y / n;
      return { y: m, s: Math.sqrt(Math.max(1, yy / n - m * m)), r: r / n, b: b / n };
    };
    for (let [layer, info] of this.turnLayers) {
      let index = this.layers.indexOf(layer);
      if (!this.turnPlain.has(index)) this.turnPlain.set(index, this.plainImages ? this.plainImages[index] : this.images[index]);
      let plain = this.turnPlain.get(index), result: ImageBitmap = plain;
      let target = amount > 0 && pixels(this.plainImages ? this.plainImages[this.layers.indexOf(info.base)] : this.images[this.layers.indexOf(info.base)]);
      let source = target && pixels(plain);
      let to = source && stats(target), from = source && stats(source);
      if (to && from) {
        let scale = 1 + (Math.min(1.33, Math.max(0.75, to.s / from.s)) - 1) * amount;
        let d = source.data;
        for (let i = 0; i < d.length; i += 4) {
          if (!d[i + 3]) continue;
          let l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          let l2 = l + ((l - from.y) * scale + from.y - l) + (to.y - from.y) * amount;
          let dr = (d[i] - l) + (to.r - from.r) * amount, db = (d[i + 2] - l) + (to.b - from.b) * amount, dg = (d[i + 1] - l) - (0.299 * (to.r - from.r) + 0.114 * (to.b - from.b)) / 0.587 * amount;
          d[i] = Math.max(0, Math.min(255, l2 + dr));
          d[i + 1] = Math.max(0, Math.min(255, l2 + dg));
          d[i + 2] = Math.max(0, Math.min(255, l2 + db));
        }
        let canvas = document.createElement('canvas');
        canvas.width = source.width;
        canvas.height = source.height;
        canvas.getContext('2d').putImageData(source, 0, 0);
        result = canvas as unknown as ImageBitmap;
      }
      this.images[index] = result;
      if (this.plainImages) this.plainImages[index] = result;
    }
    this.release();
  }

  // 境目の下の毛束の絵を、境目の上へ SEAM_PAD px 延ばす(すぐ下の不透明な行の色で、不透明に)。
  // 上下のレイヤーの切り口がどちらも半透明だと、重ねても不透明にならず、境目に背景の色の線が出るため。study.seams を切ると元の絵に戻す
  private padSeams() {
    let want = this.shaping && this.study.seams;
    if (want === !!this.plainImages) return;
    if (!want) {
      this.images = this.plainImages;
      this.plainImages = null;
      this.release(); // 文脈に入れた絵を捨て、次で入れ直す
      return;
    }
    let seams = this.seams();
    this.plainImages = this.images;
    this.images = this.images.slice();
    for (let [layer, list] of seams) {
      let index = this.layers.indexOf(layer), image = this.plainImages[index];
      let canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      let context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      let data = context.getImageData(0, 0, canvas.width, canvas.height), d = data.data;
      for (let seam of list) for (let x = Math.round(seam.x0 - layer.x); x < Math.round(seam.x1 - layer.x); x++) {
        if (x < 0 || canvas.width <= x) continue;
        let y0 = Math.round(seam.y - layer.y), from = -1;
        for (let y = y0; y < Math.min(canvas.height, y0 + 6); y++) if (250 <= d[(y * canvas.width + x) * 4 + 3]) { from = y; break; }
        if (from < 0) continue;
        for (let y = Math.max(0, y0 - SEAM_PAD); y < from; y++) {
          let to = (y * canvas.width + x) * 4, at = (from * canvas.width + x) * 4;
          d[to] = d[at]; d[to + 1] = d[at + 1]; d[to + 2] = d[at + 2]; d[to + 3] = 255;
        }
      }
      context.putImageData(data, 0, 0);
      this.images[index] = canvas as unknown as ImageBitmap;
    }
    this.release();
  }

  // 髪のレイヤーの、水平にまっすぐ切れた絵の上端(25px 以上。絵が縁から下に始まる)と、その上の毛束のレイヤー。
  // 上のレイヤーは、縁の 3px 上が不透明な所が縁の幅の 6 割以上あるもの(縁がそろっていればそれを、無ければ後ろ髪以外で、いちばん多く重なるもの)
  seams(): Map<PuppetLayer, Seam[]> {
    if (this.seamList) return this.seamList;
    let hair = this.layers.filter(layer => !layer.hidden && HAIR.has(layer.role));
    let maps = new Map(hair.map(layer => [layer, pixels(this.images[this.layers.indexOf(layer)])]));
    let alpha = (layer: PuppetLayer, x: number, y: number) => {
      let data = maps.get(layer), px = Math.round(x - layer.x), py = Math.round(y - layer.y);
      return !data || px < 0 || py < 0 || data.width <= px || data.height <= py ? 0 : data.data[(py * data.width + px) * 4 + 3];
    };
    this.seamList = new Map();
    for (let lower of hair) {
      let data = maps.get(lower);
      for (let y = 1; data && y < data.height - 1; y++) {
        let start = -1;
        for (let x = 0; x <= data.width; x++) {
          let edge = x < data.width && data.data[((y - 1) * data.width + x) * 4 + 3] < 40 && 220 < data.data[((y + 1) * data.width + x) * 4 + 3];
          if (edge && start < 0) start = x;
          if (edge || start < 0) continue;
          if (25 <= x - start) {
            let x0 = lower.x + start, x1 = lower.x + x, at = lower.y + y, best: PuppetLayer = null, most = 0.6;
            for (let upper of hair) {
              if (upper === lower) continue;
              // 後ろ髪の上端は、前の髪の下に隠れているだけで、切り分けた境目ではない(合わせると、動きの違う前の髪に引かれて折れる)
              if (lower.role === 'hairBack' && upper.role !== 'hairBack') continue;
              let covered = 0, cut = 0;
              for (let sx = x0; sx < x1; sx++) {
                if (200 <= alpha(upper, sx, at - 3)) covered++;
                if (200 <= alpha(upper, sx, at - 3) && alpha(upper, sx, at + 3) < 60) cut++;
              }
              let score = covered / (x1 - x0) + (0.5 < cut / (x1 - x0) ? 1 : 0) - (upper.role === 'hairBack' ? 0.5 : 0);
              if (most <= score) { most = score; best = upper; }
            }
            if (best) {
              let seams = this.seamList.get(lower) ?? [];
              seams.push({ upper: best, y: at, x0: x0, x1: x1 });
              this.seamList.set(lower, seams);
            }
          }
          start = -1;
        }
      }
    }
    return this.seamList;
  }

  // 境目のいまの位置(下の毛束で動かした両端。研究用の表示)
  seamsNow(): number[][] {
    let out: number[][] = [], a = [0, 0], b = [0, 0];
    if (!this.now || !this.lastView) return out;
    for (let [layer, seams] of this.seams()) for (let seam of seams) {
      this.warp(seam.x0, seam.y, layer.role, this.now, this.lastView, a, layer);
      this.warp(seam.x1, seam.y, layer.role, this.now, this.lastView, b, layer);
      out.push([a[0], a[1], b[0], b[1]]);
    }
    return out;
  }

  // ---- 穴の検査(E8.2。研究用) ----

  // 中立のとき髪で覆われている所(髪の芯: 周り 6px も髪で、ほぼ不透明)の点を step ごとに、いちばん手前の髪のレイヤーと一緒に覚える。
  // 動かしたときに、その点が絵の上で透明になっていれば、新しく開いた穴(髪の毛束の間の、もとからの隙間は芯に入らない)
  holeProbe(canvas: HTMLCanvasElement, step = 4): { total: number, holes: { x: number, y: number }[] } {
    if (!this.holeSamples) {
      let hair = this.layers.filter(layer => !layer.hidden && HAIR.has(layer.role));
      let maps = hair.map(layer => ({ layer: layer, data: pixels(this.images[this.layers.indexOf(layer)]) }));
      let alpha = (x: number, y: number) => {
        let top: PuppetLayer = null;
        for (let { layer, data } of maps) {
          let px = Math.round(x - layer.x), py = Math.round(y - layer.y);
          if (!data || px < 0 || py < 0 || data.width <= px || data.height <= py) continue;
          if (230 <= data.data[(py * data.width + px) * 4 + 3]) top = layer; // 後のレイヤーほど手前
        }
        return top;
      };
      this.holeSamples = [];
      let box = union(hair);
      for (let y = box.y; box && y < box.y + box.h; y += step) for (let x = box.x; x < box.x + box.w; x += step) {
        let top = alpha(x, y);
        if (top && [[6, 0], [-6, 0], [0, 6], [0, -6]].every(([dx, dy]) => alpha(x + dx, y + dy))) this.holeSamples.push({ layer: top, x: x, y: y });
      }
    }
    let holes: { x: number, y: number }[] = [], at = [0, 0];
    if (!this.now || !this.lastView) return { total: this.holeSamples.length, holes: holes };
    let data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data, f = this.frame;
    for (let sample of this.holeSamples) {
      this.warp(sample.x, sample.y, sample.layer.role, this.now, this.lastView, at, sample.layer);
      let px = Math.round(f.x + at[0] * f.scale), py = Math.round(f.y + at[1] * f.scale);
      if (px < 0 || py < 0 || canvas.width <= px || canvas.height <= py) continue;
      if (data[(py * canvas.width + px) * 4 + 3] < 128) holes.push({ x: at[0], y: at[1] });
    }
    return { total: this.holeSamples.length, holes: holes };
  }

  // 髪の頭への追随(study.hairFollow): 毛束の根元から毛先へ、根元の重みから部位ごとの毛先の重みへ滑らかに移す。
  // 顎から首の下端までの高さで、肩に接する髪の重みへ下げる(位置だけで決まるので、重なった毛束には同じだけ効く)。(x, y) は揺れる前の位置
  hairWeight(layer: PuppetLayer, role: PuppetRole, x: number, y: number): number {
    let weights = this.study.hairWeights, strand = layer && this.strands.get(layer), t: number;
    if (strand) t = ((x - strand.x) * strand.dx + (y - strand.y) * strand.dy) / strand.length;
    else if (layer) t = (y - layer.y) / Math.max(1, layer.h);
    else t = 0;
    let tip = role === 'hairBack' ? weights.back : role === 'hairSide' ? weights.side : weights.front;
    let w = weights.root + (tip - weights.root) * smooth(t);
    let low = smooth((y - this.jaw) / Math.max(1, this.neck.y + this.neck.h - this.jaw));
    return w + (Math.min(w, weights.shoulder) - w) * low;
  }

  // 髪の追随の重みを見る点(研究用): 髪のレイヤーの不透明な所を step ごとに、いまの位置と重み
  hairWeightPoints(step: number): { x: number, y: number, w: number }[] {
    let out: { x: number, y: number, w: number }[] = [], at = [0, 0];
    if (!this.now || !this.lastView) return out;
    for (let layer of this.layers) {
      if (layer.hidden || !HAIR.has(layer.role)) continue;
      let list = this.weightSamples.get(layer);
      if (!list) {
        let data = pixels(this.images[this.layers.indexOf(layer)]);
        list = [];
        for (let y = 0; data && y < data.height; y += step) for (let x = 0; x < data.width; x += step) {
          if (128 <= data.data[(y * data.width + x) * 4 + 3]) list.push([layer.x + x, layer.y + y]);
        }
        this.weightSamples.set(layer, list);
      }
      for (let [x, y] of list) {
        this.warp(x, y, layer.role, this.now, this.lastView, at, layer);
        out.push({ x: at[0], y: at[1], w: paintedFollow(layer, x, y, this.hairWeight(layer, layer.role, x, y)) * (layer.follow ?? 1) });
      }
    }
    return out;
  }

  // 首の傾きについていく量。首から横に離れた髪ほど傾きで大きく上下するので、長い範囲をかけてゆるやかに弱める
  // (顎から首の付け根までの短い間で弱めると、そこで巻き髪がつぶれて、折れた線が出る)
  private tiltFollow(x: number, y: number, role: PuppetRole, follow: number): number {
    let bottom = this.neck.y + this.neck.h, aside = Math.max(0, Math.abs(x - this.pivot.x) - this.neck.w / 2);
    let now = headFollow(role, y, this.jaw, bottom), far = headFollow(role, y, this.jaw, bottom + aside * 1.2);
    return follow * (1 + (far / now - 1) * this.study.hairTilt);
  }

  private roll(x: number, y: number, roll: number, out: number[]) {
    let dx = x - this.pivot.x, dy = y - this.pivot.y;
    out[0] = this.pivot.x + dx * Math.cos(roll) - dy * Math.sin(roll);
    out[1] = this.pivot.y + dx * Math.sin(roll) + dy * Math.cos(roll);
  }

  // 研究用に描く範囲(study.only)に入るか
  private within(layer: PuppetLayer): boolean {
    let group = layer.group ?? defaultGroup(layer.role), hair = HAIR.has(layer.role) || layer.role === 'hairShadow';
    switch (this.study.only) {
      case 'face': return group === 'head' && !hair && layer.role !== 'hat';
      case 'neck': return group === 'neck' || layer.role === 'neck';
      case 'nohair': return !hair;
      case 'body': return group === 'body';
      default: return true;
    }
  }

  // 頭の向き(yaw / pitch)と傾き(roll)。keys があれば、正面での位置 (restX, restY) の角度別の補正を足す
  private moveHead(x: number, y: number, z: number, follow: number, m: Parameters, out: number[],
    restX = x, restY = y, keys: string[] = null, shift: number[] = null, tilt = follow) {
    this.turnHead(x, y, z, m.yaw * follow, m.pitch * follow, out);
    // 固有の奥行きを使うときは、汎用の立体を基準に作った補正を重ねない
    if (keys && this.keyforms && this.study.keyforms && !this.hybrid) for (let key of keys) this.keyforms.add(key, restX, restY, follow, out);
    if (shift) { out[0] += shift[0]; out[1] += shift[1]; }
    this.roll(out[0], out[1], m.roll * tilt, out);
  }

  // 標準の変形(頭の立体)。yaw・pitch は最大角に対する割合。頭全体も、向いた側へ少しずらす
  private turnHead(x: number, y: number, z: number, yaw: number, pitch: number, out: number[]) {
    turn(this.face, x, y, z, yaw * this.yawMax, pitch * this.pitchMax, out);
    out[0] += yaw * 8 * this.unit;
    out[1] += pitch * 8 * this.unit; // うなずきが分かるように下げる
  }

  // このレイヤーに効く補正の相手(target)の名前
  private keysFor(role: PuppetRole, side: string, layer: PuppetLayer): string[] {
    if (!this.keyforms) return null;
    let id = role + '/' + (side || '') + '/' + (layer?.name || '');
    let keys = this.keyCache.get(id);
    if (!keys) {
      let kind = PATCH[role] || (role === 'hairHighlight' ? 'hairFront' : ON_FACE.has(role) ? 'face' : role);
      keys = [...(layer ? ['layer:' + layer.name] : []), kind, ...(side ? [kind + side] : []), 'head'];
      this.keyCache.set(id, keys);
    }
    return keys;
  }

  // ---- 研究用(試験ページ) ----

  // 補正の相手 target の上の点を、その角度(度)で、標準の変形だけで動かした位置と、頭への追随率
  standard(target: string, x: number, y: number, yaw: number, pitch: number): [number, number, number] {
    let { role, side, layer } = this.targetRole(target);
    let depth = layer?.depth || this.depthTable[role] || this.depthTable.body;
    let follow = headFollow(role, y, this.jaw, this.neck.y + this.neck.h) * (layer?.follow ?? 1);
    let out = [0, 0];
    this.turnHead(x, y, depth.z * this.relief + depth.bulge * this.depthAt(x, y, role, side),
      yaw / DEGREE / this.yawMax * follow, pitch / DEGREE / this.pitchMax * follow, out);
    return [out[0], out[1], follow];
  }

  private targetRole(target: string): { role: PuppetRole, side: string, layer: PuppetLayer } {
    if (target.startsWith('layer:')) {
      let layer = this.layers.find(item => item.name === target.slice(6)) || null;
      return { role: layer?.role || 'hat', side: layer?.side || '', layer: layer };
    }
    let match = /^(.*?)(L|R)?$/.exec(target), kind = match[1], side = match[2] || '';
    let role = kind === 'eye' ? 'eyeWhite' : kind === 'mouth' ? 'lipUpper' : kind === 'head' ? 'hat' : kind;
    return { role: role in DEPTH ? role as PuppetRole : 'hat', side: side, layer: null };
  }

  // いまの角度(度)と、絵の座標から画面の画素への変換
  get pose(): { yaw: number, pitch: number, roll: number, yawMax: number, pitchMax: number, relief: number, scale: number, x: number, y: number } {
    let m = this.now;
    return {
      yaw: (m?.yaw || 0) * this.yawMax * DEGREE, pitch: (m?.pitch || 0) * this.pitchMax * DEGREE, roll: (m?.roll || 0) * DEGREE,
      yawMax: this.yawMax * DEGREE, pitchMax: this.pitchMax * DEGREE, relief: this.relief, ...this.frame,
    };
  }

  get keyformData(): KeyformData { return this.keyforms?.data || null; }

  // 制御点の、いまの角度での位置(補正を含む。首の傾き・呼吸・揺れは含まない)
  place(target: string, x: number, y: number): [number, number] {
    let { yaw, pitch } = this.pose, [px, py, follow] = this.standard(target, x, y, yaw, pitch), out = [px, py];
    if (this.keyforms && this.study.keyforms) {
      let { role, side, layer } = this.targetRole(target);
      for (let key of target === 'head' ? ['head'] : this.keysFor(role, side, layer)) this.keyforms.add(key, x, y, follow, out);
    }
    return [out[0], out[1]];
  }

  // いまの角度での、この相手だけの補正の変位
  correction(target: string, x: number, y: number): [number, number] {
    let out = [0, 0];
    this.keyforms?.add(target, x, y, 1, out);
    return [out[0], out[1]];
  }

  // 補正を入れ替えた後、描く前に、いまの角度での値を用意する
  refreshKeyforms() { this.keyforms?.pose(this.pose.yaw, this.pose.pitch); }

  // 直前に描いた網目。visible は、その位置に絵があるか(マスクとクリッピングを掛けた後)
  get meshes(): { layer: PuppetLayer, mesh: Mesh, visible: (x: number, y: number) => boolean }[] {
    let used = (part: Part) => this.sides.filter(side => side.material.target === part.layer.name)
      .map(side => [...side.states.values()].find(state => this.painted.has(state.mesh))?.mesh).find(mesh => mesh);
    return this.parts.map((part, index) => ({
      layer: part.layer, mesh: used(part) || part.mesh,
      visible: (x: number, y: number) => {
        let data = this.alphas.get(part.layer);
        if (!data) this.alphas.set(part.layer, data = pixels(visiblePicture(this.pictures, index)));
        let px = Math.floor(x - part.layer.x), py = Math.floor(y - part.layer.y);
        return 0 <= px && px < data.width && 0 <= py && py < data.height && 128 <= data.data[(py * data.width + px) * 4 + 3];
      },
    })).filter(item => this.painted.has(item.mesh)).concat(!this.mix ? [] : [this.mix.base, this.mix.teeth].filter(mesh => this.painted.has(mesh))
      .map(mesh => ({ layer: this.mix.layer, mesh: mesh, visible: () => true })));
  }

  // このキャラクターの顔に合わせた、制御点のひな型(位置だけ。補正の値は入っていない)
  standardPoints(): KeyPoint[] {
    let points: KeyPoint[] = [];
    let add = (id: string, target: string, x: number, y: number) => points.push({ id: id, target: target, at: [Math.round(x), Math.round(y)] });
    let head = this.face, width = (side: Float32Array, v: number) => side[Math.round(v * (side.length - 1))] * head.half;
    for (let [name, v] of [['temple', 0.4], ['eyeline', 0.55], ['cheek', 0.7], ['jaw', 0.84], ['chinside', 0.94]] as [string, number][]) {
      add(`face_${name}_L`, 'face', head.x - width(head.left, v), head.top + head.height * v);
      add(`face_${name}_R`, 'face', head.x + width(head.right, v), head.top + head.height * v);
    }
    add('face_chin', 'face', head.x, head.top + head.height);
    add('face_center', 'face', head.x, head.top + head.height * 0.62);
    for (let name of Object.keys(this.patches)) {
      let box = this.patches[name].box;
      if (name === 'nose') { add('nose_tip', name, box.x + box.w / 2, box.y + box.h / 2); continue; }
      add(`${name}_left`, name, box.x, box.y + box.h / 2);
      add(`${name}_right`, name, box.x + box.w, box.y + box.h / 2);
      if (name.startsWith('brow')) { add(`${name}_center`, name, box.x + box.w / 2, box.y + box.h / 2); continue; }
      add(`${name}_top`, name, box.x + box.w / 2, box.y);
      add(`${name}_bottom`, name, box.x + box.w / 2, box.y + box.h);
    }
    for (let target of ['hairFront', 'hairSideL', 'hairSideR']) {
      let box = union(this.layers.filter(layer => !layer.hidden && (layer.role === target || layer.role + layer.side === target)));
      if (!box) continue;
      for (let t of [0.1, 0.5, 0.9]) {
        if (target === 'hairFront') add(`${target}_${t * 10}`, target, box.x + box.w * t, box.y + box.h * 0.8);
        else add(`${target}_${t * 10}`, target, box.x + box.w / 2, box.y + box.h * t);
      }
    }
    return points;
  }

  // その点の面の奥行き。目・眉・口・鼻は、まとまりの中心の奥行きを基準に、丸みを少し弱めて形を保つ
  private depthAt(x: number, y: number, role: PuppetRole, side: string): number {
    if (!ON_FACE.has(role)) return skullDepth(this.face, x, y);
    let z = faceDepth(this.face, x, y);
    let kind = PATCH[role];
    let patch = kind && this.patches[kind === 'eye' || kind === 'brow' ? kind + side : kind];
    return patch ? patch.z + (z - patch.z) * patch.keep : z;
  }

  // ---- 口の差分を連続でつなぐ(計算は puppet-mouth.ts) ----

  // 研究用: いまの口の重みと形、見本の一覧
  get mouthInfo(): MouthNow { return this.mouthNow; }
  get mouthKeys(): MouthKey[] {
    if (this.mix === undefined) this.mix = this.mouthVariants.length ? this.makeMix() : null;
    return this.mix?.keys || [];
  }
  // 直前に描いた口の網目(描いていなければ null)。行の並びは puppet-mouth.ts の baseMesh
  get mouthMeshes(): { base: Mesh, teeth: Mesh } {
    return this.mix && this.painted.has(this.mix.base) ? { base: this.mix.base, teeth: this.painted.has(this.mix.teeth) ? this.mix.teeth : null } : null;
  }

  // 差分の絵から、見本の形を読み取る。閉じた口と、開いた口が1枚以上要る
  private makeMix(): MouthMix {
    let shapes = this.layers.filter(layer => layer.role === 'mouthShape' && layer.variant && !isToonVariant(layer.variant) && layer.blend === 'normal');
    if (!shapes.some(layer => layer.variant === 'closed') || shapes.length < 2) return null;
    let keys: MouthKey[] = [], hints: { [name: string]: MouthHint } = {}, replaced = new Set<string>();
    for (let layer of shapes) {
      let picture = pixels(this.images[this.layers.indexOf(layer)]);
      let key = picture && inspectMouth(layer.variant, picture, layer, this.unit, layer.mouth);
      if (!key) continue;
      hints[layer.variant] = layer.mouth || {};
      keys.push(key);
      for (let name of this.replacedBy('mouthShape', '', layer.variant)) replaced.add(name);
    }
    placeKeys(keys, hints);
    if (!keys.some(key => key.name === 'closed') || !keys.some(key => key.hollow && key.open !== null)) return null;
    // 原画の口も、重ねて1枚の絵にして見本に加える
    let original: HTMLCanvasElement = null, parts = this.layers.filter(layer => !layer.hidden && replaced.has(layer.name) && layer.blend === 'normal'), box = union(parts);
    if (box) {
      original = document.createElement('canvas');
      original.width = Math.ceil(box.w);
      original.height = Math.ceil(box.h);
      let context = original.getContext('2d');
      for (let layer of parts) {
        context.globalAlpha = layer.opacity;
        context.drawImage(visiblePicture(this.pictures, this.layers.indexOf(layer)), layer.x - box.x, layer.y - box.y);
      }
      let key = inspectMouth(ORIGINAL_KEY, pixels(original), box, this.unit);
      if (key) keys.push(key); else original = null;
    }
    let path = keys.filter(key => key.open !== null), rest = path.find(key => key.name === 'closed').gap;
    return {
      keys: keys, textures: new Map(), original: original, replaced: replaced, layer: shapes[0], inputs: {}, talk: 0, smile: 0, quiet: 1,
      base: new Mesh(0, 0, 1, 1, BASE_GRID.columns, BASE_GRID.rows), teeth: new Mesh(0, 0, 1, 1, TEETH_GRID.columns, TEETH_GRID.rows),
      rest: rest, largest: Math.max(rest + 1, ...path.map(key => key.gap)),
    };
  }

  // 入力をならして、見本の重みと中間の形を決める
  private mixMouth(m: Parameters, motion: FaceMotion, view: PuppetView): MouthNow {
    if (!this.mouthKeys.length) return null;
    let mix = this.mix, tune = this.study, now = mix.inputs;
    let dt = Number.isFinite(view.delta) ? Math.min(0.1, Math.max(0.001, view.delta)) : 0.033;
    let spoken = 0;
    for (let name of ['aa', 'ih', 'ou', 'ee', 'oh']) {
      let goal = Math.min(1, Math.max(0, motion?.expressions?.[name] || 0));
      now[name] = follow(now[name], goal, dt, tune.mouthAttack, tune.mouthRelease, tune.mouthNoise);
      spoken = Math.max(spoken, goal);
    }
    let open = m.mouthOpen, corner = m.corner;
    // 話している間は、笑顔でも口を開け閉めする。黙って少したつと、原画の笑顔の口へ戻る
    mix.quiet = 0.08 < Math.max(spoken, open) ? 0 : mix.quiet + dt;
    let talking = mix.quiet < 0.5 ? 1 : 0;
    mix.talk = follow(mix.talk, talking, dt, 0.05, 0.2, 0);
    mix.smile = follow(mix.smile, smooth((Math.min(corner, this.chosenCorner) - 0.35) / 0.25), dt, 0.07, 0.07, 0); // 表情を替えたときに、口だけが先に跳ばないようにする
    let smile = tune.mouthSmile * mix.smile * (1 - mix.talk);
    let weights = mouthWeights(mix.keys, { aa: now.aa, ih: now.ih, ou: now.ou, ee: now.ee, oh: now.oh, open: open, smile: smile, form: corner * tune.mouthCorner });
    // 表情用に描いた絵(への字など)を使っている分は、口角の変形を減らす
    let drawn = 0, resting = smileKey(mix.keys);
    for (let [key, weight] of weights) if (key.form || key === resting) drawn += weight;
    let bend = corner * tune.mouthCorner * (1 - Math.min(1, drawn));
    if (0 < bend) bend *= 1 + tune.speechStyle * this.speaking; // 開いた口では、上げた口角が見えにくい
    let shape = curveShape(bendShape(blendShape(weights), bend, Math.max(0.4, (1 + m.mouthWide) * tune.mouthWidth), this.unit), m.peak, m.wave, this.unit, m.side);
    return { weights: weights, shape: shape, open: Math.min(1.2, Math.max(0, (shape.gap - mix.rest) / (mix.largest - mix.rest))) };
  }

  private mouthTexture(gl: PuppetGL, key: MouthKey): WebGLTexture {
    let found = this.mix.textures.get(key);
    if (found) return found;
    let part = key.name === ORIGINAL_KEY ? null : this.parts.find(item => item.layer.role === 'mouthShape' && item.layer.variant === key.name);
    let texture = part ? part.texture : gl.texture(this.mix.original);
    this.mix.textures.set(key, texture);
    return texture;
  }

  private drawMouthMix(gl: PuppetGL, mode: number, m: Parameters, view: PuppetView) {
    let mix = this.mix, { weights, shape } = this.mouthNow, out = [0, 0];
    if (mode === 3) {
      // 比較用: 形をそろえずに、重ねて薄めるだけ
      let total = 0;
      for (let [key, weight] of [...weights].sort((a, b) => b[1] - a[1]).slice(0, 4)) {
        let mesh = new Mesh(key.x, key.y, key.w, key.h, 8, 8);
        mesh.deform((x, y, to) => this.warp(x, y, 'mouthShape', m, view, to, mix.layer));
        total += weight;
        gl.draw(mesh, this.mouthTexture(gl, key), 'normal', weight / total);
      }
      return;
    }
    let list = textureWeights(weights);
    if (mode === 4) { list = list.slice(0, 1); list[0] = { key: list[0].key, base: 1, teeth: 1 }; } // 比較用: 形だけをつなぐ
    let keys = list.map(item => item.key), textures = keys.map(key => this.mouthTexture(gl, key));
    let paint = (mesh: Mesh, { at, from, amount }: BlendMesh) => {
      mesh.base.set(at);
      for (let i = 0; i < at.length; i += 2) {
        this.warp(at[i], at[i + 1], 'mouthShape', m, view, out, mix.layer);
        mesh.moved[i] = out[0];
        mesh.moved[i + 1] = out[1];
      }
      this.painted.add(mesh);
      gl.drawBlend(mesh, from.map((uv, index) => ({ texture: textures[index], uv: uv, amount: amount[index] })));
    };
    paint(mix.base, baseMesh(shape, keys, list.map(item => item.base), this.unit));
    let front = teethMesh(shape, keys, list.map(item => item.teeth));
    if (front.any && list.some(item => item.key.hollow)) paint(mix.teeth, front);
  }

  // ---- 口の差分 ----

  // 描き込み済みの口の差分があれば、どれを描くか選ぶ。ORIGINAL_MOUTH は原画の口をそのまま、null は曲線で動かす口
  private chooseMouth(m: Parameters, motion: FaceMotion, view: PuppetView): string {
    if (!this.mouthVariants.length) return null;
    let next = view.reference ? ORIGINAL_MOUTH
      : pickMouthVariant(this.mouthVariants, motion?.expressions, m.mouth, m.corner, this.config.mouth);
    return holdVariant(this.mouthState, next, Number.isFinite(view.time) ? view.time : 0);
  }

  // 片目の差分を選ぶ(null は曲線で動かす目)
  private chooseEye(side: string, m: Parameters, view: PuppetView): string {
    if (!this.eyeVariants[side].length) return null;
    let open = side === 'R' ? m.openR : m.openL;
    let arc = side === 'R' ? m.arcR : m.arcL;
    let next = view.reference ? null : pickEyeVariant(this.eyeVariants[side], open, arc, this.config.eye, this.looksAway(side, m));
    return holdVariant(this.eyeState[side], next, Number.isFinite(view.time) ? view.time : 0, 0.04);
  }

  // 半目の絵が、虹彩ごと描いてあるか(虹彩を置き換える差分)。そうでなければ、虹彩は動かせるまま残る
  private bakedHalf(side: string): boolean {
    let replaced = this.replacedBy('eyeShape', side, 'half');
    return this.layers.some(layer => layer.role === 'iris' && layer.side === side && replaced.has(layer.name));
  }

  // 虹彩ごと描いた半目の絵は、視線を外すと使えない(正面を向いたままになる)。細かく行き来しないよう、戻すときは少し内側で戻す
  private looksAway(side: string, m: Parameters): boolean {
    if (!this.study.halfGaze || !this.eyes[side] || !this.looks[side] || !this.bakedHalf(side)) return false;
    let away = Math.hypot(m.gazeX, m.gazeY);
    return this.gazeAway[side] = (this.gazeAway[side] ? 0.14 : 0.24) < away;
  }

  // まぶたと肌だけの半目の絵では、瞳を切り抜く線を、絵のまぶたの高さに固定する
  private holdHalf(side: string, m: Parameters) {
    let open = Number.isFinite(this.config.eye?.halfOpen) ? this.config.eye.halfOpen : 0.5;
    if (side === 'L') m.openL = open; else m.openR = open;
  }

  // 差分を描くとき、描かないレイヤーの名前。replaces が無ければ、口は唇・歯・舌・口内の全部、目は同じ側の目の全部
  private replacedBy(role: PuppetRole, side: string, variant: string): Set<string> {
    let shape = this.layers.find(layer => layer.role === role && layer.variant === variant && (role === 'mouthShape' || layer.side === side));
    if (shape?.replaces) return new Set(shape.replaces);
    let parts: PuppetRole[] = role === 'mouthShape'
      ? ['lipUpper', 'lipLower', 'teethUpper', 'teethLower', 'tongue', 'mouthInside']
      : ['eyeWhite', 'iris', 'pupil', 'eyeHighlight', 'lashUpper', 'lashLower', 'crease'];
    return new Set(this.layers.filter(layer => !layer.hidden && parts.includes(layer.role) && (role === 'mouthShape' || layer.side === side)).map(layer => layer.name));
  }

  // 髪の振り子を、毛束ごとに進める。頭が動くと、髪は少し残ってから追いつく。長い束ほどゆっくり揺れる
  private swing(m: Parameters, view: PuppetView) {
    let dt = Number.isFinite(view.delta) ? Math.min(0.05, Math.max(0.001, view.delta)) : 0.033;
    // 首を振る速さ(1秒あたりの yaw の変化)をならして求める。頭を右へ振ると、髪は遅れて左へなびく
    let speed = this.lastYaw === null || !Number.isFinite(m.yaw) ? 0 : (m.yaw - this.lastYaw) / dt;
    this.lastYaw = Number.isFinite(m.yaw) ? m.yaw : null;
    this.yawSpeed += (speed - this.yawSpeed) * Math.min(1, dt / 0.06);
    let pull = this.study.hairDrag, limit = 0.12 * Math.max(1, Math.sqrt(pull)); // 取り残される強さ(E47)。上限も、強さに合わせて広げる
    let drag = Math.max(-limit, Math.min(limit, -this.yawSpeed * 0.009 * pull));
    let pitchSpeed = this.lastPitch === null || !Number.isFinite(m.pitch) ? 0 : (m.pitch - this.lastPitch) / dt;
    this.lastPitch = Number.isFinite(m.pitch) ? m.pitch : null;
    this.pitchSpeed += (pitchSpeed - this.pitchSpeed) * Math.min(1, dt / 0.06);
    let lift = Math.max(-0.08, Math.min(0.08, -this.pitchSpeed * 0.006)); // うなずくと、横へ跳ねた毛が上下に遅れる
    let sideways = -m.yaw * 0.04 + m.roll * 0.3 + drag + this.bounce.lean / DEGREE * this.study.hopHair + (this.body.now.lean - this.body.hem * 0.4) / DEGREE + Math.max(-0.1, Math.min(0.1, this.handKick * 0.035)); // 髪が落ち着く向き(首を傾けた分は、頭の傾きを打ち消す側=真下へ垂れる)
    let step = (item: Swing, goal: number, stiffness: number, damping: number) => {
      item.speed += ((goal - item.angle) * stiffness - item.speed * damping) * dt;
      item.angle += item.speed * dt;
    };
    if (this.bangs) {
      step(this.bangs.root, sideways, 60, 7.5);
      step(this.bangs.tip, this.bangs.root.angle * 1.4 - sideways * 0.4, 40, 5.5);
    }
    for (let strand of new Set(this.strands.values())) {
      let pace = Math.min(1.8, Math.max(0.7, 1.6 * this.face.half / strand.length)); // 短い束ほど速い
      let rest = sideways * strand.dy - lift * strand.dx; // 毛束に直角な分だけが、毛束を曲げる
      let chain = strand.chain;
      if (chain) {
        // 節のある骨: 根元の節が頭の動きを追い、下の節は一つ上の節を遅れて追う(しなる)。毛先ほど柔らかい
        stepChain(chain.swings, rest, chain.stiff, pace, dt, chain.joints);
        this.poseChain(chain, strand.phase, view.time || 0);
        continue;
      }
      step(strand.root, rest, 55 * pace, 6.5 * Math.sqrt(pace));
      step(strand.tip, strand.root.angle * 1.4 - rest * 0.4, 35 * pace, 4.5 * Math.sqrt(pace));
    }
  }

  // 前髪全体(下地も含む)の、生え際から毛先まで
  private makeBangs() {
    let box = union(this.layers.filter(layer => !layer.hidden && layer.role === 'hairFront'));
    if (!box) return;
    let top = Math.max(box.y, this.face.top + this.face.height * 0.1);
    this.bangs = { top: top, length: Math.max(1, box.y + box.h - top), root: { angle: 0, speed: 0 }, tip: { angle: 0, speed: 0 } };
  }

  private makeStrand(layer: PuppetLayer): Strand {
    // 光沢・影は、いちばん広く重なっている髪の束と一緒に動かす(別々に揺れると、髪からずれる)
    if (layer.role === 'hairHighlight' || layer.role === 'hairShadow') {
      let overlap = (other: PuppetLayer) => Math.max(0, Math.min(layer.x + layer.w, other.x + other.w) - Math.max(layer.x, other.x))
        * Math.max(0, Math.min(layer.y + layer.h, other.y + other.h) - Math.max(layer.y, other.y));
      let base = this.layers.filter(other => !other.hidden && (other.role === 'hairFront' || other.role === 'hairSide' || other.role === 'hairBack') && overlap(other))
        .sort((a, b) => (a.role === 'hairBack' ? 1 : 0) - (b.role === 'hairBack' ? 1 : 0) || overlap(b) - overlap(a))[0];
      if (base) {
        if (!this.strands.has(base)) this.strands.set(base, this.makeStrand(base));
        return this.strands.get(base);
      }
    }
    let swing = () => ({ angle: 0, speed: 0 });
    if (layer.bone) {
      let chain = this.makeChain(layer);
      if (chain) {
        let n = chain.ys.length - 1;
        return { x: chain.xs[0], y: chain.ys[0], dx: 0, dy: 1, length: Math.max(1, chain.ys[n] - chain.ys[0]), phase: phaseOf(layer.name), root: swing(), tip: swing(), chain: chain };
      }
    }
    let lean = layer.root && this.leanOf(layer);
    if (lean) return { x: layer.root.x, y: layer.root.y, ...lean, phase: phaseOf(layer.name), root: swing(), tip: swing() };
    // 根元の指定がなければレイヤーの上端から真下。ただし頭のてっぺんの髪は頭に張り付いているので、生え際より上は揺らさない
    let bottom = layer.y + layer.h;
    let top = layer.root ? layer.root.y : Math.max(layer.y, this.face.top + this.face.height * 0.1);
    top = Math.min(top, bottom - layer.h * 0.2);
    return {
      x: layer.root ? layer.root.x : layer.x + layer.w / 2, y: top, dx: 0, dy: 1, length: Math.max(1, bottom - top),
      phase: phaseOf(layer.name), root: swing(), tip: swing(),
    };
  }

  // ---- 節のある骨(長い髪) ----

  // 節の位置。指定(layer.bone.points)が無ければ、根元から下端までを JOINTS 区間に分け、それぞれの高さの絵の中心
  private makeChain(layer: PuppetLayer): Chain {
    let bottom = layer.y + layer.h;
    let top = layer.root ? layer.root.y : Math.max(layer.y, this.face.top + this.face.height * 0.1);
    top = Math.min(top, bottom - layer.h * 0.2);
    let joints = boneJoints(layer.bone), key = `${top},${bottom},${joints}`, cached = this.autoBones.get(layer);
    let auto = cached?.key === key ? cached.points : this.centerline(layer, top, bottom, joints || BONE_JOINTS);
    this.autoBones.set(layer, { key: key, points: auto });
    let given = bonePoints(layer.bone, this.size);
    let points = given || auto;
    if (points.length < 2) return null;
    // 節の数の指定は、その数で作った骨にだけ効かせる(前からある明示の節は、そのままの計算)
    if (points.length !== joints + 1) joints = 0;
    return {
      layer: layer, xs: points.map(p => p[0]), ys: points.map(p => p[1]), auto: auto, stiff: boneStiff(layer.bone), contact: boneContact(layer.bone), joints: joints,
      swings: points.slice(1).map(() => ({ angle: 0, speed: 0 })), th: points.map(() => 0), px: points.map(p => p[0]), py: points.map(p => p[1]),
    };
  }

  // 肩に乗る所の下端: 首の下端から顔の幅の半分下までは肩に乗っているとみなし、そこから顔の幅の 0.7 倍かけて離れる。[離れ始め, 離れ終わり]
  get shoulderBand(): number[] {
    let line = this.neck.y + this.neck.h, w = this.headBounds.w;
    return [line + 0.5 * w, line + 1.2 * w];
  }

  // 肩に乗る所より上は 1(根元から肩まで、髪は頭と肩に支えられる)、肩から離れると 0
  private onShoulder(y: number): number {
    let [c, d] = this.shoulderBand;
    return 1 - smooth((y - c) / Math.max(1, d - c));
  }

  // 根元から毛先へ、一続きの道筋で通した髪の真ん中(巻いた髪でも、絵の通りに骨が通る)
  private centerline(layer: PuppetLayer, top: number, bottom: number, count: number): number[][] {
    let data = pixels(this.images[this.layers.indexOf(layer)]);
    return data ? traceCenter(data, layer.x, layer.y, top, bottom, count)
      : Array.from({ length: count + 1 }, (_, k) => [Math.round(layer.x + layer.w / 2), Math.round(top + (bottom - top) * k / count)]);
  }

  // いまの節の曲がりと位置を求める。根元の節から順に、角度を足しながらつないでいく。毛先が離れすぎたら、全体を弱める
  private poseChain(chain: Chain, phase: number, time: number) {
    let layer = chain.layer, n = chain.ys.length - 1;
    let amount = (SWAY[layer.role] || 1) * this.study.hairLocal * this.study.hairSway * Math.min(2, Math.max(0, layer.swing ?? 1))
      * jointScale(chain.joints).bend;
    let th = [0];
    // 根元から肩に乗る所までは曲がりにくくする(その下の毛先は、そこから揺れる)
    for (let i = 0; i < n; i++) th.push(th[i] + (chain.swings[i].angle + Math.sin(time * 1.3 + phase + i * 0.7) * 0.006) * amount
      * (1 - chain.contact * this.onShoulder((chain.ys[i] + chain.ys[i + 1]) / 2)));
    let place = (scale: number) => {
      chain.px[0] = chain.xs[0]; chain.py[0] = chain.ys[0];
      for (let i = 0; i < n; i++) {
        chain.th[i] = th[i] * scale;
        let a = (th[i] + th[i + 1]) / 2 * scale, vx = chain.xs[i + 1] - chain.xs[i], vy = chain.ys[i + 1] - chain.ys[i];
        chain.px[i + 1] = chain.px[i] + vx * Math.cos(a) + vy * Math.sin(a);
        chain.py[i + 1] = chain.py[i] - vx * Math.sin(a) + vy * Math.cos(a);
      }
      chain.th[n] = th[n] * scale;
    };
    place(1);
    let shift = Math.hypot(chain.px[n] - chain.xs[n], chain.py[n] - chain.ys[n]), cap = BONE_REACH * (chain.ys[n] - chain.ys[0]);
    if (cap < shift) place(cap / shift);
  }

  // 節のある骨で、絵の点を動かす。点の高さで区間を決め、その高さの骨の中心からの横のずれを、骨の曲がりに合わせて回す
  private chainAt(chain: Chain, x: number, y: number, out: number[]) {
    let { xs, ys, th, px, py } = chain, n = ys.length - 1;
    out[0] = x; out[1] = y;
    if (y <= ys[0]) return;
    let i = 0;
    while (i < n - 1 && ys[i + 1] < y) i++;
    let f = (y - ys[i]) / Math.max(1, ys[i + 1] - ys[i]), g = Math.min(1, f);
    let vx = xs[i + 1] - xs[i], vy = ys[i + 1] - ys[i];
    let a = th[i] + (th[i + 1] - th[i]) * g / 2, turn = th[i] + (th[i + 1] - th[i]) * g;
    let cx = px[i] + (vx * Math.cos(a) + vy * Math.sin(a)) * f, cy = py[i] + (-vx * Math.sin(a) + vy * Math.cos(a)) * f;
    let ox = x - (xs[i] + vx * f);
    // 根元のごく近くは、頭に付けたままにする
    let free = smooth((y - ys[0]) / Math.max(1, (ys[n] - ys[0]) * 0.15));
    out[0] = x + (cx + ox * Math.cos(turn) - x) * free;
    out[1] = y + (cy - ox * Math.sin(turn) - y) * free;
  }

  // 節のある骨(試験ページの表示用): いまの節の位置、自動で決めた位置。骨が無ければ null
  boneOf(layer: PuppetLayer): { points: number[][], auto: number[][], now: number[][] } {
    let chain = this.strands.get(layer)?.chain;
    if (!chain || chain.layer !== layer) return null;
    return { points: chain.xs.map((x, i) => [x, chain.ys[i]]), auto: chain.auto, now: chain.px.map((x, i) => [x, chain.py[i]]) };
  }

  // 毛束の設定(bone・root)を変えたあと、その毛束の骨を作り直す。同じ骨で動く光沢・影も付け替える
  refreshStrand(layer: PuppetLayer) {
    let before = this.strands.get(layer), after = this.makeStrand(layer);
    for (let [other, strand] of this.strands) if (strand === before) this.strands.set(other, after);
    this.strands.set(layer, after);
  }

  // 根元の指定があるとき、根元から絵の重心へ向かう向きを、毛束の向きとする(横へ跳ねた毛は横向きになる)。
  // 重心が根元に近すぎて向きが決まらなければ null
  private leanOf(layer: PuppetLayer): { dx: number, dy: number, length: number } {
    let data = pixels(this.images[this.layers.indexOf(layer)]);
    let points: [number, number][] = [], cx = 0, cy = 0;
    for (let y = 0; data && y < data.height; y += 4) {
      for (let x = 0; x < data.width; x += 4) {
        if (data.data[(y * data.width + x) * 4 + 3] < 128) continue;
        let px = layer.x + x - layer.root.x, py = layer.y + y - layer.root.y;
        points.push([px, py]);
        cx += px; cy += py;
      }
    }
    let far = Math.hypot(cx, cy);
    if (!points.length || far < points.length * Math.max(4, Math.min(layer.w, layer.h) * 0.15)) return null;
    let dx = cx / far, dy = cy / far;
    let reach = points.map(point => point[0] * dx + point[1] * dy).sort((a, b) => a - b);
    return { dx: dx, dy: dy, length: Math.max(1, reach[Math.floor(reach.length * 0.98)]) };
  }

  // 目・眉・口・鼻の中心と、その奥行き
  private makePatches() {
    for (let name of ['eyeL', 'eyeR', 'browL', 'browR', 'mouth', 'nose'] as PatchName[]) {
      let kind = name.replace(/[LR]$/, ''), side = name.slice(kind.length);
      let found = this.layers.filter(layer => !layer.hidden && PATCH[layer.role] === kind && (!side || layer.side === side));
      let white = found.filter(layer => layer.role === 'eyeWhite');
      let box = union(white.length ? white : found);
      if (!box) continue;
      let x = box.x + box.w / 2, y = box.y + box.h / 2;
      this.patches[name] = { box: box, z: faceDepth(this.face, x, y), keep: KEEP[kind] };
    }
  }

  // 顔の絵の、行ごとの左右の端
  private outline(index: number): { left: number[], right: number[] } {
    return edgesOf(this.images[index], this.layers[index]);
  }

  // ---- 目 ----

  private makeEye(side: PuppetSide): Eye {
    let index = (role: PuppetRole) => this.layers.findIndex(layer => layer.role === role && layer.side === side);
    let white = index('eyeWhite'), upper = index('lashUpper'), lower = index('lashLower');
    if (white < 0 && upper < 0) return null;
    let base = this.layers[0 <= white ? white : upper];
    let left = base.x, width = base.w;
    // 開いた目の上の線は白目の上端。閉じた目の線は下まぶた(下まつ毛か白目の下端の、高い方)
    let top = this.profile(0 <= white ? white : upper, left, width, 0 <= white ? 'top' : 'bottom');
    let closed: Line;
    if (0 <= white) {
      let edge = this.profile(white, left, width, 'bottom');
      let lash = 0 <= lower ? this.profile(lower, left, width, 'middle') : edge;
      let height = this.layers[white].h;
      closed = { left: left, values: edge.values.map((value, i) => Math.min(value, lash.values[i]) - height * 0.05) };
    } else {
      closed = { left: left, values: top.values.map(value => value + base.h * 0.35) };
    }
    let bottom = Math.max(...Array.from(closed.values)) + 2 * this.unit;
    return { left: left, right: left + width, top: top, closed: closed, bottom: bottom };
  }

  // 瞳を動かせる範囲を、目の形から決める
  private makeLooks() {
    let shapes: { [side: string]: EyeShape } = {};
    for (let side of ['L', 'R']) {
      let find = (role: PuppetRole) => this.layers.findIndex(layer => !layer.hidden && layer.role === role && layer.side === side);
      let white = find('eyeWhite'), iris = find('iris');
      if (white < 0 || iris < 0) continue;
      let irisPicture = pixels(this.images[iris]), whitePicture = pixels(this.images[white]), seen = pixels(visiblePicture(this.pictures, white));
      if (!irisPicture || !whitePicture || !seen) continue;
      let layer = this.layers[white];
      shapes[side] = inspectEye(opaqueBox(seen, layer), this.layers[iris], irisPicture, whitePicture, layer);
    }
    let sides = Object.keys(shapes), list = sides.map(side => shapes[side]);
    sides.forEach((side, index) => {
      let shape = shapes[side], pupil: Look['pupil'] = {};
      for (let layer of this.layers) if (layer.role === 'pupil' && layer.side === side) pupil[layer.name] = layer;
      this.looks[side] = {
        shape: shape, range: gazeTravel(list, index, [7 * this.unit, 4 * this.unit]), pupil: pupil,
        x: shape.iris.x + shape.iris.w / 2, y: shape.iris.y + shape.iris.h / 2, radius: Math.max(shape.white.w * 0.55, shape.iris.w * 0.6),
      };
    });
  }

  // 研究用: 目ごとの移動量と、切れた虹彩・塗られていない白目の有無
  get gazeInfo(): { side: string, range: Travel, shape: EyeShape }[] {
    return Object.keys(this.looks).map(side => ({ side: side, range: this.looks[side].range, shape: this.looks[side].shape }));
  }

  // 瞳の部品(虹彩・瞳孔・ハイライト)の、顔の向きを掛ける前の動き
  private lookWarp(layer: PuppetLayer, m: Parameters): Warp {
    let tune = this.study, look = this.looks[layer.side], role = layer.role;
    let gx = m.gazeX * 7 * this.unit * tune.gazeX, gy = m.gazeY * 4 * this.unit * tune.gazeY;
    if (look && tune.gazeAuto) {
      gx = m.gazeX * (m.gazeX < 0 ? look.range.left : look.range.right) * tune.gazeX;
      gy = m.gazeY * (m.gazeY < 0 ? look.range.up : look.range.down) * tune.gazeY;
    }
    if (role === 'eyeHighlight') {
      gx *= tune.highlightFollow;
      gy *= tune.highlightFollow;
      let grow = 1 + Math.max(0, m.light) * 0.35 * tune.pupilExpression;
      if (look) { gx += tune.highlightX * look.shape.iris.w / 2; gy += tune.highlightY * look.shape.iris.h / 2; }
      let cx = layer.x + layer.w / 2, cy = layer.y + layer.h / 2;
      return (x, y, out) => { out[0] = cx + (x - cx) * grow + gx; out[1] = cy + (y - cy) * grow + gy; };
    }
    let scale = [1, 1], cx = layer.x + layer.w / 2, cy = layer.y + layer.h / 2;
    if (role === 'pupil') {
      gx *= tune.pupilFollow;
      gy *= tune.pupilFollow;
      scale = pupilScale(tune.pupilSize + m.pupil * tune.pupilExpression, layer.w, layer.h);
    }
    if (!look) return (x, y, out) => { out[0] = cx + (x - cx) * scale[0] + gx; out[1] = cy + (y - cy) * scale[1] + gy; };
    // 瞳孔も虹彩と同じ球にのせるので、向きを変えても模様とずれない
    return (x, y, out) => {
      let dx = x - look.x, dy = y - look.y;
      if (scale[0] !== 1) { dx = cx + (x - cx) * scale[0] - look.x; dy = cy + (y - cy) * scale[1] - look.y; }
      out[0] = look.x + rollEye(dx, gx, look.radius, tune.eyeSphere);
      out[1] = look.y + rollEye(dy, gy, look.radius, tune.eyeSphere);
    };
  }

  // 白目を「まぶたより下」だけ描き、その形で虹彩・瞳孔・ハイライトを切り抜く
  private drawEye(gl: PuppetGL, side: PuppetSide, m: Parameters, view: PuppetView) {
    let eye = this.eyes[side];
    let open = side === 'L' ? m.openL : m.openR;
    if (open <= 0.04) return;
    let parts = this.parts.filter(part => EYE.has(part.layer.role) && part.layer.side === side);
    let white = parts.filter(part => part.layer.role === 'eyeWhite');
    let look = (part: Part) => {
      let move = this.lookWarp(part.layer, m), window = part.window, role = part.layer.role;
      if (window) {
        // マスク(目の開口部)は、瞳と一緒には動かさない。動いた先の位置で、マスクを見る
        let at = this.eyeAt.get(part.layer), base = part.mesh.base, spot = [0, 0];
        if (!at || at.length !== base.length) this.eyeAt.set(part.layer, at = new Float32Array(base.length));
        for (let i = 0; i < base.length; i += 2) {
          move(base[i], base[i + 1], spot);
          at[i] = spot[0];
          at[i + 1] = spot[1];
        }
        window = { ...window, at: at };
      }
      let strength = role === 'eyeHighlight' ? this.study.highlightOpacity * (1 + Math.min(0, m.light) * 0.8 * Math.min(1, this.study.pupilExpression)) : 1;
      this.paint(gl, part, (x, y, out) => { move(x, y, out); this.warp(out[0], out[1], role, m, view, out, part.layer); }, part.layer.blend, window, strength);
    };
    let iris = this.toonIris && parts.find(part => part.layer.role === 'iris')?.layer;
    let drawIris = () => { if (iris) this.paintToon(gl, this.toonIris, m, view, side, this.lookWarp(iris, m)); };
    if (!white.length) {
      for (let part of parts) look(part);
      drawIris();
      return;
    }
    let narrow = side === 'R' ? m.narrowR : m.narrowL;
    let arc = side === 'R' ? m.arcR : m.arcL;
    let lid = this.strip('lid' + side, eye.left - 2, eye.right + 2, x => {
      let top = at(eye.top, x);
      let t = Math.min(1, Math.max(0, (x - eye.left) / Math.max(1, eye.right - eye.left)));
      let crescent = arc * Math.sin(t * Math.PI) * (at(eye.closed, x) - top) * 0.55 * (1 - open);
      let edge = (1 <= open ? top - 4 * this.unit : top + (at(eye.closed, x) - top) * (1 - open)) - crescent;
      // 細めでは下まぶたを持ち上げて白目を隠す。驚き(負)では少し広げる
      let bottom = eye.bottom + 20 * this.unit - Math.max(0, narrow) * (eye.bottom - top) * 0.55
        + Math.min(0, narrow) * 4 * this.unit;
      return [edge, Math.max(edge, bottom)];
    }, 'eyeWhite', m, view, side);
    gl.mask(MASK_LID, 0, () => gl.draw(lid, this.fill, 'normal'));
    for (let part of white) {
      let warp: Warp = (x, y, out) => this.warp(x, y, 'eyeWhite', m, view, out, null, side);
      gl.clipped(MASK_LID, () => this.paint(gl, part, warp));
      gl.mask(MASK_EYE, MASK_LID, () => gl.draw(part.mesh, part.texture, 'normal', 1, 0.5, part.window));
    }
    for (let part of parts) {
      let role = part.layer.role;
      // PSD のマスクがあれば、滑らかな縁のそちらで切り抜く。無ければ白目の形で切り抜く
      if (role !== 'eyeWhite') gl.clipped(part.window ? MASK_LID : MASK_EYE, () => look(part));
    }
    if (iris) gl.clipped(MASK_EYE, drawIris);
    gl.clearMasks();
  }

  // ---- 口 ----

  private makeMouth(): Mouth {
    let upperIndex = this.layers.findIndex(layer => layer.role === 'lipUpper');
    let lowerIndex = this.layers.findIndex(layer => layer.role === 'lipLower');
    let main = 0 <= upperIndex ? upperIndex : lowerIndex;
    if (main < 0) return null;
    let left = this.layers[main].x;
    let width = this.layers[main].w;
    let upper = this.profile(main, left, width, 'middle');
    let lower = 0 <= lowerIndex && lowerIndex !== main ? this.profile(lowerIndex, left, width, 'middle') : upper;
    let inside = this.layers.findIndex(layer => layer.role === 'mouthInside');
    return { left: left, width: width, upper: upper, lower: lower, color: 0 <= inside ? averageColor(this.images[inside]) : '#7a2e36' };
  }

  // 口が開く量。口の端は動かさず、中央ほど大きく下げる。「う」「お」は開く幅を内側に寄せる
  private drop(x: number, m: Parameters): number {
    let mouth = this.mouth;
    let span = Math.min(1, Math.max(0.6, m.wide));
    let t = ((x - mouth.left) / mouth.width - 0.5) * 2 / span;
    if (1 <= Math.abs(t)) return 0;
    return m.mouth * 24 * this.unit * Math.pow(1 - t * t, 1 === m.wide ? 0.75 : 0.55);
  }

  // 口の中は、上唇の線と下げた下唇の線にはさまれた形で切り抜く
  private drawMouthInside(gl: PuppetGL, m: Parameters, view: PuppetView) {
    if (m.mouth <= 0.04) return;
    let u = this.unit, mouth = this.mouth;
    let open = m.mouth * 24 * u;
    let top = Math.min(...Array.from(mouth.upper.values));
    let height = Math.max(...Array.from(mouth.upper.values)) - top + open + 4 * u;
    let shape = this.strip('mouth', mouth.left, mouth.left + mouth.width, x => {
      let line = at(mouth.upper, x);
      let gap = Math.min(4 * u, Math.max(0, at(mouth.lower, x) - line));
      return [line, line + gap + this.drop(x, m)];
    }, 'lipUpper', m, view);
    gl.mask(MASK_MOUTH, 0, () => gl.draw(shape, this.fill, 'normal'));
    gl.clipped(MASK_MOUTH, () => {
      gl.draw(shape, this.fill, 'normal');
      for (let part of this.parts) {
        let role = part.layer.role;
        if (!MOUTH.has(role)) continue;
        let shift = role === 'teethUpper' ? 6 * u : role === 'teethLower' ? open : open * 0.6;
        this.paint(gl, part, (x, y, out) => {
          if (role === 'mouthInside') {
            // 開いた形いっぱいに広げる
            x = mouth.left + (x - part.layer.x) / part.layer.w * mouth.width;
            y = top + (y - part.layer.y) / part.layer.h * height;
          } else {
            y += shift;
          }
          this.warp(x, y, role, m, view, out);
        }, part.layer.blend, null); // 中身は口の形で切り抜くので、PSD のクリッピングは使わない
      }
    });
    gl.clearMasks();
  }

  // ---- 下準備 ----

  // 上下の線にはさまれた帯の形(切り抜き用)
  private strip(key: string, left: number, right: number, edges: (x: number) => number[],
    role: PuppetRole, m: Parameters, view: PuppetView, side: string = null): Mesh {
    let mesh = this.shapes[key];
    if (!mesh) mesh = this.shapes[key] = new Mesh(0, 0, 1, 1, STRIP, 1);
    let out = [0, 0];
    for (let column = 0; column <= STRIP; column++) {
      let x = left + (right - left) * column / STRIP;
      let [top, bottom] = edges(x);
      for (let row = 0; row < 2; row++) {
        let i = (row * (STRIP + 1) + column) * 2;
        this.warp(x, row ? Math.max(top, bottom) : top, role, m, view, out, null, side);
        mesh.moved[i] = out[0];
        mesh.moved[i + 1] = out[1];
      }
    }
    return mesh;
  }

  // 絵の列ごとの高さ。top は上端、bottom は下端、middle は濃さの中心。絵のない列は隣の値でつなぐ
  private profile(index: number, left: number, width: number, kind: 'top' | 'bottom' | 'middle'): Line {
    let layer = this.layers[index];
    let data = pixels(visiblePicture(this.pictures, index));
    let values = new Float32Array(width).fill(NaN);
    for (let column = 0; column < width; column++) {
      let x = left + column - layer.x;
      if (!data || x < 0 || data.width <= x) continue;
      let sum = 0, weight = 0, first = -1, last = -1;
      for (let y = 0; y < data.height; y++) {
        let alpha = data.data[(y * data.width + x) * 4 + 3];
        if (alpha < 32) continue;
        if (first < 0) first = y;
        last = y;
        sum += y * alpha;
        weight += alpha;
      }
      if (weight) values[column] = layer.y + (kind === 'top' ? first : kind === 'bottom' ? last : sum / weight);
    }
    let previous = values.find(value => !isNaN(value)) ?? layer.y + layer.h / 2;
    for (let column = 0; column < width; column++) {
      if (isNaN(values[column])) values[column] = previous;
      else previous = values[column];
    }
    // ぎざぎざを均す
    let radius = Math.max(1, Math.round(width * 0.03));
    let smoothed = values.map((_, i) => {
      let total = 0, count = 0;
      for (let j = Math.max(0, i - radius); j <= Math.min(width - 1, i + radius); j++, count++) total += values[j];
      return total / count;
    });
    return { left: left, values: smoothed };
  }

  // 絵を WebGL に入れ、網目を作る
  private upload(gl: PuppetGL) {
    this.mix?.textures.clear();
    this.shadeArt.clear();
    this.jawMasks.clear();
    this.shadeRamp = null;
    this.toonParts.clear();
    this.toonIndex = -1;
    this.layers.forEach((layer, index) => {
      if (!layer.hidden && (layer.role === 'face' || layer.role === 'blush' || PATCH[layer.role] && layer.role !== 'brow')) this.toonIndex = index;
    });
    for (let side of this.sides) side.texture = null; // 文脈が作り直されたら、使うときに入れ直す
    this.parts = this.layers.map((layer, index) => {
      let cell = (ON_FACE.has(layer.role) ? 9 : layer.role === 'body' || layer.role === 'neck' ? BODY_CELL : 14) * this.unit; // 体・首は、ゆるやかに曲がるだけなので粗く分ける(回転中の描画を軽くする) // 顔の面は、丸みが滑らかに出るよう細かく分ける
      let columns = Math.min(40, Math.max(4, Math.round(layer.w / cell)));
      let rows = Math.min(40, Math.max(4, Math.round(layer.h / cell)));
      // 瞳は開口部の中を大きく動くので、目の幅と同じだけ外まで、マスクを持っておく
      let margin = EYE.has(layer.role) ? Math.max(10 * this.unit, this.eyes[layer.side] ? this.eyes[layer.side].right - this.eyes[layer.side].left : 0) : 10 * this.unit;
      let window = layerWindow(this.pictures, index, margin);
      return {
        layer: layer, mesh: new Mesh(layer.x, layer.y, layer.w, layer.h, columns, rows), texture: gl.texture(this.images[index]),
        window: window && { texture: gl.texture(window.canvas), x: window.x, y: window.y, w: window.canvas.width, h: window.canvas.height },
      };
    });
    let cast = this.makeChinCast();
    this.cast = cast && { layer: null, mesh: new Mesh(cast.x, cast.y, cast.canvas.width, cast.canvas.height, 12, 12), texture: gl.texture(cast.canvas) };
    let shadow = this.makeChinShadow();
    this.shadow = shadow && {
      layer: null, mesh: new Mesh(shadow.x, shadow.y, shadow.canvas.width, shadow.canvas.height, 8, 8), texture: gl.texture(shadow.canvas),
    };
    let fill = document.createElement('canvas');
    fill.width = fill.height = 4;
    let context = fill.getContext('2d');
    context.fillStyle = this.mouth?.color || '#000';
    context.fillRect(0, 0, 4, 4);
    this.fill = gl.texture(fill);
    this.generation = gl.generation;
  }

  // GPU の絵だけを手放す(元の絵は残す)
  release() {
    let gl = PuppetGL.instance;
    if (this.generation !== gl.generation || !gl.gl) return;
    for (let part of this.parts) {
      gl.gl.deleteTexture(part.texture);
      if (part.window) gl.gl.deleteTexture(part.window.texture);
    }
    if (this.shadow) gl.gl.deleteTexture(this.shadow.texture);
    if (this.cast) gl.gl.deleteTexture(this.cast.texture);
    for (let art of this.shadeArt.values()) { gl.gl.deleteTexture(art.dark); gl.gl.deleteTexture(art.light); }
    this.shadeArt.clear();
    for (let mask of this.jawMasks.values()) for (let window of [mask.core, mask.left, mask.right, mask.keep]) gl.gl.deleteTexture(window.texture);
    this.jawMasks.clear();
    this.freeRamp(gl);
    for (let part of this.toonParts.values()) gl.gl.deleteTexture(part.texture);
    this.toonParts.clear();
    for (let [key, texture] of this.mix?.textures || []) if (key.name === ORIGINAL_KEY) gl.gl.deleteTexture(texture);
    this.mix?.textures.clear();
    for (let side of this.sides) if (side.texture) { gl.gl.deleteTexture(side.texture); side.texture = null; }
    gl.gl.deleteTexture(this.fill);
    this.parts = [];
    this.generation = 0;
  }

  // 顔の形を少し下にずらしてぼかした影の絵(首の形では切り抜かない。描くときに、首の形の型で切る)
  private makeChinCast(): { canvas: HTMLCanvasElement, x: number, y: number } {
    let faceIndex = this.layers.findIndex(layer => layer.role === 'face');
    if (faceIndex < 0) return null;
    let face = this.layers[faceIndex], drop = face.h * 0.035, soft = face.h * 0.05, margin = face.h * 0.16;
    let canvas = document.createElement('canvas');
    canvas.width = Math.ceil(face.w);
    canvas.height = Math.ceil(face.h + margin);
    let context = canvas.getContext('2d');
    let small = document.createElement('canvas'), ratio = Math.min(1, 4 / Math.max(1, soft));
    small.width = Math.max(1, Math.ceil(canvas.width * ratio));
    small.height = Math.max(1, Math.ceil(canvas.height * ratio));
    let smallContext = small.getContext('2d');
    smallContext.imageSmoothingQuality = 'high';
    smallContext.drawImage(this.images[faceIndex], 0, drop * ratio, face.w * ratio, face.h * ratio);
    smallContext.globalCompositeOperation = 'source-in';
    smallContext.fillStyle = 'rgb(196, 128, 124)';
    smallContext.fillRect(0, 0, small.width, small.height);
    context.imageSmoothingQuality = 'high';
    let drawn = this.layers.some(layer => layer.role === 'neck' && layer.blend === 'multiply');
    context.globalAlpha = drawn ? 0.35 : 0.75;
    context.drawImage(small, 0, 0, small.width, small.height, 0, 0, canvas.width, canvas.height);
    return { canvas: canvas, x: face.x, y: face.y };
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
}

// 絵の画素を読む(読めなければ null)
function pixels(image: ImageBitmap | HTMLCanvasElement): ImageData {
  if (!image || !image.width || !image.height) return null;
  let canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  let context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

// 絵の、行ごとの左右の端(置き場所 box を足した座標)。絵の無い行は NaN
function edgesOf(image: ImageBitmap, box: { x: number }): { left: number[], right: number[] } {
  let data = pixels(image);
  if (!data) return null;
  let left: number[] = [], right: number[] = [];
  for (let y = 0; y < data.height; y++) {
    let first = NaN, last = NaN;
    for (let x = 0; x < data.width; x++) {
      if (data.data[(y * data.width + x) * 4 + 3] < 128) continue;
      if (isNaN(first)) first = x;
      last = x;
    }
    left.push(box.x + first);
    right.push(box.x + last);
  }
  return { left: left, right: right };
}

// 絵の、不透明な範囲(置き場所 at を足した座標)
function opaqueBox(data: ImageData, at: { x: number, y: number }): Box {
  let left = data.width, right = -1, top = data.height, bottom = -1;
  for (let y = 0; y < data.height; y++) {
    for (let x = 0; x < data.width; x++) {
      if (data.data[(y * data.width + x) * 4 + 3] < 128) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  return right < left ? { x: at.x, y: at.y, w: data.width, h: data.height } : { x: at.x + left, y: at.y + top, w: right - left + 1, h: bottom - top + 1 };
}

function averageColor(image: ImageBitmap): string {
  let data = pixels(image);
  let sum = [0, 0, 0], weight = 0;
  for (let i = 0; data && i < data.data.length; i += 4) {
    let alpha = data.data[i + 3];
    for (let c = 0; c < 3; c++) sum[c] += data.data[i + c] * alpha;
    weight += alpha;
  }
  return weight ? `rgb(${sum.map(value => Math.round(value / weight)).join(', ')})` : '#7a2e36';
}

function at(line: Line, x: number): number {
  return line.values[Math.min(line.values.length - 1, Math.max(0, Math.round(x - line.left)))];
}

// 名前から、風の揺れの位相(0〜2π)を決める。同じ名前なら毎回同じ
function phaseOf(name: string): number {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 16777619);
  return ((hash >>> 0) % 1000) / 1000 * Math.PI * 2;
}

// 0〜1 の範囲に収めて、端をなめらかにする
function smooth(t: number): number {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

// 頭の動き(yaw/pitch/roll)にどれだけ追随するか。顎(pivotY)より上は 1(頭と一体)、
// 下は役割ごとに弱める。首は首の下端(neckBottomY)で 0 になり体に残る。
// 肩にかかる髪は完全には止めず、少しだけ付いてくる程度に残す(止めると頭と切り離れて見える)
export function headFollow(role: PuppetRole, y: number, pivotY: number, neckBottomY: number): number {
  if (role === 'body') return 0;
  let t = smooth((y - pivotY) / Math.max(1, neckBottomY - pivotY)); // 顎で 0、首の下端以下で 1
  switch (role) {
    case 'neck': return Math.pow(1 - t, 1.35);
    case 'hairBack': return 1 - 0.65 * t;
    case 'hairSide': return 1 - 0.55 * t;
    case 'ear': return 1 - 0.25 * t;
    case 'face': return 1 - 0.15 * t;
    default: return 1;
  }
}

interface Parameters {
  openL: number; openR: number; // 向かって左 / 右の目の開き 0〜1
  mouth: number; wide: number; jaw: number;
  mouthOpen: number; mouthWide: number; // 表情が足す、口の開きと幅
  browUp: number; browAngle: number;
  corner: number; cheek: number;
  peak: number; wave: number; side: number; // への字・困り口・片側の口角
  narrowL: number; narrowR: number; arcL: number; arcR: number;
  gazeX: number; gazeY: number;
  pupil: number; light: number;
  yaw: number; pitch: number; roll: number;
}

// FaceMotion の左右は本人から見た側。本人の右目は、向かって左に見える
function toParameters(motion: FaceMotion, shape: ExpressionShape = emptyShape()): Parameters {
  let e = (name: string) => motion?.expressions?.[name] || 0;
  let clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value || 0));
  let mouth = clamp(e('aa') + e('oh') * 0.8 + e('ee') * 0.5 + e('ou') * 0.35 + e('ih') * 0.25 + shape.mouthOpen);
  return {
    openL: (1 - clamp(motion?.blinkRight)) * (1 - shape.closeL),
    openR: (1 - clamp(motion?.blinkLeft)) * (1 - shape.closeR),
    mouth: mouth, jaw: mouth, mouthOpen: shape.mouthOpen, mouthWide: shape.mouthWide,
    wide: 1 + (e('ee') + e('ih')) * 0.15 - (e('ou') + e('oh')) * 0.25 + shape.mouthWide,
    browUp: clamp(e('brow_surprised') - e('brow_angry') * 0.8 + e('brow_sad') * 0.3 + shape.browUp, -1, 1),
    browAngle: shape.browAngle,
    corner: shape.corner, peak: shape.peak, wave: shape.wave, side: shape.side, cheek: shape.cheek, pupil: shape.pupil, light: shape.light,
    narrowL: shape.narrowL, narrowR: shape.narrowR, arcL: shape.arcL, arcR: shape.arcR,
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
