// 2Dの顔(パーツ分けした立ち絵)の独自形式 .p2d。three.js を使わない。
//
// ファイルの並び: "P2D1" / ヘッダーの長さ(uint32, little endian) / ヘッダー(UTF-8 の JSON) / 画像を順に連結
// 画像はレイヤーごとに、不透明な範囲だけを切り出した PNG か WebP。位置はヘッダーの x, y(キャンバス上の左上)。
// レイヤーは PSD と同じく、奥から手前の順に並べる。

import { PuppetDepthProfile } from './puppet-depth';
import { ShapeKeyData } from './puppet-shape';
import { KeyformData } from './puppet-keyform';
import { BodyTurnData } from './puppet-bodyturn';
import { MouthHint } from './puppet-mouth';
import { PuppetTuning } from './puppet-tuning';
import { PuppetViewMaterial } from './puppet-view';

export const PUPPET_MAGIC = 'P2D1';
export const PUPPET_VERSION = 1;

// 動かし方を決める役割。PSD のレイヤー名から判定する(roleOf)。L / R は「向かって左 / 右」
export type PuppetRole =
  | 'face' | 'ear' | 'blush' | 'nose' | 'neck'
  | 'eyeWhite' | 'iris' | 'pupil' | 'eyeHighlight' | 'lashUpper' | 'lashLower' | 'crease' | 'brow'
  | 'lipUpper' | 'lipLower' | 'teethUpper' | 'teethLower' | 'tongue' | 'mouthInside'
  | 'hairFront' | 'hairSide' | 'hairBack' | 'hairHighlight' | 'hairShadow' | 'hat'
  | 'mouthShape' | 'eyeShape' // 描き込み済みの口・目の差分(mouth__a、eye_R__closed など。普段は非表示)
  | 'body';

// 動かし方のグループ。頭だけを動かしたとき、HEAD は一緒に動き、NECK は上端だけ追い、BODY は動かない。
// 役割(意味)・描画順(並び)とは別に持ち、レイヤーごとに上書きできる
export type PuppetGroup = 'head' | 'neck' | 'body';

export const PUPPET_ROLES: PuppetRole[] = [
  'face', 'ear', 'blush', 'nose', 'neck', 'eyeWhite', 'iris', 'pupil', 'eyeHighlight', 'lashUpper', 'lashLower', 'crease', 'brow',
  'lipUpper', 'lipLower', 'teethUpper', 'teethLower', 'tongue', 'mouthInside', 'hairFront', 'hairSide', 'hairBack',
  'hairHighlight', 'hairShadow', 'hat', 'mouthShape', 'eyeShape', 'body',
];

export type PuppetSide = 'L' | 'R' | '';
export type PuppetSway = 'strand' | 'common' | 'none';
export type PuppetBlend = 'normal' | 'multiply' | 'add' | 'screen';

export interface PuppetLayer {
  name: string;
  role: PuppetRole;
  side: PuppetSide;
  blend: PuppetBlend;
  opacity: number; // 0〜1
  x: number;
  y: number;
  w: number;
  h: number;
  offset: number; // 画像の位置(画像の並びの先頭から)
  length: number;
  mime: string;
  // ここから下は省略できる(古い .p2d には無い)。省略時は役割と名前から決める
  hidden?: boolean;       // 普段は描かない(表情差分)。選ばれたときだけ描く
  group?: PuppetGroup;    // 可動グループ。省略時は defaultGroup(role)
  variantOf?: string;     // 差分の系統('mouth'、'eye_R' など)
  variant?: string;       // 差分の名前('a'、'closed' など)
  replaces?: string[];    // この差分を描くとき、描かないレイヤーの名前
  turn?: { direction: 'R' | 'L', degrees?: number, full?: boolean, above?: string, below?: string }; // 体を回した絵(名前が 〜__turn_R、〜__turn_R24 など)。degrees が無ければ、対応点の最初の段階
  depth?: { z: number, bulge: number }; // 奥行きの上書き
  root?: { x: number, y: number }; // 揺れの根元(絵の座標)。省略時はレイヤーの上端
  mask?: number;          // PSD のレイヤーマスク(header.masks の番号)。絵とは別に持ち、描くときに掛ける
  clip?: number;          // PSD のクリッピング先(header.layers の番号)。その絵の内側だけに描く
  follow?: number;        // 頭の動きへの追随率の上書き(0〜1)
  mouth?: MouthHint;      // 口の差分の形の指定(puppet-mouth.ts)。省略した項目は、絵から読み取る
  paint?: PuppetPaint;    // 塗った「頭と一緒に動く量」。無い所・塗っていない所は自動のまま
  bone?: PuppetBone;      // 節のある骨(長い髪向け)。あれば、毛束を 1 本の直線ではなく、節ごとに遅れて曲がる骨で揺らす
  sway?: PuppetSway;      // 髪の揺れ方。strand: 毛束として揺れる / common: 前髪全体の動きだけに付く(下地) / none: 揺れない。省略時は strand
  swing?: number;         // 毛束の揺れの強さの倍率(0〜2)。省略時は 1
}

// レイヤーマスク。画像の透明度がマスクの濃さ。範囲の外は outside(0 か 1)
export interface PuppetMask { x: number; y: number; w: number; h: number; outside: number; offset: number; length: number; mime: string; }

// 設定データ。役割ごとの奥行きや、向きの最大角を、コードを直さず差し替えられる(どれも省略可)
export interface PuppetConfig {
  relief?: number; // 顔の立体の強さ(1 が標準、0 で平ら)
  yaw?: number;    // 首を横に向ける最大の角度(度)
  pitch?: number;  // 上下の最大の角度(度)
  yawLimit?: number;   // 実際に動かす左右の範囲(度)。yaw は立体・補正・素材の基準なので、範囲だけを狭めるときはこちらを使う
  pitchLimit?: number; // 実際に動かす上下の範囲(度)
  chinShadow?: number; // 顎の下に自動で足す影の強さ(1 が標準、0 で無し)
  tuning?: Partial<PuppetTuning> & { legacy?: boolean }; // 瞳・髪・胴体などの動きの調整値(puppet-tuning.ts)
  depth?: { [role: string]: { z: number, bulge: number } };
  mouth?: { closed?: number, slight?: number, wide?: number, vowel?: number }; // 口差分を切り替える開きのしきい値
  eye?: { closed?: number, half?: number, smile?: number, halfOpen?: number }; // 目の差分(閉じ・半目・笑い目)を切り替えるしきい値。halfOpen は、まぶただけを描いた半目の絵の、目の開き(0〜1)
  lab?: PuppetLabSettings; // 試験ページで決めた、形状キー・髪・耳の変形の設定。無ければ従来の変形
  marks?: PuppetMarks;     // 試験ページで動かした目印の点(PSD の座標)。書いた点だけ、エンジンの自動の位置の代わりに使う
}

// 試験ページで決めた変形の設定(意味は puppet-renderer.ts の study)。読むときに範囲へ収める(labSettingsOf)
// 節のある骨。points は根元から毛先への節の位置(PSD の座標、上から下へ)。省略時は絵の中心線から自動で決める。
// stiff は硬さ(0 柔らかく遅れる 〜 1 硬い)。省略時は 0.5
// 頭と一緒に動く量の塗り。レイヤーの枠を cols×rows に分けた格子の点ごとの値(左上から横へ、(cols+1)×(rows+1) 個)。
// value: 頭と一緒に動く量(0 体に残る 〜 1 頭と一体)、amount: 塗りの効き(0 自動のまま 〜 1 塗った値)。間は直線で補う
export interface PuppetPaint {
  cols: number;
  rows: number;
  value: number[];
  amount: number[];
}

export interface PuppetBone {
  points?: [number, number][];
  joints?: number;  // 自動で決める節の区間の数(3〜12)。省略時は 4。points があれば、その並びをそのまま使う(数えたり作り直したりしない)
  stiff?: number;
  contact?: number; // 肩に乗る所の揺れにくさ(0 ふつう 〜 1 根元から肩に乗る所まではほとんど曲がらない)。省略時は 0
}

// 目印の点。どれも PSD のキャンバスの座標(px)
export interface PuppetMarks {
  jaw?: number;               // 顎の高さ。ここより下は、首を振っても頭と一緒に動きにくくなる
  neck?: number;              // 首の付け根(肩の線)の高さ。首と体の境目
  pivot?: [number, number];   // 首を傾ける中心
  ears?: { L?: [number, number][], R?: [number, number][] }; // 耳の付け根(上・下の 2 点)。形状キーで頭を動かすときに使う
}

export interface PuppetLabSettings {
  shapes?: boolean;
  hybrid?: boolean; // 固有の奥行き(header.depth)を土台に使う(E10)。shapes と一緒に使う
  shapeHair?: number;
  earMode?: number; earKeep?: number; earLeast?: number; earLock?: number; earDepth?: number; earFar?: number; earNear?: number;
  hairFollow?: boolean; hairWeights?: { root?: number, front?: number, side?: number, back?: number, shoulder?: number };
  hairEar?: boolean; hairStick?: number; hairFeature?: number; seams?: boolean; seamReach?: number; backDepth?: number;
}

export interface PuppetHeader {
  format: 'p2d';
  version: number;
  name: string;
  width: number;
  height: number;
  layers: PuppetLayer[];
  config?: PuppetConfig;
  masks?: PuppetMask[];
  keyforms?: KeyformData; // キャラクター固有の角度別の補正(puppet-keyform.ts)
  bodyTurn?: BodyTurnData; // 体を回した絵と正面の絵をつなぐ対応点(puppet-bodyturn.ts)
  views?: PuppetViewMaterial[]; // 視点別の描画素材(研究用。puppet-view.ts)
  shapes?: ShapeKeyData; // 多視点の形状キー(研究用。puppet-shape.ts)。無ければ従来のまま
  depth?: PuppetDepthProfile; // キャラクター固有の奥行き(研究用。puppet-depth.ts)。shapes と一緒に使う。無ければ使わない
}

export interface Puppet {
  header: PuppetHeader;
  images: ImageBitmap[]; // layers と同じ順
  masks?: ImageBitmap[]; // header.masks と同じ順
  views?: ImageBitmap[]; // header.views と同じ順
}

// 「hair_side_L_cheek_gold」のように、先頭の語が部位を表す名前。後ろの語(cheek・flip・cap など)は毛束の呼び名なので、先頭を優先する
const HAIR_WORDS: [PuppetRole, RegExp][] = [
  ['hairHighlight', /^(highlight|hl|ring|gloss)$/], ['hairShadow', /^shadow$/],
  ['hat', /^(ribbon|pin|hairpin|clip|band|accessory|ornament)$/],
  ['hairBack', /^(back|rear|nape)$/], ['hairSide', /^(side|sidelock|temple)$/],
];

function structuredRole(text: string): PuppetRole {
  let words = text.split('/').pop().toLowerCase().split(/[^a-z0-9]+/).filter(word => word);
  if (words[0] !== 'hair') return null;
  for (let [role, pattern] of HAIR_WORDS) if (words.some(word => pattern.test(word))) return role;
  return 'hairFront';
}

// 役割の判定。上から順に試し、最初に当てはまったものを使う。日本語の名前(Live2D-Parts-Splitter の名前を含む)と英語の名前を受け付ける
const RULES: [PuppetRole, RegExp][] = [
  ['eyeHighlight', /瞳ハイライト|目ハイライト|キャッチライト|eye.?h(igh)?l(ight)?|catch.?light|glint|sparkle/i],
  ['hairHighlight', /髪ハイライト|天使の輪|hair.?h(igh)?l(ight)?|angel.?ring/i],
  ['hairShadow', /前髪.*影|影.*前髪|髪.*影|影.*髪|sh(adow)?.?bang|hair.?shadow/i],
  ['pupil', /瞳孔|pupil/i],
  ['iris', /虹彩|瞳|(^|[^a-z]|eye)iris/i],
  ['eyeWhite', /白目|sclera|eye.?white/i],
  ['lashLower', /下まつ毛|下睫毛|涙袋|lash.?low|lower.?(eye.?)?lash/i],
  ['lashUpper', /上まつ毛|上睫毛|まつ毛|睫毛|アイライン|(^|[^a-z]|eye|upper)lash|eyeliner/i],
  ['crease', /二重|crease/i],
  ['brow', /眉|(^|[^a-z]|eye)brow(?!n)/i],
  ['teethLower', /下の歯|teeth.?low|lower.?teeth/i],
  ['teethUpper', /歯|teeth/i],
  ['tongue', /舌|tongue/i],
  ['mouthInside', /口内|口の中|mouth.?(in|cavity)/i],
  ['lipLower', /下唇|lip.?low|lower.?lip/i],
  ['lipUpper', /上唇|唇|(^|[^a-z]|upper)lip/i],
  ['blush', /頬|チーク|blush|(^|[^a-z])cheek/i],
  ['nose', /鼻|nose/i],
  ['ear', /耳|(^|[^a-z])ear/i],
  ['hat', /帽子|ベレー|頭飾り|サングラス|メガネ|眼鏡|ピアス|イヤリング|ヘッドホン|(^|[^a-z])(hat|cap)($|[^a-z])|beret|sunglasses|glasses|earring|headphone/i],
  ['hairBack', /後ろ髪|後髪|髪.*後|hair.?back|back.?hair/i],
  ['hairSide', /横髪|もみあげ|side.?(hair|lock)|temple|(^|[\/_\s])side($|[_\s])/i], // side_L_front のような名前も
  ['hairFront', /前髪|頭頂|アホ毛|ヘアピン|髪|bang|crown|ahoge|hair/i],
  ['neck', /首|顎|neck|(^|[^a-z])chin/i],
  ['face', /顔|輪郭|(^|[^a-z])(face|skin)/i],
];

// 衣装側(体)として扱う言葉。首元のガード・金具は、名前に「首」(neck)があっても体
const BODY_WORDS = /影.*首|首.*影|首元|リボン|ribbon|collar|襟|guard|hardware|fitting|ガード|金具|garment|衣装/i;

// 差分のレイヤー名。「系統__差分」(mouth__a、eye_R__closed)。フォルダ名は取り除いて見る
export function variantOf(name: string): { family: string, variant: string } {
  let base = name.normalize('NFKC').split('/').pop();
  let match = /^(.+?)__(.+)$/.exec(base);
  return match ? { family: match[1], variant: match[2] } : null;
}

export function roleOf(name: string): { role: PuppetRole, side: PuppetSide } {
  let text = name.normalize('NFKC').replace(/([a-z0-9])([A-Z])/g, '$1_$2'); // UpperLip のような名前も、語の境目で切る
  let variant = variantOf(text);
  if (variant) {
    if (/^(mark|漫符)$/i.test(variant.family)) return { role: 'hat', side: '' }; // 漫符(mark__toon_sweat)。頭に付いて動く
    if (/^(mouth|口)/i.test(variant.family)) return { role: 'mouthShape', side: '' };
    if (/^(eye|目)/i.test(variant.family)) return { role: 'eyeShape', side: sideOf(variant.family) };
  }
  let structured = structuredRole(text);
  if (structured) return { role: structured, side: sideOf(text) };
  let role: PuppetRole = 'body';
  // 首の影・首元のリボンは体として扱う
  if (!BODY_WORDS.test(text) || /顎|chin/i.test(text)) {
    for (let [candidate, pattern] of RULES) {
      if (pattern.test(text)) { role = candidate; break; }
    }
  }
  return { role: role, side: sideOf(text) };
}

// 前髪の下地(hair_front_base、hair_bang_under、hair_contact_fill_L など)。可視の毛束の奥に置き、毛束ごとには揺らさない
export function isHairBase(name: string): boolean {
  return /^hair_(front_base|bangs?_(under|base)|contact_fill)(_|$)/i.test(name.normalize('NFKC').split('/').pop());
}

// 役割から決まる可動グループ
export function defaultGroup(role: PuppetRole): PuppetGroup {
  return role === 'neck' ? 'neck' : role === 'body' ? 'body' : 'head';
}

function sideOf(text: string): PuppetSide {
  if (/向かって左|画面左|viewer.?s?.?left|(^|[_\-\s])L($|[_\-\s.])|_l$|left/i.test(text)) return 'L';
  if (/向かって右|画面右|viewer.?s?.?right|(^|[_\-\s])R($|[_\-\s.])|_r$|right/i.test(text)) return 'R';
  return '';
}

export function blendOf(mode: string): PuppetBlend {
  mode = (mode || '').toLowerCase();
  if (mode.includes('multiply')) return 'multiply';
  if (mode.includes('screen')) return 'screen';
  if (mode.includes('add') || mode.includes('dodge') || mode.includes('lighter')) return 'add';
  return 'normal';
}

// 1つのファイルにまとめる
export async function encodePuppet(header: Omit<PuppetHeader, 'format' | 'version'>, images: Blob[], masks: Blob[] = [], views: Blob[] = []): Promise<Blob> {
  let offset = 0;
  let place = <T>(item: T, image: Blob) => {
    let placed = { ...item, offset: offset, length: image.size, mime: image.type || 'image/png' };
    offset += image.size;
    return placed;
  };
  let layers = header.layers.map((layer, index) => place(layer, images[index]));
  let packed = masks.map((mask, index) => place(header.masks[index], mask)); // 古いエンジンは読み飛ばす
  let sides = views.map((view, index) => place(header.views[index], view));
  let json = new TextEncoder().encode(JSON.stringify({ ...header, format: 'p2d', version: PUPPET_VERSION, layers: layers, masks: packed.length ? packed : undefined, views: sides.length ? sides : undefined }));
  let head = new Uint8Array(8);
  head.set(new TextEncoder().encode(PUPPET_MAGIC), 0);
  new DataView(head.buffer).setUint32(4, json.byteLength, true);
  return new Blob([head, json, ...images, ...masks, ...views], { type: 'application/octet-stream' });
}

// 画像はそのままで、ヘッダーの設定だけを差し替えた .p2d を作る
export function replaceHeader(data: ArrayBuffer, patch: Partial<Pick<PuppetHeader, 'config' | 'keyforms' | 'shapes' | 'depth' | 'layers'>>): Blob {
  let { header, imageStart } = readPuppetHeader(data);
  let json = new TextEncoder().encode(JSON.stringify({ ...header, ...patch }));
  let head = new Uint8Array(8);
  head.set(new TextEncoder().encode(PUPPET_MAGIC), 0);
  new DataView(head.buffer).setUint32(4, json.byteLength, true);
  return new Blob([head, json, new Uint8Array(data, imageStart)], { type: 'application/octet-stream' });
}

export function isPuppetData(data: ArrayBuffer): boolean {
  return 8 <= data.byteLength && new TextDecoder().decode(new Uint8Array(data, 0, 4)) === PUPPET_MAGIC;
}

// 壊れた .p2d や、他人から受け取った .p2d で落ちないための上限(変換側は長辺2048px・数十レイヤー)
const MAX_HEADER_LENGTH = 1024 * 1024;
const MAX_CANVAS_SIDE = 8192;
const MAX_LAYERS = 512;
const IMAGE_MIMES = new Set(['image/png', 'image/webp']);

export function readPuppetHeader(data: ArrayBuffer): { header: PuppetHeader, imageStart: number } {
  if (!isPuppetData(data)) throw new Error('not a p2d file');
  let length = new DataView(data).getUint32(4, true);
  if (MAX_HEADER_LENGTH < length || data.byteLength < 8 + length) throw new Error('broken p2d header');
  let header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, length))) as PuppetHeader;
  if (header.format !== 'p2d' || PUPPET_VERSION < header.version || !Array.isArray(header.layers)
    || MAX_LAYERS < header.layers.length
    || !Number.isFinite(header.width) || !Number.isFinite(header.height)
    || !(0 < header.width) || !(0 < header.height)
    || MAX_CANVAS_SIDE < header.width || MAX_CANVAS_SIDE < header.height) {
    throw new Error('unsupported p2d header');
  }
  let imageBytes = data.byteLength - (8 + length);
  if (header.masks !== undefined && (!Array.isArray(header.masks) || MAX_LAYERS < header.masks.length)) throw new Error('broken p2d masks');
  if (header.views !== undefined && (!Array.isArray(header.views) || MAX_LAYERS < header.views.length)) throw new Error('broken p2d views');
  for (let layer of [...header.layers, ...(header.masks || []), ...(header.views || [])]) {
    if (!layer || !Number.isSafeInteger(layer.offset) || !Number.isSafeInteger(layer.length)
      || layer.offset < 0 || layer.length < 0 || imageBytes < layer.offset + layer.length
      || !IMAGE_MIMES.has(layer.mime)) {
      throw new Error('broken p2d layer');
    }
  }
  return { header: header, imageStart: 8 + length };
}

export async function decodePuppet(data: ArrayBuffer): Promise<Puppet> {
  let { header, imageStart } = readPuppetHeader(data);
  let read = (items: { offset: number, length: number, mime: string }[]) => Promise.all(items.map(item =>
    createImageBitmap(new Blob([new Uint8Array(data, imageStart + item.offset, item.length)], { type: item.mime }))));
  return { header: header, images: await read(header.layers), masks: await read(header.masks || []), views: await read(header.views || []) };
}
