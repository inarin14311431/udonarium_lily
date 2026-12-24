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
  // 体の呼吸(E9)。どれも 0 で動かさない(以前と同じ)。肩から上は肩と一緒に動き、腰へ向けて弱める
  breathDepth: number;     // 息を吸うと肩・胸が上がる量(顔の幅の 1/265 が 1)
  breathSwell: number;     // 吸うと胸が膨らむ割合
  chestSway: number;       // 胸が少し遅れてついてくる揺れの強さ
  chestSoft: number;       // 胸の揺れの柔らかさ(ばねの振動数。Hz。小さいほどゆっくり遅れる)
  shoulderFollow: number;  // 首を振る・傾けると、肩がわずかについてくる割合
  chestX: number;          // 胸の中心の位置(首の中心からの横の距離。顔の幅に対する割合)
  chestY: number;          // 胸の中心の高さ(首の下端からの距離。顔の幅に対する割合)
  chestSize: number;       // 胸の揺れる範囲の半径(顔の幅に対する割合)

  // 全身の弾む動き(E11。puppet-bounce.ts)。hopBeat・hopReact・hopSway が 0 で動かさない
  hopBeat: number;         // 拍に合わせて沈む深さ(顔の幅の 1/265 が 1)
  hopPace: number;         // 1 秒に弾む回数
  hopReact: number;        // 話し始め・表情の切り替えで、一度はねる大きさ
  hopSway: number;         // 1 拍ごとに、左右へ体重を移す傾き(度)
  hopLead: number;         // 腰より胸、胸より頭が遅れる強さ(0 で全身が同時に動く)
  hopSquash: number;       // 縮むと横に広がる強さ
  hopHair: number;         // 髪が遅れてついてくる強さ

  // 体の芯の動き(E13。puppet-body.ts)。bodyTurn と bodyMood が 0 で、しぐさのときだけ動く
  bodyTurn: number;        // 首の向きに、体が遅れてついてくる強さ
  bodyMood: number;        // 表情に合わせて姿勢が変わる強さ
  bodyGesture: number;     // しぐさ(お辞儀など)の大きさ
  bodyLag: number;         // 体の遅れ(大きいほどゆっくりついてくる)
  gazeTurn: number;        // 視線に、頭と体が遅れてついてくる強さ(E14。puppet-gaze.ts。0 で動かさない)
  gazeWander: number;      // 待機中に、目がときどき動く大きさ(0 で動かさない)
  armSwing: number;        // 腕が、体と弾みに遅れて揺れる強さ。腕が分かれた絵だけ(puppet-arm.ts)
  armFollow: number;       // 手振りで、腕・肘・手首が、ばねで少し遅れてついてきて、止まるとき少し行き過ぎる強さ(E22。0 で目標どおり)
  sleeveSway: number;      // 手振りで、袖が前腕の動きの逆へ遅れて振れる強さ(E22。0 で動かさない)
  bodyArt: number;         // 体を回した絵(〜__turn_R / 〜__turn_L)と対応点を使う(E30。0 で使わない)
  turnFade: number;        // 回した絵の切り替えの幅(E33。段階の間の、どれだけの幅で混ぜるか。標準 0.33。小さいと二重像は短いが、切り替わりが急)
  headSwing: number;       // 頭を回したとき、首の軸からの距離の分だけ、目鼻を輪郭より大きく横へ動かす割合(E41。0 で、顔の中心で回すだけ。1 で、20° のとき目鼻が顔の幅の約 8%。輪郭は約 2〜3%、首は動かさない)
  lowerDepth: number;      // 鼻と口の奥行きの倍率(E49。1 で従来どおり。VRM の頭を回して測ると、鼻と口は本物の頭の約 7 割しか動かないので、1.4 前後で近づく。目・眉・輪郭・髪は変わらない)
  chinCast: number;        // 顎の下の自動の影を、顎の形と一緒に動く影に替える割合(E52。0 で従来の動かない影、1 で、横・上下を向く顎と一緒に動く影。首の形の内側だけに出す)
  jawShadow: number;       // 上を向くとき、顎の下の影を下へ下げる量(E51。0 で従来どおり。1 で、真上のとき、頭の高さの約6%下げ、顎の裏が明るく見える)
  jawBlend: number;        // 斜め上を向くとき、顎の下の縁(輪郭線)を薄くして、首の肌へなじませる割合(E50。0 で従来どおり。1 で、上を向いて横も向いたとき、首の幅のあたりの縁が消えて、顎から首が続いて見える)
  earPitch: number;        // 上下を向くとき、耳が、顔とは逆向きへ動く割合(E48。0 で従来どおり。1 で、うなずきの下げ上げ(顔全体のずれ)を、耳だけ打ち消し、上を向くと耳が下がり、下を向くと耳が上がる。顔の前の面と、頭の横の面の、奥行きの差)
  bodyDepth: number;       // 体のひねりの奥行き(E46。0 で従来どおり。奥の髪は逆向きへ動き、回る側が明るく反対側が暗くなる。正面1枚から回すとき、立体感を足す)
  turnNeck: number;        // 体の回転で、首が、胸の上端(襟の付け根)と同じだけ、横へついていく割合(E45。0 で、首は動かない。襟の上だけが首に残り、胸だけがねじれて見えるのを、減らす)
  turnMix: number;         // 回した絵を、正面の絵の補正(対応点での変形)へ、重ねる割合(E44。1 で、回した絵だけ。0 で、正面の補正だけ。間は、2 つを混ぜる。描いた絵の質感のずれを、正面の絵で薄める)
  turnColor: number;       // 回した絵の色・明るさを、置き換わる元の絵に合わせる割合(E43。0 で、絵のまま。1 で、平均の色と、明暗の幅を、そろえる。AI 画像生成の絵は、段階ごとに色味が少しずれるため)
  turnWarp: number;        // 回した絵を、次の段階の形へ寄せる(対応点で動かす)割合(E37。1 で、これまでどおり。0 で、寄せずに、絵そのものを重ねて混ぜるだけ)
  turnBreath: number;      // 体を回した絵を使っている間、胸の呼吸(膨らみ・揺れ)をどれだけ弱めるか(E34。0 で弱めない、1 で、ひねりが約 36° に達すると止める)
  bodyHead: number;        // 体が回ると、顔も同じ向きへついていく割合(E32。0 でついていかない。顔の向きの上限の中で止まる)
  bodyEyes: number;        // 顔がついていった分、目をカメラ側へ戻す割合(E32。1 で顔が向いた分だけ戻す)
  bodyTwistMax: number;    // 体のひねりの上限(度。E31。標準は 15。回した絵が大きい角度まであるときの試験で、上げる)
  spineFlow: number;       // 体の芯(背骨)の流れ。ひねりが腰から肩へなだらかに増え、下が遅れて流れる強さ(E26。0 で従来どおり)
  armHair: number;         // 腕を上げる速さに、髪が反応する強さ(E22。0 で反応しない)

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

  // 表情と口(E14)。どれも 0 で以前と同じ
  speechStyle: number;     // 話している間も、笑顔などの口元を残す割合
  cameraSmile: number;     // カメラで読み取った笑顔・への字・目の見開きを、顔に伝える強さ
  faceOrder: number;       // 表情が変わるとき、目・眉・口・頬の赤みの順にずらす強さ

  hairTilt: number;        // 首を傾けたとき、横に離れた髪をなだらかに動かす割合(0 で以前と同じ)
  hairSway: number;        // 毛束の揺れの強さ
  hairCommon: number;      // 前髪全体が一緒に動く量
  hairLocal: number;       // 毛束ごとの動きの量
  hairDrag: number;        // 首を振る速さで、髪が取り残される強さ(E47。1 が従来。大きいほど、髪が遅れて大きくなびく)
  hairRoot: number;        // 毛束ごとの動きが始まる所(根元 0 〜 毛先 1)。これより根元側は離れない
}

export const TUNING: PuppetTuning = {
  yawLimit: 20, pitchLimit: 10, limitKnee: 0.6, chinShadow: 1, bodyBreath: 0, headBreath: 1,
  breathDepth: 0, breathSwell: 0, chestSway: 0, chestSoft: 1.2, shoulderFollow: 0, chestX: 0.3, chestY: 0.66, chestSize: 0.32,
  hopBeat: 0, hopPace: 1.1, hopReact: 0, hopSway: 0, hopLead: 1, hopSquash: 1, hopHair: 1,
  bodyTurn: 0, bodyMood: 0, bodyGesture: 1, bodyLag: 1, gazeTurn: 0, gazeWander: 0, armSwing: 1, armFollow: 0, sleeveSway: 0, armHair: 0, spineFlow: 0, bodyArt: 0, turnFade: 0.33, headSwing: 0, turnWarp: 1, turnColor: 0, turnMix: 1, turnNeck: 0, lowerDepth: 1, jawBlend: 0, chinCast: 0, jawShadow: 0, earPitch: 0, bodyDepth: 0, turnBreath: 0, bodyHead: 0, bodyEyes: 0, bodyTwistMax: 15,
  gazeAuto: 1, gazeX: 1, gazeY: 1, eyeSphere: 1, pupilSize: 0, pupilExpression: 1, pupilFollow: 1,
  highlightFollow: 0.8, highlightX: 0, highlightY: 0, highlightOpacity: 1, lidFollow: 1, halfGaze: 1,
  mouthMode: 1, mouthAttack: 0.02, mouthRelease: 0.035, mouthNoise: 0.04, mouthSmile: 1, mouthCorner: 1, mouthWidth: 1, jawFollow: 1,
  speechStyle: 0, cameraSmile: 0, faceOrder: 0,
  hairTilt: 1, hairSway: 1, hairCommon: 0.6, hairLocal: 0.7, hairDrag: 1, hairRoot: 0.25,
};

// 調整値を入れる前と同じ動き(首の範囲と影は、もとからの設定に従う)
export const LEGACY_TUNING: Partial<PuppetTuning> = {
  bodyBreath: 1, gazeAuto: 0, eyeSphere: 0, pupilExpression: 0, pupilFollow: 1.05, highlightFollow: 1.1,
  lidFollow: 0, halfGaze: 0, mouthMode: 0, hairCommon: 0, hairLocal: 1, hairRoot: 0,
  breathDepth: 0, breathSwell: 0, chestSway: 0, shoulderFollow: 0, hopBeat: 0, hopReact: 0, hopSway: 0, bodyTurn: 0, bodyMood: 0, hairTilt: 0,
  gazeTurn: 0, gazeWander: 0, speechStyle: 0, cameraSmile: 0, faceOrder: 0,
};

export const TUNING_RANGE: { [key in keyof PuppetTuning]: [number, number] } = {
  yawLimit: [0, 45], pitchLimit: [0, 45], limitKnee: [0, 0.95], chinShadow: [0, 1], bodyBreath: [0, 2], headBreath: [0, 2],
  breathDepth: [0, 6], breathSwell: [0, 0.08], chestSway: [0, 3], chestSoft: [0.3, 4], shoulderFollow: [0, 1], chestX: [0.1, 0.8], chestY: [0, 1.6], chestSize: [0.1, 0.8],
  hopBeat: [0, 30], hopPace: [0.3, 3], hopReact: [0, 60], hopSway: [0, 5], hopLead: [0, 2], hopSquash: [0, 3], hopHair: [0, 3],
  bodyTurn: [0, 2], bodyMood: [0, 2], bodyGesture: [0, 1.5], bodyLag: [0.3, 3], gazeTurn: [0, 2], gazeWander: [0, 1.5], armSwing: [0, 2], armFollow: [0, 2], sleeveSway: [0, 2], armHair: [0, 2], spineFlow: [0, 2], bodyArt: [0, 1], turnFade: [0.05, 0.66], headSwing: [0, 2], turnWarp: [0, 1], turnColor: [0, 1], turnMix: [0, 1], turnNeck: [0, 1], lowerDepth: [0.5, 2], jawBlend: [0, 1], chinCast: [0, 1], jawShadow: [0, 2], earPitch: [0, 2], bodyDepth: [0, 1], turnBreath: [0, 1], bodyHead: [0, 1], bodyEyes: [0, 1], bodyTwistMax: [15, 100],
  gazeAuto: [0, 1], gazeX: [0, 4], gazeY: [0, 4], eyeSphere: [0, 2], pupilSize: [-1, 1], pupilExpression: [0, 2], pupilFollow: [0, 1.5],
  highlightFollow: [0, 1.5], highlightX: [-1, 1], highlightY: [-1, 1], highlightOpacity: [0, 1], lidFollow: [0, 2], halfGaze: [0, 1],
  mouthMode: [0, 4], mouthAttack: [0, 0.3], mouthRelease: [0, 0.3], mouthNoise: [0, 0.2], mouthSmile: [0, 1], mouthCorner: [0, 2], mouthWidth: [0.6, 1.4], jawFollow: [0, 2],
  speechStyle: [0, 1], cameraSmile: [0, 1.5], faceOrder: [0, 2],
  hairTilt: [0, 1], hairSway: [0, 3], hairCommon: [0, 2], hairLocal: [0, 2], hairDrag: [0, 6], hairRoot: [0, 0.9],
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
