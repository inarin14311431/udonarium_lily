// 2Dの顔の動きの調整値(純粋なデータ)。manifest.json の config.tuning か、試験ページの JSON で差し替えられる。
//
//   "config": { "tuning": { "gazeX": 1.2, "highlightFollow": 0.7 } }        ← manifest。書いた項目だけが変わる
//   { "format": "p2d-tuning", "version": 1, "values": { "gazeX": 1.2 } }    ← 試験ページで保存・読み込みする JSON
//
// "legacy": true と書くと、瞳・髪・胴体の動きを、調整値を入れる前(E5)と同じにする。ほかの項目は、その上に重ねる。
import { PuppetConfig } from './puppet-format';

export interface PuppetTuning {
  yawLimit: number;        // 首を動かす範囲(度)
  pitchLimit: number;
  limitKnee: number;       // 範囲のこの割合までは入力のまま動かし、そこから先をゆるやかに止める(0〜0.95)
  chinShadow: number;      // 顎の下に足す影(0〜1)
  bodyBreath: number;      // 胴体・衣装の呼吸(0 で固定、1 で以前と同じ)
  headBreath: number;      // 頭の呼吸の上下(0〜1)

  gazeAuto: number;        // 1: 目の形から視線の移動量を決める。0: 顔の幅だけで決める(以前の方式)
  gazeX: number;           // 移動量に掛ける倍率
  gazeY: number;
  eyeSphere: number;       // 眼球の丸みに沿った虹彩の変形(0 で平行移動だけ)
  pupilSize: number;       // 瞳孔の大きさ(-1: 小さい 〜 1: 大きい)
  pupilExpression: number; // 表情と瞳孔・ハイライトの連動の強さ
  pupilFollow: number;     // 虹彩に対する瞳孔の追従率
  highlightFollow: number; // 虹彩に対するハイライトの追従率。光の反射なので、虹彩より少なく動く
  highlightX: number;      // ハイライトの位置(虹彩の半径に対する割合)
  highlightY: number;
  highlightOpacity: number;
  lidFollow: number;       // 視線の上下と上まぶたの連動の強さ
  halfGaze: number;        // 1: 虹彩ごと描いた半目の絵は正面を見ているときだけ使い、視線を外すと曲線の半目にする。0: いつも描いた絵

  mouthMode: number;       // 描き込み済みの口の差分の使い方。0: 1枚ずつ切り替える(以前の方式) 1: 形をそろえて連続でつなぐ 2: 差分を使わず、曲線と部品で動かす。3・4 は比較用(3: 重ねて薄めるだけ 4: 形だけをつなぎ、絵は混ぜない)
  mouthAttack: number;     // 口を開くときに追いつく速さ(秒。小さいほど速い)
  mouthRelease: number;    // 口を閉じるとき(秒)
  mouthNoise: number;      // これより小さい揺れには、ゆっくり追いつく(口の震えを抑える)
  mouthSmile: number;      // 1: 笑顔で黙っているときは、原画の口にする。0: 笑顔でも、閉じた口の口角を上げるだけにする
  mouthCorner: number;     // 表情による口角の上げ下げの強さ
  mouthWidth: number;      // 口の幅の倍率
  jawFollow: number;       // 口の開きに合わせて顎を下げる強さ

  hairSway: number;        // 毛束の揺れの強さ
  hairCommon: number;      // 前髪全体が一緒に動く量
  hairLocal: number;       // 毛束ごとの動きの量
  hairRoot: number;        // 毛束ごとの動きが始まる所(根元 0 〜 毛先 1)。これより根元側は離れない
}

export const TUNING: PuppetTuning = {
  yawLimit: 20, pitchLimit: 10, limitKnee: 0.6, chinShadow: 1, bodyBreath: 0, headBreath: 1,
  gazeAuto: 1, gazeX: 1, gazeY: 1, eyeSphere: 1, pupilSize: 0, pupilExpression: 1, pupilFollow: 1,
  highlightFollow: 0.8, highlightX: 0, highlightY: 0, highlightOpacity: 1, lidFollow: 1, halfGaze: 1,
  mouthMode: 1, mouthAttack: 0.02, mouthRelease: 0.035, mouthNoise: 0.04, mouthSmile: 1, mouthCorner: 1, mouthWidth: 1, jawFollow: 1,
  hairSway: 1, hairCommon: 0.6, hairLocal: 0.7, hairRoot: 0.25,
};

// 調整値を入れる前と同じ動き(首の範囲と影は、もとからの設定に従う)
export const LEGACY_TUNING: Partial<PuppetTuning> = {
  bodyBreath: 1, gazeAuto: 0, eyeSphere: 0, pupilExpression: 0, pupilFollow: 1.05, highlightFollow: 1.1,
  lidFollow: 0, halfGaze: 0, mouthMode: 0, hairCommon: 0, hairLocal: 1, hairRoot: 0,
};

export const TUNING_RANGE: { [key in keyof PuppetTuning]: [number, number] } = {
  yawLimit: [0, 45], pitchLimit: [0, 45], limitKnee: [0, 0.95], chinShadow: [0, 1], bodyBreath: [0, 2], headBreath: [0, 2],
  gazeAuto: [0, 1], gazeX: [0, 4], gazeY: [0, 4], eyeSphere: [0, 2], pupilSize: [-1, 1], pupilExpression: [0, 2], pupilFollow: [0, 1.5],
  highlightFollow: [0, 1.5], highlightX: [-1, 1], highlightY: [-1, 1], highlightOpacity: [0, 1], lidFollow: [0, 2], halfGaze: [0, 1],
  mouthMode: [0, 4], mouthAttack: [0, 0.3], mouthRelease: [0, 0.3], mouthNoise: [0, 0.2], mouthSmile: [0, 1], mouthCorner: [0, 2], mouthWidth: [0.6, 1.4], jawFollow: [0, 2],
  hairSway: [0, 3], hairCommon: [0, 2], hairLocal: [0, 2], hairRoot: [0, 0.9],
};

// 知っている項目の、有限な数だけを、範囲に収めて取り出す
export function cleanTuning(source: any): { values: Partial<PuppetTuning>, unknown: string[] } {
  let values: Partial<PuppetTuning> = {}, unknown: string[] = [];
  for (let key of Object.keys(source && typeof source === 'object' ? source : {})) {
    let range = Object.prototype.hasOwnProperty.call(TUNING_RANGE, key) ? TUNING_RANGE[key as keyof PuppetTuning] : null;
    if (range && Number.isFinite(source[key])) values[key as keyof PuppetTuning] = Math.min(range[1], Math.max(range[0], source[key]));
    else if (key !== 'legacy') unknown.push(key);
  }
  return { values: values, unknown: unknown };
}

export function tuningOf(config: PuppetConfig): PuppetTuning {
  let { yawLimit, pitchLimit, chinShadow } = config || {}; // 以前からある書き方
  let old = cleanTuning(Object.fromEntries(Object.entries({ yawLimit, pitchLimit, chinShadow }).filter(entry => entry[1] !== undefined))).values;
  let source: any = config?.tuning;
  return { ...TUNING, ...(source?.legacy === true ? LEGACY_TUNING : {}), ...old, ...cleanTuning(source).values };
}

export function isTuning(source: any): boolean { return source?.format === 'p2d-tuning'; }
