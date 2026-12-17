// 2Dの顔(パーツ分けした立ち絵)の独自形式 .p2d。three.js を使わない。
//
// ファイルの並び: "P2D1" / ヘッダーの長さ(uint32, little endian) / ヘッダー(UTF-8 の JSON) / 画像を順に連結
// 画像はレイヤーごとに、不透明な範囲だけを切り出した PNG か WebP。位置はヘッダーの x, y(キャンバス上の左上)。
// レイヤーは PSD と同じく、奥から手前の順に並べる。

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
  depth?: { z: number, bulge: number }; // 奥行きの上書き
  root?: { x: number, y: number }; // 揺れの根元(絵の座標)。省略時はレイヤーの上端
  follow?: number;        // 頭の動きへの追随率の上書き(0〜1)
}

// 設定データ。役割ごとの奥行きや、向きの最大角を、コードを直さず差し替えられる(どれも省略可)
export interface PuppetConfig {
  relief?: number; // 顔の立体の強さ(1 が標準、0 で平ら)
  yaw?: number;    // 首を横に向ける最大の角度(度)
  pitch?: number;  // 上下の最大の角度(度)
  depth?: { [role: string]: { z: number, bulge: number } };
  mouth?: { closed?: number, slight?: number, wide?: number, vowel?: number }; // 口差分を切り替える開きのしきい値
  eye?: { closed?: number, half?: number, smile?: number }; // 目の差分(閉じ・半目・笑い目)を切り替えるしきい値
}

export interface PuppetHeader {
  format: 'p2d';
  version: number;
  name: string;
  width: number;
  height: number;
  layers: PuppetLayer[];
  config?: PuppetConfig;
}

export interface Puppet {
  header: PuppetHeader;
  images: ImageBitmap[]; // layers と同じ順
}

// 役割の判定。上から順に試し、最初に当てはまったものを使う。日本語の名前(Live2D-Parts-Splitter の名前を含む)と英語の名前を受け付ける
const RULES: [PuppetRole, RegExp][] = [
  ['eyeHighlight', /瞳ハイライト|目ハイライト|キャッチライト|eye.?h(igh)?l(ight)?|catch.?light|glint|sparkle/i],
  ['hairHighlight', /髪ハイライト|天使の輪|hair.?h(igh)?l(ight)?|angel.?ring/i],
  ['hairShadow', /前髪.*影|影.*前髪|髪.*影|影.*髪|sh(adow)?.?bang|hair.?shadow/i],
  ['pupil', /瞳孔|pupil/i],
  ['iris', /虹彩|瞳|iris/i],
  ['eyeWhite', /白目|sclera|eye.?white/i],
  ['lashLower', /下まつ毛|下睫毛|涙袋|lash.?low|lower.?lash/i],
  ['lashUpper', /上まつ毛|上睫毛|まつ毛|睫毛|アイライン|lash|eyeliner/i],
  ['crease', /二重|crease/i],
  ['brow', /眉|brow/i],
  ['teethLower', /下の歯|teeth.?low|lower.?teeth/i],
  ['teethUpper', /歯|teeth/i],
  ['tongue', /舌|tongue/i],
  ['mouthInside', /口内|口の中|mouth.?(in|cavity)/i],
  ['lipLower', /下唇|lip.?low|lower.?lip/i],
  ['lipUpper', /上唇|唇|lip/i],
  ['blush', /頬|チーク|blush|cheek/i],
  ['nose', /鼻|nose/i],
  ['ear', /耳|ear/i],
  ['hat', /帽子|ベレー|頭飾り|サングラス|メガネ|眼鏡|ピアス|イヤリング|ヘッドホン|hat|beret|cap\b|sunglasses|glasses|earring|headphone/i],
  ['hairBack', /後ろ髪|後髪|髪.*後|hair.?back|back.?hair/i],
  ['hairSide', /横髪|もみあげ|side.?(hair|lock)|temple|(^|[\/_\s])side($|[_\s])/i], // side_L_front のような名前も
  ['hairFront', /前髪|頭頂|アホ毛|ヘアピン|髪|bang|crown|ahoge|hair/i],
  ['neck', /首|顎|neck|chin/i],
  ['face', /顔|輪郭|face|skin/i],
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
  let text = name.normalize('NFKC');
  let variant = variantOf(text);
  if (variant) {
    if (/^(mouth|口)/i.test(variant.family)) return { role: 'mouthShape', side: '' };
    if (/^(eye|目)/i.test(variant.family)) return { role: 'eyeShape', side: sideOf(variant.family) };
  }
  let role: PuppetRole = 'body';
  // 首の影・首元のリボンは体として扱う
  if (!BODY_WORDS.test(text) || /顎|chin/i.test(text)) {
    for (let [candidate, pattern] of RULES) {
      if (pattern.test(text)) { role = candidate; break; }
    }
  }
  return { role: role, side: sideOf(text) };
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
export async function encodePuppet(header: Omit<PuppetHeader, 'format' | 'version'>, images: Blob[]): Promise<Blob> {
  let offset = 0;
  let layers = header.layers.map((layer, index) => {
    let item = { ...layer, offset: offset, length: images[index].size, mime: images[index].type || 'image/png' };
    offset += images[index].size;
    return item;
  });
  let json = new TextEncoder().encode(JSON.stringify({ ...header, format: 'p2d', version: PUPPET_VERSION, layers: layers }));
  let head = new Uint8Array(8);
  head.set(new TextEncoder().encode(PUPPET_MAGIC), 0);
  new DataView(head.buffer).setUint32(4, json.byteLength, true);
  return new Blob([head, json, ...images], { type: 'application/octet-stream' });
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
  for (let layer of header.layers) {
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
  let images = await Promise.all(header.layers.map(layer => {
    let blob = new Blob([new Uint8Array(data, imageStart + layer.offset, layer.length)], { type: layer.mime });
    return createImageBitmap(blob);
  }));
  return { header: header, images: images };
}
