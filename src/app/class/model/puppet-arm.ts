// 腕の動き(E13 の 2 段階目)。PSD で腕が上腕と前腕に分かれているとき、肩とひじを中心に、形を変えずに回す。
//   レイヤーの名前: arm_upper_L / arm_lower_L など(上腕・前腕、upper_arm・forearm でもよい)。回る中心は manifest の root_anchor
//   角度の元: 姿勢としぐさ(BodyPose の armOut・elbowIn)と、体の動きに遅れてついてくる揺れ(armSwing)
//   手のポーズ(E15): 非表示の arm_lower_L__wave のような絵があれば、しぐさの間だけ、前腕と入れ替えて、ひじで回す
// 分かれていない絵では何もしない。
import { Follower } from './puppet-bounce';
import { PuppetLayer, PuppetSide, variantOf } from './puppet-format';

export interface ArmJoint {
  side: PuppetSide;
  part: 'upper' | 'lower';
  shoulder: { x: number, y: number };
  elbow: { x: number, y: number };
  cut: number; // 腕が絵の下端で切れているとき、その高さ。切り口を浮かせないために使う。切れていなければ 0
  wrist?: Wrist; // 手首(E16)。手のポーズの絵だけ。絵を手首で曲げる
  handName?: string; // 手のポーズの絵の名前(wave など)
  piece?: HandPiece; // 手のポーズが肘・袖・カフス・手に分かれているとき(E17)の、この絵の部分と、各関節
}
// 手のポーズを分けた絵(E17): wave_elbow_L / wave_sleeve_L / wave_cuff_L / wave_hand_L。それぞれの root_anchor が回る中心
export type PieceKind = 'upper' | 'elbow' | 'sleeve' | 'cuff' | 'hand';
export interface HandPiece {
  kind: PieceKind; elbow: { x: number, y: number }; cuff: { x: number, y: number }; hand: { x: number, y: number };
  // 上げた上腕の絵(arm_upper_L__wave)があるとき(E18): その絵は、肩から腕を上げた形で描いてある。
  //   drawn: 普通の腕(下がった形)から、その形まで肩で回した角度(度。時計回りが正)
  //   flat: 肩を戻したとき、前腕を普通の前腕の向きにそろえる、肘での回転(度。負が反時計回り)
  drawn?: number; flat?: number;
  // 肘のなめらかな曲げ(E19): 肘を通り、上腕側と前腕側を分ける線に垂直な向き(前腕側が正)と、曲げが移り変わる幅の半分(px)
  bend?: { mx: number, my: number, z: number, bx: number, by: number, len: number }; // bx, by: 肘から袖口への向き(単位ベクトル)
  // 肩のなめらかな曲げ(E20): 肩から肘への向き(単位ベクトル)と、曲げが移り変わる幅の半分(px)。肩より胴の側は、腕を上げても動かさない
  shoulder?: { ux: number, uy: number, z: number };
}
const PIECE_NAME = /^(.+)_(elbow|sleeve|cuff|hand)_([LR])$/;
const bearing = (dx: number, dy: number) => Math.atan2(dx, -dy) * 180 / Math.PI; // 真上を 0、時計回りを正とした向き(度)
const wrap = (degrees: number, low: number) => ((degrees - low) % 360 + 360) % 360 + low; // low 以上 low+360 未満にする
export function isHandPiece(name: string): boolean { return PIECE_NAME.test(name.normalize('NFKC').split('/').pop()); }
const ELBOW_SHARE = 0.5; // 肘の部分は、袖の回転の半分だけ回す(上腕と袖のつなぎ目をなだらかにする)
const SHOULDER_HALF = 0.16; // 肩の曲げが移り変わる幅の半分(肩から肘までの長さの割合)
const FORESHORTEN = 0.35; // 前腕を倒している途中(カメラの方へ向く形)で、前腕を縮める最大の割合。腕が横へ長く突き出て見えないようにする
const BEND_HALF = 0.15;
const SWING_ZONE = 0.3; // 前腕の往復(swing)を曲げる幅は、肘の曲げ(BEND_HALF)のこの割合。往復では袖がゴムのように歪まず、ほぼ剛体で回る(E23) // 肘の曲げが移り変わる幅の半分(肘から袖口までの長さの割合)
const CUFF_SHARE = 0.1;  // カフスは、手の回転の 1/10 だけ手首で回る
// 手のポーズの絵の手首: 中心と、ひじから指先への向き(単位ベクトル)、ひじからの長さ
export interface Wrist { x: number; y: number; ux: number; uy: number; elbow: { x: number, y: number }; length: number; }
const WRIST_AT = 0.72; // ひじから指先までのうち、手首がある位置(カフの所)
const WRIST_SPAN = [0.55, 0.78]; // 手首で曲がり始める所と、手と一緒に回りきる所(ひじからの割合)
// しぐさが出す手のポーズ
export interface HandPose {
  name: string;  // 絵の名前の「__」より後ろ(wave など)
  show: number;  // 入れ替えの割合。0 で普通の前腕、1 で手のポーズの絵
  turn: number;  // 手のポーズの絵を、ひじで外へ倒す角度(度)
  upper: number; // 上腕を外へ開く角度(度)
  lift: number;  // 入れ替えの前に、普通の前腕を外へ振り上げる割合
  wrist?: number; // 手首で手を倒す角度(度。turn と同じ向き。手が前腕より遅れる/振る分)
  // 上げた上腕の絵があるとき(E18)は、次の 3 つで動かす。上の turn・upper・lift は使わない
  raise?: number; // 腕を上げる割合。0 で下がった腕、1 で絵に描いてある上げた形(行き過ぎて 1 を超えてよい)
  fold?: number;  // 前腕を倒す割合。0 で絵に描いてある立てた形、1 で下がった腕の向き
  swing?: number; // 前腕の往復(度。倒す向きが正)
  raisedWrist?: number; // 手首の角度(度)。この 3 つで動かすときは wrist のかわりに使う
}
export interface ArmAngles { upper: number; lower: number; wrist?: number; raise?: number; fold?: number; swing?: number; sway?: number; } // sway: 前腕の袖が、慣性で遅れて振れる角度(度) // 画面で時計回りの度。lower は上腕に対する角度

// 描き足しを頼んでいる範囲(外向きが正。度)
export const ARM_LIMIT = { upper: [-8, 15], lower: [-20, 15] };
// 範囲の 6 割まではそのまま、そこから先はゆるやかに止める
function ease(value: number, range: number[]): number {
  let end = value < 0 ? range[0] : range[1], t = value / end;
  return t <= 0.6 ? value : end * (0.6 + 0.4 * Math.tanh((t - 0.6) / 0.4));
}

export function armPartOf(layer: PuppetLayer): 'upper' | 'lower' | '' {
  if (layer.role !== 'body' || layer.hidden || !layer.side) return '';
  let name = layer.name.split('/').pop();
  if (/arm_?upper|upper_?arm|上腕|二の腕/i.test(name)) return 'upper';
  return /arm_?lower|lower_?arm|forearm|前腕/i.test(name) ? 'lower' : '';
}

// 回る中心がそろっている腕だけを使う。上腕だけの絵では、腕全体を肩で回す
export function armJoints(layers: PuppetLayer[], bottom: number): Map<PuppetLayer, ArmJoint> {
  let joints = new Map<PuppetLayer, ArmJoint>();
  for (let side of ['L', 'R'] as PuppetSide[]) {
    let find = (part: string) => layers.filter(layer => layer.side === side && armPartOf(layer) === part);
    let uppers = find('upper'), lowers = find('lower'), shoulder = uppers.find(layer => layer.root)?.root, elbow = lowers.find(layer => layer.root)?.root;
    if (!shoulder || lowers.length && !elbow) continue;
    let end = Math.max(...[...uppers, ...lowers].map(layer => layer.y + layer.h)), cut = bottom - 0.01 * bottom < end ? end : 0;
    for (let layer of [...uppers, ...lowers]) joints.set(layer, { side: side, part: uppers.includes(layer) ? 'upper' : 'lower', shoulder: shoulder, elbow: elbow || shoulder, cut: cut });
  }
  return joints;
}

// 手のポーズの絵。回る中心が無ければ、普通の前腕のひじを使う。分かれた腕が無い側では使えない
export function handJoints(layers: PuppetLayer[], joints: Map<PuppetLayer, ArmJoint>): Map<PuppetLayer, ArmJoint> {
  let hands = new Map<PuppetLayer, ArmJoint>();
  // 分けた絵(E17)。4 枚そろっていれば、同じ名前の 1 枚の絵(arm_lower_L__wave)より先に使う
  let sets = new Map<string, { [kind: string]: PuppetLayer }>();
  for (let layer of layers) {
    let match = layer.hidden && PIECE_NAME.exec(layer.name.normalize('NFKC').split('/').pop());
    if (!match) continue;
    let key = match[1] + '_' + match[3];
    sets.set(key, { ...(sets.get(key) || {}), [match[2]]: layer });
  }
  // 上げた上腕の絵(arm_upper_L__wave)も、同じ組に入れる
  for (let layer of layers) {
    let variant = layer.hidden && layer.side && variantOf(layer.name);
    if (variant && armPartOf({ ...layer, hidden: false }) === 'upper') sets.set(variant.variant + '_' + layer.side, { ...(sets.get(variant.variant + '_' + layer.side) || {}), upper: layer });
  }
  let whole = new Set<string>();
  for (let [key, set] of sets) {
    let side = key.slice(-1) as PuppetSide, base = [...joints.values()].find(joint => joint.side === side && joint.part === 'lower');
    if (!base || !set.elbow || !set.sleeve || !set.cuff || !set.hand || !set.sleeve.root || !set.cuff.root || !set.hand.root) continue;
    let piece: Omit<HandPiece, 'kind'> = { elbow: set.sleeve.root, cuff: set.cuff.root, hand: set.hand.root };
    if (set.upper?.root) {
      // 上げた形から、普通の腕(下がった形)へ戻すのに要る回転を、絵の位置から求める
      let normal = [...joints.keys()].find(item => item.side === side && joints.get(item).part === 'lower');
      let toward = (from: { x: number, y: number }, to: { x: number, y: number }) => bearing(to.x - from.x, to.y - from.y);
      let drawn = wrap(toward(base.shoulder, piece.elbow) - toward(base.shoulder, base.elbow), -180);
      let hang = toward(base.elbow, { x: normal.x + normal.w / 2, y: normal.y + normal.h }), stood = toward(piece.elbow, piece.cuff) - drawn;
      // 肘の曲げは、上腕と前腕を分ける線のまわりで、角度をなだらかに移す(部品の継ぎ目でなく、絵の中で曲げる)
      let a = { x: base.shoulder.x - piece.elbow.x, y: base.shoulder.y - piece.elbow.y }, b = { x: piece.cuff.x - piece.elbow.x, y: piece.cuff.y - piece.elbow.y };
      let la = Math.hypot(a.x, a.y) || 1, lb = Math.hypot(b.x, b.y) || 1, mx = b.x / lb - a.x / la, my = b.y / lb - a.y / la, lm = Math.hypot(mx, my);
      let ls = Math.hypot(piece.elbow.x - base.shoulder.x, piece.elbow.y - base.shoulder.y) || 1;
      piece = { ...piece, drawn: drawn, flat: wrap(hang - stood, -360), shoulder: { ux: (piece.elbow.x - base.shoulder.x) / ls, uy: (piece.elbow.y - base.shoulder.y) / ls, z: SHOULDER_HALF * ls }, ...(lm > 1e-3 ? { bend: { mx: mx / lm, my: my / lm, z: BEND_HALF * lb, bx: b.x / lb, by: b.y / lb, len: lb } } : {}) };
    }
    for (let kind of Object.keys(set) as PieceKind[]) hands.set(set[kind], { ...base, side: side, elbow: piece.elbow, cut: 0, handName: key.slice(0, -2), piece: { kind: kind, ...piece } });
    whole.add(key.slice(0, -2) + '_' + side);
  }
  for (let layer of layers) {
    if (!layer.hidden || !layer.side || !variantOf(layer.name) || armPartOf({ ...layer, hidden: false }) !== 'lower') continue;
    let base = [...joints.values()].find(joint => joint.side === layer.side && joint.part === 'lower');
    if (!base || whole.has(variantOf(layer.name).variant + '_' + layer.side)) continue;
    let elbow = layer.root || base.elbow, tip = { x: layer.x + layer.w / 2, y: layer.y }, length = Math.hypot(tip.x - elbow.x, tip.y - elbow.y) || 1;
    let ux = (tip.x - elbow.x) / length, uy = (tip.y - elbow.y) / length; // 絵は上向きに描いてある。ひじから上端の中央を指先とする
    hands.set(layer, { ...base, elbow, cut: 0, handName: variantOf(layer.name).variant, wrist: { x: elbow.x + ux * length * WRIST_AT, y: elbow.y + uy * length * WRIST_AT, ux, uy, elbow, length } });
  }
  return hands;
}

// 手振りの疑似物理(E22)。ばね(ばねの硬さ f と減衰 z)で、腕を上げる・肘を倒す・前腕を振る・手首の動きを少しずつ遅らせ、止まるときに行き過ぎさせる。
// 袖は前腕の角速度の逆向きへ振れ、遅れて戻る(慣性)。髪には、腕を上げる速さを渡す(hairKick)。どれも力 0 で、そのままの値を返す
export class HandPhysics {
  raise = 0; fold = 0; swing = 0; wrist = 0; sway = 0;
  kick = 0; // 腕を上げる速さ(1 秒あたりの raise の変化。上げるとき正)
  private raises = new Follower(3.4, 0.62);
  private folds = new Follower(2.6, 0.5);
  private swings = new Follower(4.2, 0.55);
  private wrists = new Follower(5.2, 0.5);
  private sways = new Follower(3.2, 0.35);
  private last: { fold: number, swing: number, raise: number } = null;
  private started = false;
  reset() {
    for (let item of [this.raises, this.folds, this.swings, this.wrists, this.sways]) item.reset();
    this.raise = this.fold = this.swing = this.wrist = this.sway = this.kick = 0; this.last = null; this.started = false;
  }
  // pose: 目標(手のポーズ)。strength: ばねの遅れを掛ける強さ(0 で目標のまま)、sleeve: 袖の慣性の強さ
  step(delta: number, pose: HandPose, strength: number, sleeve: number, flat: number) {
    let dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0.033, count = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / count;
    let goal = { raise: pose.raise ?? 1, fold: pose.fold ?? 0, swing: pose.swing ?? 0, wrist: pose.raisedWrist ?? (pose.wrist || 0) };
    if (!this.started) { // 入ってくるとき、ばねを目標の位置から始める(いきなり飛ばない)
      this.raises.at = goal.raise; this.folds.at = goal.fold; this.swings.at = goal.swing; this.wrists.at = goal.wrist; this.started = true;
    }
    let before = this.raise, angle = (fold: number, swing: number) => (fold * Math.abs(flat) + swing);
    let from = angle(this.fold, this.swing);
    for (let i = 0; i < count; i++) {
      this.raises.step(goal.raise, h); this.folds.step(goal.fold, h); this.swings.step(goal.swing, h); this.wrists.step(goal.wrist, h);
    }
    let mix = (goalValue: number, follower: Follower) => goalValue + Math.min(2, Math.max(0, strength)) * (follower.at - goalValue);
    this.raise = mix(goal.raise, this.raises); this.fold = mix(goal.fold, this.folds); this.swing = mix(goal.swing, this.swings); this.wrist = mix(goal.wrist, this.wrists);
    this.kick = dt > 0 ? (this.raise - before) / dt : 0;
    // 袖: 前腕が回る向きと逆へ遅れて振れ、ばねで戻る
    let speed = dt > 0 ? (angle(this.fold, this.swing) - from) / dt : 0, push = Math.max(-3, Math.min(3, -speed * 0.014)) * Math.min(2, Math.max(0, sleeve));
    for (let i = 0; i < count; i++) this.sways.step(push, h);
    this.sway = this.sways.at;
  }
}

// 体に遅れてついてくる腕の揺れ
export class Arms {
  swing = 0; // 左右の腕が同じ向きに振れる角度(時計回りの度)
  trail = 0; // 前腕が、上腕からさらに遅れる角度
  float = 0; // 弾みで、腕が外へ浮く角度
  private swings = new Follower(1.5, 0.5);
  private trails = new Follower(1.6, 0.4);
  private floats = new Follower(2.4, 0.6);

  get moving(): boolean { return !!(this.swing || this.trail || this.float); }
  reset() {
    for (let item of [this.swings, this.trails, this.floats]) item.reset();
    this.swing = this.trail = this.float = 0;
  }

  // hem: 裾の遅れ(度。puppet-body.ts)、lean: 体の傾き(度)、lag: 弾みで毛先が余分に動く高さ(puppet-bounce.ts)
  step(delta: number, strength: number, hem: number, lean: number, lag: number) {
    let dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0.033, count = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / count;
    let finite = (value: number) => Number.isFinite(value) ? value : 0;
    // 体が右を向くと袖は左へ残る。体が傾いても、腕はまっすぐ下がろうとする
    let goal = (finite(hem) * -0.22 - finite(lean) * 0.33) * strength, lift = Math.max(-1.5, Math.min(4, finite(lag) * 0.2)) * strength;
    for (let i = 0; i < count; i++) {
      this.swings.step(goal, h);
      this.trails.step(this.swings.at, h);
      this.floats.step(lift, h);
    }
    this.swing = this.swings.at;
    this.trail = (this.trails.at - this.swings.at) * 0.9;
    this.float = this.floats.at;
    if (!goal && !lift && Math.abs(this.swing) + Math.abs(this.trail) + Math.abs(this.float) < 0.01) this.reset(); // 止まったら、ちょうど 0 にする
  }
}

// 姿勢(外へ armOut、ひじを内へ elbowIn)と揺れを合わせ、範囲に収めた角度にする
export function armAngles(side: PuppetSide, armOut: number, elbowIn: number, arms: { swing: number, trail: number, float: number }): ArmAngles {
  let out = side === 'L' ? 1 : -1; // 向かって左の腕は、時計回りが外
  return {
    upper: out * ease(armOut + arms.float + out * arms.swing, ARM_LIMIT.upper),
    lower: out * ease(-elbowIn + arms.float * 0.5 + out * arms.trail, ARM_LIMIT.lower),
  };
}

function turn(center: { x: number, y: number }, degrees: number, out: number[]) {
  let a = degrees * Math.PI / 180, dx = out[0] - center.x, dy = out[1] - center.y;
  out[0] = center.x + dx * Math.cos(a) - dy * Math.sin(a);
  out[1] = center.y + dx * Math.sin(a) + dy * Math.cos(a);
}

// (x, y) は元の位置、out はほかの動きを掛けた後の位置
export function bendArm(joint: ArmJoint, angles: ArmAngles, x: number, y: number, out: number[]) {
  if (joint.part === 'upper') { turn(joint.shoulder, angles.upper, out); return; }
  if (joint.piece) {
    // 肘・袖・カフス・手は、それぞれの支点で回す。手は袖口に、袖口は袖に、袖は上腕についていく
    let { kind, elbow, cuff, hand, drawn, flat, bend, shoulder } = joint.piece, wrist = angles.wrist || 0, lower = angles.lower, upper = angles.upper, swung = 0;
    if (drawn !== undefined) {
      // 上げた上腕の絵(E18): 肩で、描いた形から下がった形へ戻した分だけ回し、前腕は肘で、立てた形から倒した分だけ回す
      let toward = Math.sign(flat) || -1;
      upper = -(1 - (angles.raise ?? 1)) * drawn;
      lower = toward * (angles.fold || 0) * Math.abs(flat);
      swung = toward * (angles.swing || 0);
      wrist *= toward;
    }
    if (kind === 'hand') turn(hand, wrist, out);
    if (kind === 'hand' || kind === 'cuff') turn(cuff, wrist * CUFF_SHARE, out);
    if (bend) {
      // 肘のなめらかな曲げ: 上腕側は曲げず、前腕側は全部曲げ、間は曲げる角度をなだらかに移す(どの部品も同じ式なので、継ぎ目がずれない)
      let t = Math.min(1, Math.max(0, ((x - elbow.x) * bend.mx + (y - elbow.y) * bend.my + bend.z) / (2 * bend.z)));
      turn(elbow, lower * t * t * (3 - 2 * t), out);
      if (swung) { // 往復は、狭い幅で曲げる
        let n = Math.min(1, Math.max(0, ((x - elbow.x) * bend.mx + (y - elbow.y) * bend.my + bend.z * SWING_ZONE) / (2 * bend.z * SWING_ZONE)));
        turn(elbow, swung * n * n * (3 - 2 * n), out);
      }
    } else if (kind !== 'upper') turn(elbow, (lower + swung) * (kind === 'elbow' ? ELBOW_SHARE : 1), out);
    let beta = 1;
    if (bend) {
      let t = Math.min(1, Math.max(0, ((x - elbow.x) * bend.mx + (y - elbow.y) * bend.my + bend.z) / (2 * bend.z)));
      beta = t * t * (3 - 2 * t);
      // 袖の慣性(E22): 肘から袖口へ向かうほど大きく、同じ式を全部品に使う(継ぎ目はずれない)。肘の近くは動かさない
      if (angles.sway && drawn !== undefined) {
        let along = Math.min(1, Math.max(0, ((x - elbow.x) * bend.bx + (y - elbow.y) * bend.by) / bend.len));
        turn(elbow, angles.sway * along * along * (Math.sign(flat) || -1), out);
      }
    }
    if (shoulder) {
      // 肩のなめらかな曲げ: 肩の関節より胴の側(肩のつけ根・脇)は上げても動かさず、腕の側は全部動かし、間はなだらかに移す
      let t = Math.min(1, Math.max(0, ((x - joint.shoulder.x) * shoulder.ux + (y - joint.shoulder.y) * shoulder.uy + shoulder.z) / (2 * shoulder.z)));
      upper *= t * t * (3 - 2 * t);
    }
    turn(joint.shoulder, upper, out);
    // 前腕を倒す途中は、前腕がカメラの方へ向く形になる。絵では、前腕を前腕の向きに縮めて見せる(腕が横へ長く突き出ない)
    let fold = Math.min(1, Math.max(0, angles.fold || 0)), keep = 1 - FORESHORTEN * 4 * fold * (1 - fold);
    if (bend && drawn !== undefined && keep < 1) {
      let e = [elbow.x, elbow.y], a = (lower + swung + upper) * Math.PI / 180, dx = bend.bx * Math.cos(a) - bend.by * Math.sin(a), dy = bend.bx * Math.sin(a) + bend.by * Math.cos(a);
      turn(joint.shoulder, upper, e);
      let along = (out[0] - e[0]) * dx + (out[1] - e[1]) * dy;
      out[0] -= (1 - keep) * along * beta * dx; out[1] -= (1 - keep) * along * beta * dy;
    }
    return;
  }
  let move = (point: number[]) => { turn(joint.elbow, angles.lower, point); turn(joint.shoulder, angles.upper, point); };
  if (joint.wrist && angles.wrist) {
    // 手首より先ほど、手首のまわりに余計に回す(ひじ側は動かさず、間はなめらかに)
    let w = joint.wrist, t = Math.min(1, Math.max(0, (((x - w.elbow.x) * w.ux + (y - w.elbow.y) * w.uy) / w.length - WRIST_SPAN[0]) / (WRIST_SPAN[1] - WRIST_SPAN[0])));
    turn(w, angles.wrist * t * t * (3 - 2 * t), out);
  }
  move(out);
  if (!joint.cut || y <= joint.elbow.y) return;
  // 絵の下端で切れた袖口は、腕を振っても元の高さより上げない。上がる分を、前腕の中でなだらかに伸ばす
  let end = [x, joint.cut], t = Math.min(1, (y - joint.elbow.y) / Math.max(1, joint.cut - joint.elbow.y));
  move(end);
  out[1] += Math.max(0, joint.cut - end[1]) * t * t;
}
