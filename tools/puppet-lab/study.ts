// 試験ページの「研究」欄。角度別の補正(キーフォーム)の編集、立体の強さ、網目の表示と検査、レイヤーの単独表示、参考絵の重ね、視点別素材の比較、動きの調整値。
// 口の差分のつなぎ方(E7)の操作と表示もここにある。
// 研究用なので、ユドナリウム本体には入れない。
import { Puppet, PuppetConfig } from '../../src/app/class/model/puppet-format';
import { KeyForm, KeyformData, KeyPoint, parseKeyforms } from '../../src/app/class/model/puppet-keyform';
import { inspectMesh } from '../../src/app/class/model/puppet-mesh-check';
import { COLUMNS } from '../../src/app/class/model/puppet-mouth';
import { cleanTuning, LEGACY_TUNING, PuppetTuning, TUNING, TUNING_RANGE, tuningOf } from '../../src/app/class/model/puppet-tuning';
import { PuppetRenderer, PuppetView } from '../../src/app/class/model/puppet-renderer';
import { FaceMotion } from '../../src/app/class/model/face-motion';
import { modeStudy } from './e10';
import { updateOverlayPointer } from './pointer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const checked = (id: string) => ($(id) as HTMLInputElement).checked;
const TARGETS = ['face', 'eyeL', 'eyeR', 'browL', 'browR', 'nose', 'mouth', 'hairFront', 'hairSideL', 'hairSideR', 'hairBack', 'ear', 'hat', 'head'];
const COLORS: { [kind: string]: string } = { face: '#ff5c5c', eye: '#3aa0ff', brow: '#b06bff', nose: '#ff9d2e', mouth: '#ff4fb0', hair: '#23b26d' };
const colorOf = (target: string) => COLORS[Object.keys(COLORS).find(kind => target.startsWith(kind))] || '#888';

// 同じ動きで並べる3つの状態。書いていない項目は、研究欄のいまの設定に合わせる
type Switches = Partial<PuppetRenderer['study']>;
const { hairCommon, hairLocal, hairRoot, bodyBreath } = LEGACY_TUNING;
const COMPARE: { [mode: string]: { label: string, study: Switches }[] } = {
  e10: [
    { label: 'A 標準', study: modeStudy('A') },
    { label: 'B 形状キー', study: modeStudy('B') },
    { label: 'C 形状キー＋奥行き', study: modeStudy('C') },
  ],
  kf1: [
    { label: '現行 E7(汎用の立体)', study: { shapes: false } },
    { label: 'KF1 形状キー(髪は現行)', study: { shapes: true, shapeHair: 0 } },
    { label: 'KF1 形状キー＋髪の根元を合わせる', study: { shapes: true, shapeHair: 1 } },
  ],
  kf1b: [
    { label: 'E8 の KF1(耳の3点・髪合わせ 1)', study: { shapes: true, shapeHair: 1, earMode: 0, hairFollow: false } },
    { label: '改修: 耳 C＋毛束の追従', study: { shapes: true, earMode: 2, hairFollow: true } },
    { label: '改修: 耳 D＋毛束の追従', study: { shapes: true, earMode: 3, hairFollow: true } },
  ],
  kf1ear: [
    { label: '耳 B: 付け根を顔に固定', study: { shapes: true, earMode: 1 } },
    { label: '耳 C: B＋形を保つ', study: { shapes: true, earMode: 2 } },
    { label: '耳 D: C＋奥の耳は顔の下へ', study: { shapes: true, earMode: 3 } },
  ],
  mouth: [
    { label: 'E6: 差分を1枚ずつ切り替え', study: { mouthMode: 0 } },
    { label: '曲線と部品(差分を使わない)', study: { mouthMode: 2 } },
    { label: 'E7: 描いた差分を連続でつなぐ', study: { mouthMode: 1 } },
  ],
  mouthways: [
    { label: 'A 重ねて薄めるだけ', study: { mouthMode: 3 } },
    { label: 'B 形だけつなぐ', study: { mouthMode: 4 } },
    { label: 'C 形をつなぎ、絵も混ぜる(採用)', study: { mouthMode: 1 } },
  ],
  e6: [
    { label: 'E5 までの動き', study: { ...LEGACY_TUNING } },
    { label: '瞳だけ、いまの設定', study: { hairCommon, hairLocal, hairRoot, bodyBreath } },
    { label: 'いまの設定', study: {} },
  ],
  gaze: [
    { label: '視線 以前と同じ', study: { gazeAuto: 0, gazeX: 1, gazeY: 1, eyeSphere: 0 } },
    { label: '視線 以前の2倍(平行移動)', study: { gazeAuto: 0, gazeX: 2, gazeY: 2, eyeSphere: 0 } },
    { label: '視線 目の形から(いまの設定)', study: {} },
  ],
  body: [
    { label: '体は動かない', study: { bodyTurn: 0, bodyMood: 0, bodyGesture: 0 } },
    { label: '首の向きについてくるだけ', study: { bodyMood: 0 } },
    { label: '表情の姿勢も(いまの設定)', study: {} },
  ],
  speech: [
    { label: 'いままで', study: { speechStyle: 0, cameraSmile: 0, faceOrder: 0 } },
    { label: '話しても表情を残す(自然)', study: { speechStyle: 0.75, cameraSmile: 1, faceOrder: 1 } },
  ],
  look: [
    { label: '目だけ動く', study: { gazeTurn: 0 } },
    { label: 'ひかえめについてくる', study: { gazeTurn: 0.6 } },
    { label: '自然についてくる', study: { gazeTurn: 1 } },
  ],
  hop: [
    { label: '全身が同時に上下', study: { hopSway: 0, hopLead: 0 } },
    { label: '腰→胸→頭と遅れて上下', study: { hopSway: 0 } },
    { label: '遅れ＋左右の体重移動(いまの設定)', study: {} },
  ],
  hair: [
    { label: '毛束ごとの動きだけ', study: { hairCommon: 0, hairLocal: 1, hairRoot: 0 } },
    { label: '前髪全体の動きだけ', study: { hairLocal: 0 } },
    { label: '両方(いまの設定)', study: {} },
  ],
  material: [
    { label: '標準(補正なし)', study: { keyforms: false, views: false } },
    { label: '標準＋補正(K1)', study: { keyforms: true, views: false } },
    { label: '標準＋補正(K1)＋視点別素材', study: { keyforms: true, views: true } },
  ],
  range: [
    { label: 'いままで(範囲の制限なし・影 1)', study: { limit: false, chinShadow: 1 } },
    { label: '範囲だけ制限(影 1)', study: { limit: true, chinShadow: 1 } },
    { label: '範囲の制限＋いまの影の強さ', study: { limit: true } },
  ],
};

// 全身の弾み(「動かす」タブ)
const HOP_PRESETS: { [label: string]: Partial<PuppetTuning> } = {
  'なし': { hopBeat: 0, hopReact: 0, hopSway: 0 },
  'ひかえめ': { hopBeat: 6, hopPace: 0.8, hopReact: 12, hopSway: 0.3, hopLead: 1, hopSquash: 1, hopHair: 1 },
  '生き生き': { hopBeat: 11, hopPace: 1.1, hopReact: 22, hopSway: 0.7, hopLead: 1, hopSquash: 1, hopHair: 1 },
  '元気いっぱい': { hopBeat: 16, hopPace: 1.5, hopReact: 30, hopSway: 1.2, hopLead: 1, hopSquash: 1, hopHair: 1.2 },
};
// 体の呼吸(E9)
const BREATH_PRESETS: { [label: string]: Partial<PuppetTuning> } = {
  'なし': { breathDepth: 0, breathSwell: 0, chestSway: 0, shoulderFollow: 0, bodyBreath: 0 },
  'ひかえめ': { breathDepth: 1, breathSwell: 0.01, chestSway: 0.4, shoulderFollow: 0.3, bodyBreath: 1 },
  '自然': { breathDepth: 2, breathSwell: 0.02, chestSway: 0.6, shoulderFollow: 0.5, bodyBreath: 1 },
};
// 体の芯の動き(E13)
const BODY_PRESETS: { [label: string]: Partial<PuppetTuning> } = {
  'なし': { bodyTurn: 0, bodyMood: 0, armFollow: 0, sleeveSway: 0, armHair: 0, spineFlow: 0, bodyArt: 0, turnFade: 0.33, turnWarp: 1, turnBreath: 0, bodyHead: 0, bodyEyes: 0, bodyTwistMax: 15 },
  'ひかえめ': { bodyTurn: 0.5, bodyMood: 0.5, bodyLag: 1.2, armFollow: 0.5, sleeveSway: 0.5, armHair: 0.5, spineFlow: 0.5, bodyArt: 0, turnFade: 0.66, turnWarp: 1, turnBreath: 0, bodyHead: 0, bodyEyes: 0, bodyTwistMax: 15 },
  '自然': { bodyTurn: 1, bodyMood: 1, bodyLag: 1, armFollow: 1, sleeveSway: 1, armHair: 1, spineFlow: 1, bodyArt: 0, turnFade: 0.66, turnWarp: 1, turnBreath: 0, bodyHead: 0, bodyEyes: 0, bodyTwistMax: 15 },
  '大げさ': { bodyTurn: 1.5, bodyMood: 1.6, bodyLag: 0.8, armFollow: 1.6, sleeveSway: 1.6, armHair: 1.6, spineFlow: 1.6, bodyArt: 0, turnFade: 0.66, turnWarp: 1, turnBreath: 0, bodyHead: 0, bodyEyes: 0, bodyTwistMax: 15 },
};
const BODY_CONTROLS: [keyof PuppetTuning, string, number][] = [
  ['bodyTurn', '首の向きについてくる', 0.1],
  ['bodyMood', '表情に合わせた姿勢', 0.1],
  ['bodyGesture', 'しぐさの大きさ', 0.1],
  ['bodyLag', '体の遅れ', 0.1],
  ['armSwing', '腕の揺れ(腕を分けた絵だけ)', 0.1],
  ['armFollow', '手振りで、腕と手首が少し遅れてついてくる', 0.1],
  ['sleeveSway', '手振りで、袖が遅れて振れる', 0.1],
  ['armHair', '腕を上げる勢いに、髪が反応する', 0.1],
  ['spineFlow', '体の芯(背骨)の流れ。ひねりが腰から肩へなだらかに増え、下が遅れて流れる', 0.1]];
// 体の回転(研究を凍結中。2026-12-23)。既定は、すべて切(bodyArt 0・上限 15°)。差分画像で回すのが本命だが、絵の精度が出るまで使わない
const TURN_CONTROLS: [keyof PuppetTuning, string, number][] = [
  ['bodyTwistMax', '体のひねりの上限(度。「体を回す(24°〜90°)」を見るとき、上げておく)', 5],
  ['bodyArt', '体を回した絵(〜__turn_R / 〜__turn_L)と対応点があるとき、それを使う(無ければ何も変わらない)', 1],
  ['turnFade', '回した絵の、切り替えの幅(段階の間のどれだけで混ぜるか。0.33 が標準。小さいほど、二重像は短くなり、そのかわり切り替わりが急になる)', 0.01],
  ['turnWarp', '回した絵を、次の段階の形へ寄せる割合(1 で、対応点で絵を引き伸ばしながら混ぜる。0 で、寄せずに、絵そのものを混ぜるだけ。絵の形が段階で大きく違うとき、寄せると、胸が伸びたりゆがんだりする)', 0.1],
  ['turnMix', '回した絵を、正面の絵の補正に、重ねる割合(1 で、回した絵だけ。0 で、正面の補正だけ。0.5 前後で、立体感を残しつつ、質感のずれを薄める)', 0.1],
  ['turnColor', '回した絵の色・明るさを、置き換わる元の絵に合わせる割合(1 で、平均の色と、明暗の幅を、そろえる。AI 画像生成で段階ごとに描いた絵の、色味のずれ用)', 0.1],
  ['bodyDepth', '体のひねりの奥行き(正面1枚から回すとき。奥の髪は逆へ動く。回る側が少し明るく、反対側が少し暗くなる。0 で何もしない)', 0.1],
  ['turnNeck', '体が回ると、首が、胸の上端(襟の付け根)と同じだけ、横へついていく割合(0 で、首は動かない。胸だけが、ねじれて見えるとき、上げる)', 0.1],
  ['turnBreath', '体を大きく回している間、胸の呼吸(膨らみ・揺れ)を弱める割合(1 で、約36°回ると止まる。回した絵では、呼吸でずれた所が膨らんで見えるため)', 0.1],
  ['bodyHead', '体が回ると、顔も同じ向きへついていく割合(顔の向きの上限の中で止まる。0.4 で、体が48°回ると顔が約19°)', 0.05],
  ['bodyEyes', '顔がついていった分、目をカメラ側へ戻す割合(1 で、顔が向いた分だけ戻す。振り返って見ている感じ)', 0.1]];
// 髪の揺れ。首を振る・うなずく・弾むとき、毛束がどれだけ遅れ、なびくか
const HAIR_PRESETS: { [label: string]: Partial<PuppetTuning> } = {
  'なし': { hairSway: 0, hairCommon: 0, hairLocal: 0 },
  '従来': { hairSway: 1, hairCommon: 0.6, hairLocal: 0.7, hairDrag: 1, hairRoot: 0.25 },
  'ひかえめ': { hairSway: 1.5, hairCommon: 0.6, hairLocal: 1, hairDrag: 2, hairRoot: 0.25 },
  'なびく': { hairSway: 2.5, hairCommon: 0.6, hairLocal: 1.2, hairDrag: 3, hairRoot: 0.25 },
};
const HAIR_CONTROLS: [keyof PuppetTuning, string, number][] = [
  ['hairSway', '毛束の揺れの強さ', 0.1], ['hairLocal', '毛束ごとの動き', 0.1], ['hairCommon', '前髪全体の動き', 0.1],
  ['hairDrag', '首を振ったとき、髪が取り残される強さ(1 が従来。大きいほど、髪が遅れて大きくなびく)', 0.5],
  ['hairRoot', '毛束が分かれ始める所(根元 0 〜 毛先 1)', 0.05], ['hairTilt', '首を傾けたとき、外側の髪をなだらかに', 0.1]];
// 表情と口、視線についてくる動き(E14)
const FACE_PRESETS: { [label: string]: Partial<PuppetTuning> } = {
  'なし': { speechStyle: 0, cameraSmile: 0, faceOrder: 0 },
  '自然': { speechStyle: 0.75, cameraSmile: 1, faceOrder: 1 },
  'しっかり': { speechStyle: 1, cameraSmile: 1.4, faceOrder: 1.5 },
};
const FACE_CONTROLS: [keyof PuppetTuning, string, number][] = [
  ['speechStyle', '話していても口元の表情を残す', 0.05], ['cameraSmile', 'カメラの笑顔・への字を伝える', 0.1], ['faceOrder', '目→眉→口→赤みの順にずらす', 0.1]];
const GAZE_PRESETS: { [label: string]: Partial<PuppetTuning> } = {
  'なし': { gazeTurn: 0, gazeWander: 0 },
  'ひかえめ': { gazeTurn: 0.6, gazeWander: 0.6 },
  '自然': { gazeTurn: 1, gazeWander: 1 },
  'しっかり': { gazeTurn: 1.5, gazeWander: 1 },
};
const GAZE_CONTROLS: [keyof PuppetTuning, string, number][] = [
  ['gazeTurn', '顔と体がついてくる強さ', 0.1], ['gazeWander', '待機中に目が動く大きさ', 0.1]];
// 試験ページを開いたとき、ファイルが決めていない項目に入れる値(呼吸・体・視線・表情・弾みを「自然」で動かす)。
// 変えた項目として .p2d にも書き出される。「なし」を選べば止められる
export const LAB_DEFAULT: Partial<PuppetTuning> = {
  ...BREATH_PRESETS['自然'], ...BODY_PRESETS['自然'], ...GAZE_PRESETS['自然'], ...FACE_PRESETS['自然'], ...HOP_PRESETS['ひかえめ'],
  // 正面1枚から体を回すとき、首の向きについてくる量が大きいと、襟が斜めにずれて傾く(測定: 1 で襟が顔の幅の約7%ずれ、約4.5%傾く。0.25 なら約2%、約0.8%)
  bodyTurn: 0.25, spineFlow: 0.25,
  // 斜め上を向くとき、顎の線を首へなじませ、顎の下の影を下げる(E50・E51。見比べて、よければ標準にする)
  jawBlend: 1.5, jawShadow: 1,
  // 影を薄める(2026-12-24 ユーザー判断。輪郭線を薄くする側を強めて補う)
  chinShadow: 0.5,
  // 顎の影を、顎の形と一緒に動かす(E52)
  chinCast: 1,
};
const HOP_CONTROLS: [keyof PuppetTuning, string, number][] = [
  ['hopBeat', '拍で沈む深さ', 0.5], ['hopPace', '弾む速さ(1秒に何回)', 0.05], ['hopReact', '話し始め・表情の変化ではねる大きさ', 1],
  ['hopSway', '左右に体重を移す(度)', 0.1], ['hopLead', '胸と頭の遅れ', 0.1],
  ['hopSquash', '縮んだときの横の広がり', 0.1], ['hopHair', '髪の遅れ', 0.1]];

// 調整値のつまみ。[項目, 表示名, 刻み]
const CONTROLS: [string, [keyof PuppetTuning, string, number][]][] = [
  ['頭部・胴体', [['yawLimit', '左右の範囲(度)', 1], ['pitchLimit', '上下の範囲(度)', 1], ['limitKnee', '抑え始める所(範囲の割合)', 0.05], ['chinShadow', '顎の下に足す影', 0.05], ['lowerDepth', '鼻と口の動きの倍率(1 で従来どおり。VRM の頭を測ると、鼻と口は約 1.4 倍動く。目・眉・輪郭・髪は変えない)', 0.05], ['chinCast', '顎の下の自動の影を、顎と一緒に動く影に替える割合(横・上下を向く顎の形についていく。首の形の内側だけ。0 で従来の影)', 0.05], ['jawShadow', '上を向くとき、顎の下の影を下へ下げる量(顎の裏が明るく見える。1 で、真上のとき、頭の高さの約6%。0 で従来どおり)', 0.05], ['jawBlend', '斜め上を向くとき、顎の下の縁(輪郭線)を薄くして、首へなじませる割合(上を向くほど、横も向くほど強い。首の幅のあたりだけ。0 で従来どおり。1 を超えると、浅い角度から効き、反対側の線も減る)', 0.05], ['earPitch', '上下を向くとき、耳が顔と逆向きへ動く割合(上を向くと耳が下がり、下を向くと耳が上がる。1 で、うなずきの下げ上げを、耳だけ打ち消す。0 で従来どおり)', 0.1], ['headSwing', '頭を回すと、目鼻を輪郭より大きく横へ動かす割合(首の軸からの距離の分。1 で、20° のとき目鼻が顔の幅の約 8%、輪郭は約 2〜3%。首は動かさない。0 で、顔の中心で回すだけ)', 0.1],
    ['bodyBreath', '胴体・衣装の呼吸(0 で固定)', 0.1], ['headBreath', '頭の呼吸', 0.1]]],
  ['体の呼吸(E9。0 で動かさない)', [['breathDepth', '肩・胸が上がる量', 0.1], ['breathSwell', '胸の膨らみ', 0.002], ['chestSway', '胸がついてくる揺れ', 0.05],
    ['chestSoft', '胸の柔らかさ(Hz。小さいほど遅れる)', 0.05], ['shoulderFollow', '肩が首についてくる割合', 0.05],
    ['chestX', '胸の中心 横(顔の幅の割合)', 0.01], ['chestY', '胸の中心 高さ(首の下端から)', 0.01], ['chestSize', '胸の範囲の半径', 0.01]]],
  ['瞳', [['gazeAuto', '移動量を目の形から決める', 1], ['gazeX', '視線の強さ 左右', 0.1], ['gazeY', '視線の強さ 上下', 0.1], ['eyeSphere', '眼球の丸みの変形', 0.1],
    ['pupilSize', '瞳孔の大きさ', 0.05], ['pupilExpression', '表情と瞳孔・輝きの連動', 0.1], ['pupilFollow', '瞳孔の追従率', 0.05], ['highlightFollow', 'ハイライトの追従率', 0.05],
    ['highlightX', 'ハイライトの位置 左右', 0.05], ['highlightY', 'ハイライトの位置 上下', 0.05], ['highlightOpacity', 'ハイライトの濃さ', 0.05],
    ['lidFollow', 'まぶたと視線の連動', 0.1], ['halfGaze', '半目でも視線を動かす', 1]]],
  ['口', [['mouthWidth', '口の幅', 0.05], ['mouthCorner', '表情による口角の強さ', 0.1], ['jawFollow', '顎の追従の強さ', 0.1], ['mouthSmile', '笑顔で黙ったら原画の口', 1],
    ['mouthAttack', '開くときの遅れ(秒)', 0.005], ['mouthRelease', '閉じるときの遅れ(秒)', 0.005], ['mouthNoise', '震えを抑える幅', 0.01]]],
];

interface Host {
  setAngle(yaw: number, pitch: number): void; // エンジンの角度(度)になるよう、つまみを動かす
  message(text: string): void;
  download(blob: Blob, name: string): void;
  fileName(): string;
}

// 調整値の 1 行。ラベルが短ければ、名前・つまみ・値を横に並べる。長い説明文つきのラベルは、短い名前(太字)・説明(小さい字、折り返し)・つまみ+値、の 3 段にして、読みやすくする
const SHORT_LABEL = 16;
export function controlRow(label: string, input: HTMLInputElement, output: HTMLElement): HTMLLabelElement {
  let row = document.createElement('label');
  if (label.length <= SHORT_LABEL) {
    row.className = 'row';
    row.append(Object.assign(document.createElement('span'), { textContent: label }), input, output);
    return row;
  }
  // 末尾の括弧(入れ子も数える)を、説明にする。無ければ、全体を名前にする
  let title = label, detail = '';
  if (label[label.length - 1] === ')') {
    let depth = 0;
    for (let i = label.length - 1; 0 <= i; i--) {
      if (label[i] === ')') depth++;
      else if (label[i] === '(' && --depth === 0) { if (0 < i) { title = label.slice(0, i); detail = label.slice(i + 1, -1); } break; }
    }
  }
  row.className = 'ctl';
  row.append(Object.assign(document.createElement('b'), { textContent: title, className: 'ctltitle' }));
  if (detail) row.append(Object.assign(document.createElement('span'), { textContent: detail, className: 'ctlhelp' }));
  row.append(input, output);
  return row;
}

export class Study {
  private renderer: PuppetRenderer = null;
  private puppet: Puppet = null;
  private data: KeyformData = null;
  private selected: string = null;
  private dragging = false;
  private adding = false;
  private references: { yaw: number, pitch: number, image: ImageBitmap }[] = [];
  private checkedAt = 0;
  private tuning: PuppetTuning = { ...TUNING };
  private initial: PuppetTuning = { ...TUNING }; // 開いたときの調整値
  private pending: Partial<PuppetTuning> = null; // ファイルより先に読んだ調整値
  private compared: PuppetRenderer[] = []; // 比べて表示するときだけ作る。絵は本体の描画器と共有する
  extra: Switches = {}; // ほかの研究欄(多視点形状)の切り替え
  overlay: (context: CanvasRenderingContext2D) => void = null; // ほかの研究欄の重ね描き

  constructor(private host: Host) {
    let overlay = $('overlay') as HTMLCanvasElement;
    overlay.onpointerdown = event => this.grab(event);
    overlay.onpointermove = event => { if (this.dragging) this.drag(event); };
    overlay.onpointerup = overlay.onpointercancel = () => this.dragging = false;

    $('relief').oninput = () => this.showRelief(true);
    $('reliefreset').onclick = () => { ($('relief') as HTMLInputElement).value = String(this.defaultRelief); this.showRelief(true); };
    $('usekeys').onchange = () => this.applySwitches();
    $('solo').onchange = () => this.applySwitches();
    $('useviews').onchange = $('uselimit').onchange = $('comparemode').onchange = () => this.applySwitches();
    $('hairbase').onchange = () => this.applySwitches();
    this.buildTuning();
    $('mouthmode').onchange = () => this.setTuning({ ...this.tuning, mouthMode: Number(($('mouthmode') as HTMLSelectElement).value) });
    for (let id of ['mouthopen', 'mouthform', 'mouthpace']) $(id).oninput = () => $(id + 'value').textContent = ($(id) as HTMLInputElement).value;
    $('tunereset').onclick = () => this.setTuning(this.initial);
    $('tunelegacy').onclick = () => this.setTuning({ ...this.tuning, ...LEGACY_TUNING });
    $('tunesave').onclick = () => this.host.download(new Blob([JSON.stringify({ format: 'p2d-tuning', version: 1, values: this.tuning }, null, 2)], { type: 'application/json' }), this.host.fileName() + '-tuning.json');
    $('compare').onchange = () => {
      document.body.classList.toggle('comparing', checked('compare'));
      if (!checked('compare')) this.closeCompare();
    };
    $('editkeys').onchange = () => { updateOverlayPointer(); this.applySwitches(); this.showPoint(); };
    document.querySelectorAll<HTMLButtonElement>('[data-yaw]').forEach(button => button.onclick = () => {
      let pose = this.renderer?.pose;
      if (pose) this.host.setAngle(Number(button.dataset.yaw) * pose.yawMax, Number(button.dataset.pitch) * pose.pitchMax);
    });
    $('template').onclick = () => this.makeTemplate();
    $('clearform').onclick = () => {
      let form = this.currentForm();
      if (!form) { this.host.message('この角度には、登録した補正がありません'); return; }
      this.data.forms.splice(this.data.forms.indexOf(form), 1);
      this.changed();
    };
    $('addpoint').onclick = () => {
      if (!this.atFront()) { this.host.message('点を足すのは、正面(左右 0・上下 0)で行ってください'); return; }
      this.adding = true;
      this.host.message('絵の上をクリックすると、そこに点を足します');
    };
    $('deletepoint').onclick = () => {
      if (!this.data || !this.selected) return;
      this.data.points = this.data.points.filter(point => point.id !== this.selected);
      for (let form of this.data.forms) { delete form.offsets?.[this.selected]; delete form.positions?.[this.selected]; }
      this.selected = null;
      this.changed();
    };
    for (let id of ['dx', 'dy']) $(id).onchange = () => {
      let point = this.point(), form = point && !this.atFront() && this.ensureForm();
      let values = [Number(($('dx') as HTMLInputElement).value), Number(($('dy') as HTMLInputElement).value)];
      if (form && values.every(Number.isFinite)) this.write(form, point, values[0], values[1]);
    };
    $('savekeys').onclick = () => {
      if (!this.data) { this.host.message('書き出す補正がありません'); return; }
      this.host.download(new Blob([JSON.stringify(this.data, null, 2)], { type: 'application/json' }), this.host.fileName() + '-keyforms.json');
    };
    ($('refpick') as HTMLInputElement).onchange = async event => {
      let input = event.target as HTMLInputElement, file = input.files[0];
      if (file) await this.addReference(file);
      input.value = '';
    };
    $('scan').onclick = () => this.scan();
    for (let target of TARGETS) $('target').append(new Option(target, target));
  }

  get keyforms(): KeyformData { return this.data; }
  get tuningNow(): PuppetTuning { return { ...this.tuning }; }
  get tuningFirst(): PuppetTuning { return { ...this.initial }; }
  get editing(): boolean { return checked('editkeys'); }

  // 書き出す .p2d に入れる設定
  get headerPatch(): { keyforms: KeyformData, config: PuppetConfig } {
    let { relief } = this.renderer.pose, before = this.puppet.header.config || {}, config: PuppetConfig = { ...before };
    // 開いたときから変えた項目だけを書く
    if (relief !== this.defaultRelief) config.relief = relief;
    let changed = (Object.keys(this.tuning) as (keyof PuppetTuning)[]).filter(key => this.tuning[key] !== this.initial[key]);
    if (changed.length) config.tuning = { ...(before.tuning || {}), ...Object.fromEntries(changed.map(key => [key, this.tuning[key]])) };
    return { keyforms: this.data || undefined, config: Object.keys(config).length ? config : undefined };
  }

  // ---- 動きの調整値 ----

  private buildTuning() {
    for (let [title, items] of CONTROLS) {
      let box = document.createElement('details');
      box.append(Object.assign(document.createElement('summary'), { textContent: title }));
      box.open = title === '瞳';
      for (let [key, label, step] of items) {
        let [min, max] = TUNING_RANGE[key];
        let input = Object.assign(document.createElement('input'), { id: 'tune-' + key, type: 'range', min: String(min), max: String(max), step: String(step) });
        input.oninput = () => this.setTuning({ ...this.tuning, [key]: Number(input.value) });
        box.append(controlRow(label, input, Object.assign(document.createElement('output'), { id: 'tunevalue-' + key })));
      }
      $('tuning').append(box);
    }
    this.buildHop();
    this.setTuning(this.tuning);
  }

  private buildHop() {
    for (let [box, presets] of [['breathpresets', BREATH_PRESETS], ['hoppresets', HOP_PRESETS], ['bodypresets', BODY_PRESETS], ['hairpresets', HAIR_PRESETS], ['facepresets', FACE_PRESETS], ['gazepresets', GAZE_PRESETS]] as [string, { [label: string]: Partial<PuppetTuning> }][]) for (let [label, values] of Object.entries(presets)) {
      let button = Object.assign(document.createElement('button'), { textContent: label });
      button.onclick = () => this.patchTuning(values);
      $(box).append(button);
    }
    for (let [box, controls] of [['hopcontrols', HOP_CONTROLS], ['bodycontrols', BODY_CONTROLS], ['turncontrols', TURN_CONTROLS], ['haircontrols', HAIR_CONTROLS], ['facecontrols', FACE_CONTROLS], ['gazecontrols', GAZE_CONTROLS]] as [string, [keyof PuppetTuning, string, number][]][]) for (let [key, label, step] of controls) {
      let [min, max] = TUNING_RANGE[key];
      let input = Object.assign(document.createElement('input'), { id: 'tune-' + key, type: 'range', min: String(min), max: String(max), step: String(step) });
      input.oninput = () => this.patchTuning({ [key]: Number(input.value) });
      $(box).append(controlRow(label, input, Object.assign(document.createElement('output'), { id: 'tunevalue-' + key })));
    }
    $('hopnow').onclick = () => {
      if (!this.tuning.hopReact) return this.host.message('「ひかえめ」などを選ぶか、はねる大きさを上げてから押してください');
      this.renderer?.hop();
    };
  }

  // ほかの欄(目印)から、調整値の一部を変える
  patchTuning(values: Partial<PuppetTuning>) { this.setTuning({ ...this.tuning, ...values }); }

  private setTuning(values: PuppetTuning) {
    this.tuning = { ...values };
    ($('mouthmode') as HTMLSelectElement).value = String(Math.round(values.mouthMode));
    for (let key of Object.keys(values) as (keyof PuppetTuning)[]) {
      let input = $('tune-' + key) as HTMLInputElement;
      if (!input) continue;
      if (Number(input.value) !== values[key]) input.value = String(values[key]);
      $('tunevalue-' + key).textContent = String(Math.round(values[key] * 100) / 100);
    }
    this.applySwitches();
  }

  // 保存した調整値を読む。まだ何も開いていなければ、開いたときに使う
  loadTuning(source: any) {
    let { values, unknown } = cleanTuning(source?.values);
    if (this.renderer) this.setTuning({ ...this.tuning, ...values });
    else this.pending = values;
    this.host.message(`調整値を ${Object.keys(values).length} 項目読みました${unknown.length ? `(使わない項目: ${unknown.join('、')})` : ''}`);
  }

  private get defaultRelief(): number {
    let relief = this.puppet?.header.config?.relief;
    return Number.isFinite(relief) ? relief : 1;
  }

  // 新しいファイルを開いた。keyforms: 引き継ぐ補正(無ければファイルに入っているもの)
  open(renderer: PuppetRenderer, puppet: Puppet, keyforms: KeyformData = null) {
    let sameSize = this.puppet && this.puppet.header.width === puppet.header.width && this.puppet.header.height === puppet.header.height;
    if (!sameSize) this.references = [];
    this.renderer = renderer;
    this.puppet = puppet;
    this.selected = null;
    let solo = $('solo') as HTMLSelectElement, before = solo.value;
    solo.replaceChildren(new Option('すべて(ふつうの表示)', ''), ...[...puppet.header.layers].reverse().map(layer => new Option(layer.name, layer.name)));
    solo.value = puppet.header.layers.some(layer => layer.name === before) ? before : '';
    ($('relief') as HTMLInputElement).value = String(this.defaultRelief);
    this.showRelief(false);
    this.data = null;
    let source = keyforms || puppet.header.keyforms;
    if (source) this.load(source); else this.changed();
    this.initial = tuningOf(puppet.header.config);
    let own: any = (puppet.header.config as any)?.tuning || {};
    let labFirst = own.legacy === true ? {} : Object.fromEntries(Object.entries(LAB_DEFAULT).filter(([key]) => !(key in own)));
    this.setTuning({ ...this.initial, ...labFirst, ...(this.pending || {}) });
    this.pending = null;
    let gaze = renderer.gazeInfo, round1 = (value: number) => value.toFixed(0);
    $('gazeinfo').textContent = gaze.map(item => `目${item.side}: 左${round1(item.range.left)} 右${round1(item.range.right)} 上${round1(item.range.up)} 下${round1(item.range.down)} px`
      + (item.shape.seam ? '(白目に虹彩の縁の線が残っているので、小さく抑えています)' : item.shape.hole ? '(虹彩の下の白目が塗られていないので、小さく抑えています)' : item.shape.cutTop || item.shape.cutBottom ? '(虹彩の上か下が切れているので、上下を抑えています)' : '')).join(' / ') || '白目と虹彩が分かれていないので、以前の移動量で動かします';
    let keys = renderer.mouthKeys, found = (list: Float32Array) => 2 < Math.max(...list);
    $('mouthkeys').textContent = keys.length ? '見本: ' + keys.map(key => `${key.name}${key.open === null ? '' : `(${Math.round(key.open * 100)}%)`} 高さ${key.gap.toFixed(0)}`
      + (key.hollow ? ` 歯${found(key.teeth) ? '○' : '×'}舌${found(key.tongue) ? '○' : '×'}下の歯${found(key.lower) ? '○' : '×'}` : '')).join(' / ') : '連続でつなげる口の差分がありません(mouth__closed と、mouth__a などの開いた口が要ります)';
    let bases = puppet.header.layers.filter(layer => layer.sway === 'common');
    $('baseinfo').textContent = bases.length ? `下地: ${bases.map(layer => layer.name).join('、')}` : '下地なし(hair_front_base などの名前か、manifest の "sway": "common" で指定)';
    let views = renderer.hasSides;
    ($('useviews') as HTMLInputElement).disabled = !views;
    $('viewinfo').textContent = views ? `素材あり: ${puppet.header.views.map(view => `${view.target}(左右 ${view.yaw}${view.match?.length ? `・対応点 ${view.match.length}` : ''})`).join('、')}`
      : '素材なし。視点別素材の JSON を、PSD・manifest.json と一緒に選んでください';
    this.applySwitches();
    $('scanresult').textContent = '';
  }

  // キーフォームの JSON を読む。座標は、開いている絵の大きさに直す
  load(source: any): string[] {
    let { data, warnings } = parseKeyforms(source);
    if (data && this.puppet) {
      let { width, height } = this.puppet.header;
      let k = data.canvas ? width / data.canvas[0] : 1;
      if (data.canvas && 0.01 < Math.abs(data.canvas[1] * k / height - 1)) warnings.push('キーフォームの canvas と、絵の縦横比が違います');
      let scale = (value: [number, number]): [number, number] => [round(value[0] * k), round(value[1] * k)];
      let all = (items: { [id: string]: [number, number] }) => Object.fromEntries(Object.entries(items || {}).map(([id, value]) => [id, scale(value)]));
      this.data = {
        ...data, canvas: [width, height], points: data.points.map(point => ({ ...point, at: scale(point.at) })),
        forms: data.forms.map(form => ({ yaw: form.yaw, pitch: form.pitch, offsets: all(form.offsets), positions: all(form.positions) })),
      };
      this.changed();
    }
    if (warnings.length) this.host.message(warnings.join(' / '));
    return warnings;
  }

  refresh() { this.applySwitches(); }

  private applySwitches() {
    if (!this.renderer) return;
    let now = {
      keyforms: checked('usekeys'), solo: ($('solo') as HTMLSelectElement).value || null, views: checked('useviews'),
      // 点の編集中は、補正を登録する角度(最大角)まで動かせるように、制限を外す
      limit: checked('uselimit') && !this.editing, hairBase: checked('hairbase'), ...this.tuning, ...this.extra,
    };
    Object.assign(this.renderer.study, now);
    let modes = COMPARE[($('comparemode') as HTMLSelectElement).value];
    modes.forEach((mode, index) => {
      $('comparename' + index).textContent = mode.label;
      if (this.compared[index]) Object.assign(this.compared[index].study, now, mode.study);
    });
  }

  private showRelief(apply: boolean) {
    let value = Number(($('relief') as HTMLInputElement).value);
    $('reliefvalue').textContent = value.toFixed(2);
    if (apply) for (let item of [this.renderer, ...this.compared]) item?.setRelief(value);
  }

  private changed() {
    for (let item of [this.renderer, ...this.compared]) item?.setKeyforms(this.data);
    let forms = this.data?.forms.map(form => `左右${form.yaw} 上下${form.pitch}`) || [];
    $('keyinfo').textContent = this.data ? `制御点 ${this.data.points.length}、登録した角度 ${forms.length ? forms.join(' / ') : 'なし'}` : '補正なし(標準の変形だけ)';
    this.showPoint();
  }

  private makeTemplate() {
    if (!this.renderer) return;
    let { width, height } = this.puppet.header;
    let points = this.renderer.standardPoints();
    if (this.data) {
      // すでにある点と補正は残し、無い点だけを足す
      let ids = new Set(this.data.points.map(point => point.id));
      this.data.points.push(...points.filter(point => !ids.has(point.id)));
    } else this.data = { format: 'p2d-keyforms', version: 1, canvas: [width, height], points: points, forms: [] };
    ($('editkeys') as HTMLInputElement).checked = true;
    $('editkeys').onchange(null);
    this.changed();
  }

  // ---- 点の編集 ----

  private point(): KeyPoint { return this.data?.points.find(point => point.id === this.selected) || null; }

  private angle(): { yaw: number, pitch: number } {
    let pose = this.renderer.pose;
    return { yaw: Math.round(pose.yaw * 10) / 10 || 0, pitch: Math.round(pose.pitch * 10) / 10 || 0 };
  }

  private atFront(): boolean { let { yaw, pitch } = this.angle(); return !yaw && !pitch; }

  private currentForm(): KeyForm {
    let { yaw, pitch } = this.angle();
    return this.data?.forms.find(form => Math.abs(form.yaw - yaw) < 0.06 && Math.abs(form.pitch - pitch) < 0.06) || null;
  }

  // いまの角度の form。無ければ、いま見えている補正(補間した値)を写して作るので、作っただけでは形は変わらない
  private ensureForm(): KeyForm {
    let form = this.currentForm();
    if (form || this.atFront()) return form;
    let offsets: { [id: string]: [number, number] } = {};
    for (let point of this.data.points) {
      let [x, y] = this.renderer.correction(point.target, point.at[0], point.at[1]);
      if (0.05 < Math.hypot(x, y)) offsets[point.id] = [round(x), round(y)];
    }
    form = { ...this.angle(), offsets: offsets, positions: {} };
    this.data.forms.push(form);
    return form;
  }

  private write(form: KeyForm, point: KeyPoint, dx: number, dy: number) {
    form.offsets = form.offsets || {};
    form.offsets[point.id] = [round(dx), round(dy)];
    delete form.positions?.[point.id];
    this.changed();
  }

  // 画面の位置 → 絵の座標
  private locate(event: PointerEvent): [number, number] {
    let overlay = $('overlay') as HTMLCanvasElement, box = overlay.getBoundingClientRect(), pose = this.renderer.pose;
    return [((event.clientX - box.left) * overlay.width / box.width - pose.x) / pose.scale, ((event.clientY - box.top) * overlay.height / box.height - pose.y) / pose.scale];
  }

  private grab(event: PointerEvent) {
    if (!this.renderer) return;
    let [x, y] = this.locate(event);
    if (this.adding) {
      this.adding = false;
      let { width, height } = this.puppet.header, target = ($('target') as HTMLSelectElement).value;
      this.data = this.data || { format: 'p2d-keyforms', version: 1, canvas: [width, height], points: [], forms: [] };
      let number = 1;
      while (this.data.points.some(point => point.id === `${target}_p${number}`)) number++;
      this.selected = `${target}_p${number}`;
      this.data.points.push({ id: this.selected, target: target, at: [round(x), round(y)] });
      this.host.message('');
      this.changed();
      return;
    }
    let reach = 14 * (window.devicePixelRatio || 1) / this.renderer.pose.scale, best: KeyPoint = null;
    for (let point of this.data?.points || []) {
      let [px, py] = this.renderer.place(point.target, point.at[0], point.at[1]), distance = Math.hypot(px - x, py - y);
      if (distance < reach) { reach = distance; best = point; }
    }
    this.selected = best?.id || null;
    this.dragging = !!best;
    if (best) (event.target as HTMLElement).setPointerCapture(event.pointerId);
    this.showPoint();
  }

  private drag(event: PointerEvent) {
    let point = this.point();
    if (!point) return;
    let [x, y] = this.locate(event);
    if (this.atFront()) {
      point.at = [round(x), round(y)]; // 正面では、点の置き場所そのものを動かす
      this.changed();
      return;
    }
    let form = this.ensureForm();
    let [px, py] = this.renderer.place(point.target, point.at[0], point.at[1]);
    let [cx, cy] = this.renderer.correction(point.target, point.at[0], point.at[1]);
    let follow = this.renderer.standard(point.target, point.at[0], point.at[1], 0, 0)[2];
    this.write(form, point, cx + (x - px) / Math.max(0.2, follow), cy + (y - py) / Math.max(0.2, follow));
    this.renderer.refreshKeyforms(); // 次に描く前にもう一度動かされても、ずれないようにする
  }

  private showPoint() {
    let point = this.point();
    $('pointname').textContent = point ? `${point.id}(${point.target}、正面 ${point.at.join(', ')})` : '点を選んでいません';
    let offset = point && this.currentForm()?.offsets?.[point.id];
    ($('dx') as HTMLInputElement).value = offset ? String(offset[0]) : '';
    ($('dy') as HTMLInputElement).value = offset ? String(offset[1]) : '';
  }

  // ---- 参考絵 ----

  async addReference(file: File) {
    if (!this.renderer) return;
    let angle = this.angle();
    try {
      let image = await createImageBitmap(file);
      this.references = this.references.filter(item => item.yaw !== angle.yaw || item.pitch !== angle.pitch);
      this.references.push({ ...angle, image: image });
      this.host.message(`参考絵を、左右 ${angle.yaw}・上下 ${angle.pitch} の絵として重ねます(この角度の近くでだけ見えます)`);
    } catch (e) { this.host.message('参考絵を読めませんでした'); }
  }

  // ---- 比較 ----

  // 3つの状態を、同じ動き・同じ時刻で描く
  drawCompare(motion: FaceMotion, view: PuppetView, manual: { [name: string]: number }) {
    if (!checked('compare') || !this.renderer) return;
    if (!this.compared.length) {
      this.compared = [0, 1, 2].map(() => {
        let renderer = new PuppetRenderer(this.puppet);
        renderer.setRelief(this.renderer.pose.relief);
        renderer.setKeyforms(this.data);
        return renderer;
      });
      this.applySwitches();
    }
    let ratio = Math.min(2, window.devicePixelRatio || 1);
    this.compared.forEach((renderer, index) => {
      let canvas = $('compare' + index) as HTMLCanvasElement, box = canvas.getBoundingClientRect();
      let width = Math.max(1, Math.round(box.width * ratio)), height = Math.max(1, Math.round(box.height * ratio));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      renderer.draw(canvas, motion, view, manual);
      let { asked, used, reason } = renderer.deformation, mode = COMPARE[($('comparemode') as HTMLSelectElement).value][index];
      if ('hybrid' in mode.study) { // 頼んだ動かし方が使えず、別の動かし方になっているときは、見出しに出す
        let text = mode.label + (asked === used ? '' : `(使えないので ${used} で表示: ${reason})`);
        if ($('comparename' + index).textContent !== text) $('comparename' + index).textContent = text;
      }
    });
  }

  // 固有の奥行きを、並べて比べる描画器にも渡す
  setDepth(source: any) { for (let item of this.compared) item.setDepthProfile(source); }

  closeCompare() {
    for (let item of this.compared) item.release();
    this.compared = [];
  }

  // ---- 口 ----

  // 口の研究欄のつまみを、動きと表情に足す
  driveMouth(motion: FaceMotion, manual: { [name: string]: number }, time: number): { [name: string]: number } {
    let number = (id: string) => Number(($(id) as HTMLInputElement).value), choice = (id: string) => ($(id) as HTMLSelectElement).value;
    let t = time * number('mouthpace'), auto = choice('mouthauto'), add: { [name: string]: number } = {};
    let peak = number('mouthopen') / 100 || (auto ? 1 : 0);
    if (auto === 'loop') add[choice('mouthvowel')] = peak * (0.5 - 0.5 * Math.cos(t * Math.PI * 2 / 3));
    else if (auto === 'fast') add[choice('mouthvowel')] = peak * (0.5 - 0.5 * Math.cos(t * Math.PI * 2 * 5));
    else if (auto === 'vowels') {
      let names = ['aa', 'ih', 'ou', 'ee', 'oh'], step = t / 0.6, index = Math.floor(step), part = Math.min(1, (step - index) * 2);
      add[names[index % 5]] = peak * part;
      add[names[(index + 4) % 5]] = peak * (1 - part);
    } else if (auto === 'talk') {
      // 音節ごとに母音と大きさを変え、ときどき黙る
      let step = t * 6, index = Math.floor(step), random = (seed: number) => { let value = Math.sin(seed * 12.9898) * 43758.5453; return value - Math.floor(value); };
      if (index % 24 < 17) add[['aa', 'ih', 'ou', 'ee', 'oh'][Math.floor(random(index) * 5)]] = peak * (0.4 + 0.6 * random(index + 99)) * Math.sin((step - index) * Math.PI);
    } else if (peak) add[choice('mouthvowel')] = peak;
    for (let name of Object.keys(add)) motion.expressions[name] = Math.max(motion.expressions[name] || 0, add[name]);
    let form = number('mouthform');
    return form ? { ...manual, [0 < form ? 'happy_mouth' : 'sad_mouth']: Math.abs(form) } : manual;
  }

  private drawMouth(context: CanvasRenderingContext2D, pose: PuppetRenderer['pose']) {
    let meshes = this.renderer.mouthMeshes, info = this.renderer.mouthInfo;
    $('mouthinfo').textContent = info ? `実際の開き ${Math.round(info.open * 100)}% — ` + [...info.weights].filter(item => 0.005 < item[1]).sort((a, b) => b[1] - a[1]).map(([key, weight]) => `${key.name} ${Math.round(weight * 100)}%`).join('、') : '連続でつなぐ描き方を使っていません';
    if (!meshes) return;
    let { base, teeth } = meshes, width = base.columns + 1, ratio = window.devicePixelRatio || 1;
    let at = (row: number, column: number): [number, number] => { let i = (row * width + column) * 2; return [pose.x + base.moved[i] * pose.scale, pose.y + base.moved[i + 1] * pose.scale]; };
    let trace = (row: number, back = false) => { for (let c = 1; c < width - 1; c++) context.lineTo(...at(row, back ? width - 1 - c : c)); };
    if (checked('mouthmask')) {
      context.fillStyle = 'rgba(0, 190, 255, .45)';
      context.beginPath(); trace(2); trace(7, true); context.fill();
    }
    if (checked('mouthmesh')) {
      for (let [mesh, color] of [[base, 'rgba(0, 110, 255, .6)'], [teeth, 'rgba(255, 120, 0, .8)']] as [typeof base, string][]) {
        if (!mesh) continue;
        context.strokeStyle = color; context.lineWidth = 0.7; context.beginPath();
        for (let t = 0; t * 3 < mesh.index.length; t++) for (let k = 0; k < 4; k++) {
          let i = mesh.index[t * 3 + k % 3] * 2, x = pose.x + mesh.moved[i] * pose.scale, y = pose.y + mesh.moved[i + 1] * pose.scale;
          if (k) context.lineTo(x, y); else context.moveTo(x, y);
        }
        context.stroke();
      }
    }
    if (checked('mouthlines')) {
      context.lineWidth = 1.5 * ratio;
      for (let [row, color] of [[1, '#0050ff'], [8, '#0050ff'], [3, '#ff8800'], [4, '#ff00aa'], [6, '#00a050']] as [number, string][]) {
        context.strokeStyle = color; context.beginPath(); trace(row); context.stroke();
      }
      for (let [row, column] of [[1, 1], [1, 17], [1, 1 + COLUMNS / 2], [1, COLUMNS - 15], [1, COLUMNS + 1], [8, 17], [8, 1 + COLUMNS / 2], [8, COLUMNS - 15]]) {
        context.fillStyle = '#0050ff'; context.strokeStyle = '#fff';
        context.beginPath(); context.arc(...at(row, column), 4 * ratio, 0, Math.PI * 2); context.fill(); context.stroke();
      }
    }
  }

  // ---- 重ね描き ----

  private shownAngle = '';

  draw(now: number) {
    let overlay = $('overlay') as HTMLCanvasElement, stage = $('stage') as HTMLCanvasElement;
    if (overlay.width !== stage.width || overlay.height !== stage.height) { overlay.width = stage.width; overlay.height = stage.height; }
    let context = overlay.getContext('2d');
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, overlay.width, overlay.height);
    if (!this.renderer) return;
    let pose = this.renderer.pose, ratio = window.devicePixelRatio || 1;
    let angle = this.angle();

    let reference = this.references.find(item => Math.abs(item.yaw - angle.yaw) <= 3 && Math.abs(item.pitch - angle.pitch) <= 3);
    if (reference) {
      context.globalAlpha = Number(($('refalpha') as HTMLInputElement).value) / 100;
      context.drawImage(reference.image, pose.x, pose.y, this.puppet.header.width * pose.scale, this.puppet.header.height * pose.scale);
      context.globalAlpha = 1;
    }

    this.drawMouth(context, pose);
    this.overlay?.(context);
    let showMesh = checked('showmesh'), showFold = checked('showfold');
    if (showMesh || showFold) this.drawMeshes(context, pose, showMesh, showFold, now);
    else $('foldinfo').textContent = '';

    if (this.editing) {
      for (let point of this.data?.points || []) {
        let [x, y] = this.renderer.place(point.target, point.at[0], point.at[1]);
        let [sx, sy] = this.renderer.standard(point.target, point.at[0], point.at[1], pose.yaw, pose.pitch);
        let to = (px: number, py: number): [number, number] => [pose.x + px * pose.scale, pose.y + py * pose.scale];
        context.strokeStyle = context.fillStyle = colorOf(point.target);
        context.lineWidth = 1.5 * ratio;
        context.beginPath(); // 標準の変形での位置から、補正した位置までの線
        context.moveTo(...to(sx, sy));
        context.lineTo(...to(x, y));
        context.stroke();
        context.beginPath();
        context.arc(...to(x, y), (point.id === this.selected ? 7 : 4.5) * ratio, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = '#fff';
        context.stroke();
        if (point.id === this.selected) {
          context.font = `${12 * ratio}px sans-serif`;
          context.lineWidth = 3 * ratio;
          let [tx, ty] = to(x, y);
          context.strokeText(point.id, tx + 10 * ratio, ty - 6 * ratio);
          context.fillText(point.id, tx + 10 * ratio, ty - 6 * ratio);
        }
      }
    }

    let form = this.currentForm();
    let state = this.atFront() ? '正面(補正は常に 0)' : !this.data?.forms.length ? '標準の変形だけ' : !checked('usekeys') ? '補正を切っています'
      : form ? '登録した角度' : '登録した角度の間を補間';
    $('angleinfo').textContent = `左右 ${pose.yaw.toFixed(1)}°(基準 ${pose.yawMax.toFixed(0)}) / 上下 ${pose.pitch.toFixed(1)}°(基準 ${pose.pitchMax.toFixed(0)}) / 傾き ${pose.roll.toFixed(1)}° — ${state}`;
    let key = `${angle.yaw}/${angle.pitch}`;
    if (key !== this.shownAngle && document.activeElement?.id !== 'dx' && document.activeElement?.id !== 'dy') { this.shownAngle = key; this.showPoint(); }
  }

  private drawMeshes(context: CanvasRenderingContext2D, pose: PuppetRenderer['pose'], showMesh: boolean, showFold: boolean, now: number) {
    let solo = ($('solo') as HTMLSelectElement).value, notes: string[] = [], folds = 0, smallest = Infinity;
    for (let { layer, mesh, visible } of this.renderer.meshes) {
      let moved = mesh.moved, index = mesh.index;
      let trace = (t: number) => {
        for (let k = 0; k < 4; k++) {
          let i = index[t * 3 + k % 3] * 2, x = pose.x + moved[i] * pose.scale, y = pose.y + moved[i + 1] * pose.scale;
          if (k) context.lineTo(x, y); else context.moveTo(x, y);
        }
      };
      // 網目は、1枚だけの表示ならそのレイヤー、ふつうの表示なら顔のものを描く(全部を描くと見分けられない)
      if (showMesh && (solo || layer.role === 'face')) {
        context.strokeStyle = 'rgba(0, 110, 255, .55)';
        context.lineWidth = 1;
        context.beginPath();
        for (let t = 0; t * 3 < index.length; t++) trace(t);
        context.stroke();
      }
      if (!showFold) continue;
      let report = inspectMesh(mesh, visible);
      for (let [list, color] of [[report.squeezed, 'rgba(255, 190, 0, .6)'], [report.folded, 'rgba(255, 0, 0, .85)']] as [number[], string][]) {
        if (!list.length) continue;
        context.fillStyle = context.strokeStyle = color;
        context.lineWidth = 1.5;
        context.beginPath();
        for (let t of list) trace(t);
        context.fill();
        context.stroke();
      }
      folds += report.folded.length;
      smallest = Math.min(smallest, report.smallest);
      if (report.folded.length) notes.push(`${layer.name} ${report.folded.length}`);
    }
    if (200 < now - this.checkedAt) {
      this.checkedAt = now;
      $('foldinfo').textContent = showFold ? `裏返り(赤)${folds} 個${notes.length ? '(' + notes.join('、') + ')' : ''}、いちばん潰れた所の面積比 ${Number.isFinite(smallest) ? smallest.toFixed(2) : '—'}(黄は 0.2 未満)` : '';
    }
  }

  // 左右・上下を組み合わせた 45 通りで、描いた全レイヤーの網目を調べる
  scan() {
    if (!this.renderer) return;
    let canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    let layers = new Map<string, { folds: number, smallest: number, at: string }>();
    for (let i = -4; i <= 4; i++) {
      for (let j = -2; j <= 2; j++) {
        let motion = { blinkLeft: 0, blinkRight: 0, expressions: {}, eyeYaw: 0, eyePitch: 0, headYaw: i * 7.5, headPitch: j * 10, headRoll: 0 };
        this.renderer.draw(canvas, motion, { zoom: 0, time: 0, delta: 0.001 });
        let pose = this.renderer.pose;
        for (let { layer, mesh, visible } of this.renderer.meshes) {
          let report = inspectMesh(mesh, visible), item = layers.get(layer.name) || { folds: 0, smallest: Infinity, at: '' };
          item.folds += report.folded.length;
          if (report.smallest < item.smallest) { item.smallest = report.smallest; item.at = `左右${pose.yaw.toFixed(0)} 上下${pose.pitch.toFixed(0)}`; }
          layers.set(layer.name, item);
        }
      }
    }
    let list = [...layers].sort((a, b) => a[1].smallest - b[1].smallest), total = list.reduce((sum, item) => sum + item[1].folds, 0);
    $('scanresult').textContent = `45 通りの角度(${this.renderer.study.limit ? 'いまの可動範囲' : '制限なし'})で、裏返り ${total} 個(${list.filter(item => item[1].folds).length} 枚のレイヤー)。潰れの大きい順: `
      + list.slice(0, 5).map(([name, item]) => `${name} ${item.smallest.toFixed(2)}${item.folds ? `・裏返り${item.folds}` : ''}(${item.at})`).join('、');
    return { total: total, layers: list };
  }
}

function round(value: number): number { return Math.round(value * 10) / 10; }
