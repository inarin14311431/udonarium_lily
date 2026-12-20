// 2Dの顔(.p2d)で選べる表情と、表情名から顔の形への変換(three.js を読み込まない部分)。
// VRM の表情名(happy / angry / blink_smile など)に合わせ、同じ選択・同期(faceExpression)をそのまま使う。
// 新しいレイヤーは要らない。今あるパーツの変形だけで表す(puppet-renderer.ts)。
import { ExpressionInfo, listExpressions } from './face-expression';
import { TOON_NAMES } from './puppet-toon';

// 2Dの顔で使える表情。照れ(shy)と眠い(sleepy)は 2Dの顔向けの追加
export const PUPPET_EXPRESSION_NAMES = [
  'happy', 'angry', 'sad', 'surprised', 'relaxed', 'shy', 'sleepy',
  'blink', 'blinkLeft', 'blinkRight', 'blink_smile', 'blink_smile_L', 'blink_smile_R', 'relaxed_eye',
  'brow_happy', 'brow_angry', 'brow_sad', 'brow_surprised',
  'happy_mouth', 'sad_mouth', 'surprised_mouth', 'frown_mouth', 'troubled_mouth', 'smirk_mouth_L', 'smirk_mouth_R',
  'pupil_big', 'pupil_small',
  'aa', 'ih', 'ou', 'ee', 'oh',
  ...TOON_NAMES, // 漫画風の目・口・漫符(puppet-toon.ts)
];

export function puppetExpressions(): ExpressionInfo[] {
  return listExpressions(PUPPET_EXPRESSION_NAMES.map(name => ({ expressionName: name, isBinary: false })));
}

// カメラから読み取る、手動の表情には無い値(face-tracking-map.ts)。左右は本人から見た側。ボタンには出さない
export const TRACKED_NAMES = ['track_smile_L', 'track_smile_R', 'track_frown', 'track_wide'];

// 表情が顔の形に与える量。無指定なら全部 0 で、従来の描画と変わらない
export interface ExpressionShape {
  corner: number;     // 口角。正で上がる(笑顔)、負で下がる。-1〜1
  peak: number;       // 閉じた口の山。正で真ん中がとがって上がる(への字)。0〜1
  wave: number;       // 閉じた口の波。正で向かって左が下がり右が上がる、うねった口(困り口)。-1〜1
  side: number;       // 片側の口角だけ上げる(ニヒルな笑み)。正で向かって右、負で向かって左の口角が上がる。-1〜1
  mouthOpen: number;  // 口の開きへの追加 0〜1
  mouthWide: number;  // 口の幅への追加。正で横に広い
  browUp: number;     // 眉の上下への追加。正で上がる。-1〜1
  browAngle: number;  // 眉の角度。正で内側が下がる(怒り)、負で内側が上がる(困り)。-1〜1
  narrowL: number;    // 向かって左の目の細め 0〜1(下まぶたが上がる)
  narrowR: number;
  arcL: number;       // 向かって左の目の三日月(にっこり)0〜1
  arcR: number;
  closeL: number;     // 向かって左の目を閉じる量 0〜1
  closeR: number;
  blush: number;      // 頬の赤みの強さ 0〜1
  cheek: number;      // 頬の持ち上がり 0〜1
  pupil: number;      // 瞳孔の大きさ。正で大きい、負で小さい。-1〜1
  light: number;      // 瞳の輝き。正でハイライトが大きい、負で薄い。-1〜1
}

export function emptyShape(): ExpressionShape {
  return {
    corner: 0, peak: 0, wave: 0, side: 0, mouthOpen: 0, mouthWide: 0, browUp: 0, browAngle: 0,
    narrowL: 0, narrowR: 0, arcL: 0, arcR: 0, closeL: 0, closeR: 0, blush: 0, cheek: 0, pupil: 0, light: 0,
  };
}

// 表情ごとの形。値は強さ 1 のときの量で、選んだ強さで割って重ねる
const SHAPES: { [name: string]: Partial<ExpressionShape> } = {
  happy: { corner: 0.8, mouthWide: 0.06, browUp: 0.25, browAngle: -0.2, narrowL: 0.25, narrowR: 0.25, arcL: 0.45, arcR: 0.45, blush: 0.25, cheek: 0.5, pupil: 0.3, light: 0.6 },
  angry: { corner: -0.5, mouthOpen: 0.08, browUp: -0.5, browAngle: 1, narrowL: 0.35, narrowR: 0.35, pupil: -0.4 },
  sad: { corner: -0.8, browUp: 0.15, browAngle: -1, narrowL: 0.2, narrowR: 0.2, pupil: 0.2, light: -0.3 },
  surprised: { mouthOpen: 0.45, mouthWide: -0.15, browUp: 1, narrowL: -0.5, narrowR: -0.5, pupil: -0.8, light: 0.2 },
  relaxed: { corner: 0.35, browUp: 0.1, narrowL: 0.45, narrowR: 0.45, arcL: 0.5, arcR: 0.5, cheek: 0.3, pupil: 0.2 },
  shy: { corner: 0.5, browUp: 0.1, browAngle: -0.4, narrowL: 0.4, narrowR: 0.4, arcL: 0.5, arcR: 0.5, blush: 1, cheek: 0.6, pupil: 0.5, light: 0.5 },
  sleepy: { corner: -0.15, browUp: -0.2, narrowL: 0.75, narrowR: 0.75, arcL: 0.15, arcR: 0.15, light: -0.6 },
  blink: { closeL: 1, closeR: 1 },
  // VRM と同じく本人の左右。画面では反対側に見える
  blinkLeft: { closeR: 1 },
  blinkRight: { closeL: 1 },
  blink_smile: { closeL: 1, closeR: 1, arcL: 1, arcR: 1, cheek: 0.6 },
  blink_smile_L: { closeR: 1, arcR: 1, cheek: 0.4 },
  blink_smile_R: { closeL: 1, arcL: 1, cheek: 0.4 },
  relaxed_eye: { narrowL: 0.6, narrowR: 0.6, arcL: 0.5, arcR: 0.5 },
  happy_eye: { narrowL: 0.25, narrowR: 0.25, arcL: 0.45, arcR: 0.45 },
  angry_eye: { narrowL: 0.35, narrowR: 0.35 },
  sad_eye: { narrowL: 0.2, narrowR: 0.2 },
  surprised_eye: { narrowL: -0.5, narrowR: -0.5 },
  brow_happy: { browUp: 0.5, browAngle: -0.3 },
  brow_angry: { browUp: -0.4, browAngle: 1 },
  brow_sad: { browUp: 0.2, browAngle: -1 },
  brow_surprised: { browUp: 1 },
  pupil_big: { pupil: 0.8, light: 0.4 },
  pupil_small: { pupil: -0.9 },
  happy_mouth: { corner: 1, mouthWide: 0.08 },
  sad_mouth: { corner: -1 },
  // への字・困り口は閉じた口のまま形だけ変える(2Dの顔向けの追加)
  frown_mouth: { corner: -1, peak: 1, mouthWide: -0.08 },
  troubled_mouth: { corner: -0.35, wave: 1, mouthWide: -0.1 },
  // 片側の口角だけ上げる。笑った弧の口でも差が見えるよう、両側の口角は少し下げておく。名前の左右は本人から見た側
  smirk_mouth_L: { corner: -0.45, side: 1 },
  smirk_mouth_R: { corner: -0.45, side: -1 },
  surprised_mouth: { mouthOpen: 0.5, mouthWide: -0.2 },
  aa: { mouthOpen: 1 },
  ih: { mouthOpen: 0.25, mouthWide: 0.15 },
  ou: { mouthOpen: 0.35, mouthWide: -0.25 },
  ee: { mouthOpen: 0.5, mouthWide: 0.15 },
  oh: { mouthOpen: 0.8, mouthWide: -0.25 },
};

// その名前の形があるか。カメラ併用時の部品分解で、形のない部品名(blink_smile_eye など)に化けないように使う
export function hasPuppetShape(name: string): boolean {
  return name in SHAPES || TOON_NAMES.includes(name) || TRACKED_NAMES.includes(name);
}

const LIMITS: { [key in keyof ExpressionShape]: [number, number] } = {
  corner: [-1, 1], peak: [0, 1], wave: [-1, 1], side: [-1, 1], mouthOpen: [0, 1], mouthWide: [-0.4, 0.4], browUp: [-1, 1], browAngle: [-1, 1],
  narrowL: [-0.6, 1], narrowR: [-0.6, 1], arcL: [0, 1], arcR: [0, 1],
  closeL: [0, 1], closeR: [0, 1], blush: [0, 1], cheek: [0, 1], pupil: [-1, 1], light: [-1, 1],
};

// 手動で選んだ表情と、カメラの表情(brow_* と母音)を重ねて形にする
export function expressionShape(
  manual: { [name: string]: number },
  tracked: { [name: string]: number } = {},
  cameraSmile = 0, // カメラの笑顔・への字・見開きを使う強さ
): ExpressionShape {
  let shape = emptyShape();
  let add = (name: string, weight: number) => {
    let part = SHAPES[name];
    if (!part || !Number.isFinite(weight) || weight <= 0) return;
    for (let key of Object.keys(part) as (keyof ExpressionShape)[]) shape[key] += part[key] * Math.min(1, weight);
  };
  for (let name of Object.keys(manual || {})) add(name, manual[name]);
  // カメラの眉・母音は、手動で眉を指定していないときだけ形にも使う(口の開きは描画側で別に足す)
  let manualBrow = Object.keys(manual || {}).some(name => /^brow_/i.test(name));
  for (let name of Object.keys(tracked || {})) {
    // 眉の上下は描画側でカメラの値から別に足すので、ここでは角度だけ取る
    if (/^brow_/i.test(name) && !manualBrow && SHAPES[name]) {
      let weight = tracked[name];
      if (Number.isFinite(weight)) shape.browAngle += (SHAPES[name].browAngle || 0) * Math.min(1, Math.max(0, weight));
    }
  }
  if (cameraSmile) addTracked(shape, manual || {}, tracked || {}, cameraSmile);
  for (let key of Object.keys(shape) as (keyof ExpressionShape)[]) {
    let [min, max] = LIMITS[key];
    shape[key] = Number.isFinite(shape[key]) ? Math.min(max, Math.max(min, shape[key])) : 0;
  }
  return shape;
}

// カメラの笑顔・への字・見開き。手動で口(目)の形を選んでいるときは、そちらを優先する
function addTracked(shape: ExpressionShape, manual: { [name: string]: number }, tracked: { [name: string]: number }, strength: number) {
  let value = (name: string) => Number.isFinite(tracked[name]) ? Math.min(1, Math.max(0, tracked[name])) * strength : 0;
  let chosen = Object.keys(manual).filter(name => 0 < manual[name]);
  let picks = (keys: (keyof ExpressionShape)[]) => chosen.some(name => keys.some(key => SHAPES[name]?.[key]));
  if (!picks(['corner', 'peak', 'wave', 'side']) && !chosen.some(name => /^toon_.*_mouth$/.test(name))) {
    let left = value('track_smile_L'), right = value('track_smile_R'), both = Math.min(left, right), frown = value('track_frown') * (1 - Math.min(1, both));
    shape.corner += both * 0.9 - frown * 0.8;
    shape.side += (left - right) * 0.9; // 本人の左の口角は、向かって右
    shape.mouthWide += both * 0.06;
    shape.cheek += both * 0.45;
    if (!picks(['narrowL', 'narrowR', 'closeL', 'closeR'])) {
      shape.narrowL += both * 0.2; shape.narrowR += both * 0.2;
      shape.arcL += both * 0.35; shape.arcR += both * 0.35;
    }
  }
  if (!picks(['narrowL', 'narrowR', 'closeL', 'closeR'])) {
    let wide = value('track_wide') * 0.5;
    shape.narrowL -= wide; shape.narrowR -= wide;
  }
}

// 黙って笑うと「い」の値も上がる。笑顔として使う分は、口の開きから除く
export function withoutSmile(expressions: { [name: string]: number }, cameraSmile: number): { [name: string]: number } {
  let smile = Math.max(expressions?.['track_smile_L'] || 0, expressions?.['track_smile_R'] || 0) * Math.min(1, cameraSmile);
  return 0 < smile && expressions['ih'] ? { ...expressions, ih: Math.max(0, expressions['ih'] - 0.5 * smile) } : expressions;
}

// 話している間の形。口の開きと閉じた口だけの形は声に任せ、口角と幅は keep の割合だけ残す
export function speakingShape(shape: ExpressionShape, speaking: number, keep: number): ExpressionShape {
  if (!(0 < speaking)) return shape;
  let open = 1 - Math.min(1, speaking), style = 1 - Math.min(1, speaking) * (1 - keep);
  return {
    ...shape, mouthOpen: shape.mouthOpen * open, peak: shape.peak * open, wave: shape.wave * open,
    corner: shape.corner * style, side: shape.side * style, mouthWide: shape.mouthWide * style,
  };
}

// 表情が変わるときの、部位ごとの速さ(秒)。order を上げるほど、目が先に、口と頬の赤みが後になる
const PACE: { [key in keyof ExpressionShape]?: number } = { browUp: -0.15, browAngle: -0.15, corner: 0.5, peak: 0.5, wave: 0.5, side: 0.5, mouthWide: 0.5, mouthOpen: 0.5, cheek: 0.9, blush: 3 };
export function shapePace(key: keyof ExpressionShape, order: number): number {
  return 0.09 * (1 + order * (PACE[key] ?? -0.4));
}
