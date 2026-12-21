// 体の芯の動き(E13)。ひねり・傾き・お辞儀・肩・沈みを、首の向き、表情、しぐさから決める。
//   首の向き: 体が少し遅れて同じ方へ向く(bodyTurn) / 表情: 気持ちに合った姿勢になる(bodyMood) / しぐさ: ボタンで一度だけ動く(bodyGesture)
// どれも無ければ何もしない。画面への掛け方は bendBody。胴体はゴムのように伸ばさず、背骨に沿って曲げる。
import { Follower } from './puppet-bounce';

export interface BodyPose {
  twist: number; // ひねり(度)。正は画面の右向き
  lean: number;  // 横への傾き(度)。正は時計回り
  bow: number;   // 前への傾き。1 でお辞儀、-1 でのけぞる
  shrug: number; // 肩。1 ですくめる、-1 で落とす
  drop: number;  // 全身の沈み(顔の幅の 1/265 が 1)。正が下
  shake: number; // 全身の横の震え(同じ単位)
  armOut: number;  // 腕を外へ開く(度)。腕が分かれた絵だけ(puppet-arm.ts)
  elbowIn: number; // ひじから先を内へ曲げる(度)。負で外へ
}

export interface BodySettings {
  bodyTurn: number;    // 首の向きについてくる強さ
  bodyMood: number;    // 表情に合わせた姿勢の強さ
  bodyGesture: number; // しぐさの大きさ
  bodyLag: number;     // 体の遅れ(1 が標準。大きいほどゆっくりついてくる)
  bodyTwistMax?: number; // ひねりの上限(度。省略は 15)。回した絵が大きい角度まであるときの試験用
}

export const BODY_KEYS = ['twist', 'lean', 'bow', 'shrug', 'drop', 'shake', 'armOut', 'elbowIn'] as const;
const LIMIT: { [key in keyof BodyPose]: number } = { twist: 15, lean: 10, bow: 1.5, shrug: 1.5, drop: 45, shake: 4, armOut: 15, elbowIn: 20 };

export function emptyBody(): BodyPose { return { twist: 0, lean: 0, bow: 0, shrug: 0, drop: 0, shake: 0, armOut: 0, elbowIn: 0 }; }

// 表情ごとの姿勢。rhythm は、続いている間の動き
interface Mood extends Partial<BodyPose> { rhythm?: 'sob' | 'dizzy' | 'tremble' | 'merry'; }
const MOODS: { [name: string]: Mood } = {
  happy: { bow: -0.12, shrug: 0.1, armOut: 2 },
  angry: { bow: 0.3, shrug: 0.45, armOut: 6, elbowIn: 8 },
  sad: { bow: 0.35, shrug: -0.6, drop: 3, armOut: -2, elbowIn: 3 },
  surprised: { bow: -0.45, shrug: 0.55, armOut: 6, elbowIn: -4 },
  relaxed: { shrug: -0.25, lean: 1 },
  shy: { twist: 5, shrug: 0.45, bow: 0.15, lean: -1.5, armOut: -3, elbowIn: 8 },
  sleepy: { bow: 0.3, shrug: -0.5, drop: 3 },
  blink_smile: { bow: -0.1, shrug: 0.15 },
  blink_smile_L: { lean: 2, shrug: 0.15 },
  blink_smile_R: { lean: -2, shrug: 0.15 },
  frown_mouth: { shrug: 0.3, bow: 0.1 },
  toon_cross_eye: { shrug: 0.75, bow: 0.15, armOut: 3, elbowIn: 9 },
  toon_batsu_eye: { shrug: -0.6, bow: 0.3, lean: 3 },
  toon_blank_eye: { bow: -0.55, shrug: 0.6, armOut: 7, elbowIn: -5 },
  toon_spiral_eye: { rhythm: 'dizzy' },
  toon_flat_eye: { shrug: -0.4, bow: 0.15 },
  toon_heart_eye: { shrug: 0.3, bow: 0.2, armOut: -2, elbowIn: 7, rhythm: 'merry' },
  toon_star_eye: { bow: 0.35, shrug: 0.2 },
  toon_cheer_mouth: { bow: -0.1, shrug: -0.2, armOut: 6, elbowIn: -5 },
  toon_gloom_mark: { rhythm: 'tremble' },
  toon_tears_mark: { shrug: 0.1, bow: 0.15, armOut: 2, elbowIn: 8, rhythm: 'sob' },
  toon_anger_mark: { bow: 0.1, shrug: 0.15 },
  toon_query_mark: { lean: 3 },
};

// 選んでいる表情の姿勢の合計。time は秒
export function moodPose(manual: { [name: string]: number }, time = 0): BodyPose {
  let pose = emptyBody();
  for (let name of Object.keys(manual || {})) {
    let mood = Object.prototype.hasOwnProperty.call(MOODS, name) ? MOODS[name] : null, weight = Math.min(1, manual[name]);
    if (!mood || !(0 < weight)) continue;
    for (let key of BODY_KEYS) pose[key] += (mood[key] || 0) * weight;
    let wave = (rate: number, shift = 0) => Math.sin(Math.PI * 2 * rate * time + shift);
    if (mood.rhythm === 'sob') pose.shrug += 0.5 * weight * Math.max(0, wave(1.3)) ** 3; // しゃくり上げ
    if (mood.rhythm === 'dizzy') { pose.lean += 4 * weight * wave(0.45); pose.twist += 5 * weight * wave(0.45, Math.PI / 2); }
    if (mood.rhythm === 'tremble') pose.shake += 0.8 * weight * wave(7);
    if (mood.rhythm === 'merry') pose.lean += 2.5 * weight * wave(0.7);
  }
  return limitBody(pose);
}

export function limitBody(pose: BodyPose, twistMax = LIMIT.twist): BodyPose {
  for (let key of BODY_KEYS) {
    let limit = key === 'twist' && twistMax > LIMIT.twist ? twistMax : LIMIT[key];
    pose[key] = Number.isFinite(pose[key]) ? Math.min(limit, Math.max(-limit, pose[key])) : 0;
  }
  return pose;
}

// 首の動き・表情・しぐさを合わせ、ばねで追う
export class Body {
  readonly now = emptyBody();
  hem = 0; // 裾と袖口の、体のひねりからの遅れ(度)
  private turns = new Follower(1.3, 0.85);
  private tilts = new Follower(1.3, 0.85);
  private bows = new Follower(1.2, 0.9);
  private moods = Object.fromEntries(BODY_KEYS.map(key => [key, new Follower(key === 'shake' ? 12 : 2.2, 0.75)])) as { [key in keyof BodyPose]: Follower };
  private acts = Object.fromEntries(BODY_KEYS.map(key => [key, new Follower(5, 0.75)])) as { [key in keyof BodyPose]: Follower };
  private hems = new Follower(1.1, 0.35);

  get moving(): boolean { return !!this.hem || BODY_KEYS.some(key => !!this.now[key]); }

  reset() {
    for (let item of [this.turns, this.tilts, this.bows, this.hems, ...Object.values(this.moods), ...Object.values(this.acts)]) item.reset();
    Object.assign(this.now, emptyBody());
    this.hem = 0;
  }

  // look: 視線につられて向く角度(度。puppet-gaze.ts)。
  // head: 首の向き(度。右・下・時計回りが正)。mood・gesture: 足す姿勢
  step(delta: number, s: BodySettings, head: { yaw: number, pitch: number, roll: number }, mood: BodyPose, gesture: Partial<BodyPose>, look = { yaw: 0, pitch: 0 }) {
    let dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0.033;
    let count = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / count, slow = h / Math.max(0.2, s.bodyLag);
    let finite = (value: number) => Number.isFinite(value) ? value : 0;
    for (let i = 0; i < count; i++) {
      this.turns.step(finite(head.yaw) * 0.5 * s.bodyTurn + look.yaw, slow);
      this.tilts.step((finite(head.roll) * 0.3 + finite(head.yaw) * 0.06) * s.bodyTurn + look.yaw * 0.28, slow);
      this.bows.step(finite(head.pitch) * 0.025 * s.bodyTurn + look.pitch * 0.06, slow);
      for (let key of BODY_KEYS) {
        this.moods[key].step(finite(mood?.[key]) * s.bodyMood, h);
        this.acts[key].step(finite(gesture?.[key]) * s.bodyGesture, h);
      }
      this.hems.step(this.turns.at + this.moods.twist.at + this.acts.twist.at, h);
    }
    let now = this.now;
    for (let key of BODY_KEYS) now[key] = this.moods[key].at + this.acts[key].at;
    now.twist += this.turns.at;
    now.lean += this.tilts.at;
    now.bow += this.bows.at;
    this.hem = this.hems.at - now.twist;
    limitBody(now, s.bodyTwistMax);
    // 止まったら、ちょうど 0 にする(しぐさの後に、元の絵と同じに戻す)
    let goal = look.yaw || look.pitch || s.bodyTurn && (head.yaw || head.pitch || head.roll) || BODY_KEYS.some(key => mood?.[key] && s.bodyMood || gesture?.[key]);
    if (!goal && Math.abs(this.hem) < 0.004 && BODY_KEYS.every(key => Math.abs(now[key]) < 0.002)) this.reset();
  }
}

// 体の寸法(絵の座標)。cx: 首の中心、jaw: 顎、top: 首の付け根(肩の線)、pelvis: 曲がり始める腰、bottom: 絵の下端、wide: 顔の幅、unit: 顔の幅 / 265
export interface BodyFrame { cx: number; jaw: number; top: number; pelvis: number; bottom: number; wide: number; unit: number; }

const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

// (x, y) は元の位置、out はほかの動きを掛けた後の位置。元の位置だけで量を決めるので、重なったレイヤーは同じだけ動く。
// front は、体の前の面に乗る割合(1: 胴・前に垂れた髪、0: 後ろ髪や頭)。ひねりの奥行きだけに使う
// flow: 背骨に沿った「芯」の流れ(E26。0 で従来どおり)。ひねりが腰から肩へ少しずつ増え、動き始めは下が遅れる
export function bendBody(f: BodyFrame, b: BodyPose, hem: number, x: number, y: number, front: number, out: number[], flow = 0) {
  let long = Math.max(1, f.pelvis - f.top), h = (f.pelvis - y) / long, up = Math.min(1, Math.max(0, h)), dx = x - f.cx, aside = Math.abs(dx);

  // 肩: 外側の肩だけを上下させる。頭は、その分わずかに沈む
  if (b.shrug) {
    let tall = y < f.top ? smooth((y - f.jaw) / Math.max(1, f.top - f.jaw)) : 1 - smooth((y - f.top) / (1.2 * f.wide));
    out[1] -= b.shrug * 15 * f.unit * tall * smooth((aside - 0.2 * f.wide) / (0.5 * f.wide));
    out[1] += b.shrug * 4 * f.unit * smooth((f.top - y) / Math.max(1, f.top - f.jaw));
  }

  // ひねり: 胴を丸い筒とみて、前の面を横へ回す。腰は動かさず、首の付け根では奥行きを小さくして襟と首を離さない
  if (b.twist) {
    let along = smooth(h * 1.4); // 胸は一つの塊として同じ角度で回り、腰のあたりでだけ角度が減る
    let twist = b.twist + flow * hem * (1 - smooth(h * 1.4)) * 2; // 向きを変え始めは下側が少し遅れ、S字に流れる
    let angle = twist * Math.PI / 180 * along, round = Math.max(0, 1 - (dx / (1.15 * f.wide)) ** 2);
    // 首の付け根の高さでの動きの割合。芯の流れがあれば、首から胸へ急に増えずに、なだらかにつながる
    let root = 0.22 + 0.4 * Math.min(1, flow);
    let height = y < f.top ? root * smooth((y - f.jaw) / Math.max(1, f.top - f.jaw)) : root + (1 - root) * smooth((y - f.top) / (0.6 * f.wide));
    let old = 0.62 * f.wide * round * height * front * Math.sin(angle) - dx * (1 - Math.cos(angle)) * Math.min(1, 1.15 * f.wide / Math.max(1, aside));
    if (0 < flow) {
      // 円柱の回転(E27・E28): 胴(肩幅)を半径 R の筒とみて、前の面の点を筒の上で回す。近い側は広がり、遠い側は縮み、輪郭は動かない
      let radius = 1.5 * f.wide, phi = Math.asin(Math.max(-1, Math.min(1, dx / radius)));
      let moved = aside < radius ? radius * Math.sin(phi + 0.4 * angle * Math.cos(phi)) - dx : 0;
      let mixed = Math.min(1, flow);
      out[0] += mixed * moved * height * front + (1 - mixed) * old;
      // 筒の奥行きの変わり方で、横の線が弓なりに曲がる(少し見下ろす向き。近づく側は下がり、遠ざかる側は上がる)
      if (aside < radius) out[1] += mixed * 0.3 * (radius * (Math.cos(phi + 0.4 * angle * Math.cos(phi)) - Math.cos(phi))) * height * front;
    } else out[0] += old;
  }

  // お辞儀: 上体を短く見せ、近づく分だけ少し大きくする。肩から上は形を変えずに下げる
  if (b.bow) {
    let near = 1 + 0.05 * b.bow * up;
    out[0] = f.cx + (out[0] - f.cx) * near;
    if (1 < h) out[1] = f.top + (out[1] - f.top) * near;
    out[1] += b.bow * 0.09 * long * up * up;
    // 前へ倒れても後ろへ反っても、首は短く見える
    out[1] += Math.min(1, Math.abs(b.bow)) * 8 * f.unit * smooth((f.top - y) / Math.max(1, f.top - f.jaw));
  }

  // 傾き: 背骨を弓なりに曲げる。曲げた分は横へ倒れるだけで、背骨の長さは変わらない
  if (b.lean && 0 < h) {
    let full = b.lean * Math.PI / 180, a = full * up, spine = f.pelvis - up * long, sin = Math.sin(a), cos = Math.cos(a);
    let sx = f.cx + long * (1 - cos) / full, sy = f.pelvis - long * sin / full, px = out[0] - f.cx, py = out[1] - spine;
    out[0] = sx + px * cos - py * sin;
    out[1] = sy + px * sin + py * cos;
  }

  // 裾と袖口: 体の向きに遅れて揺れる
  if (hem) out[0] += Math.max(-12, Math.min(12, hem * 1.1 * (1 - 0.6 * Math.min(1, flow)))) * f.unit * smooth((y - (f.pelvis - 0.7 * f.wide)) / f.wide);
  out[0] += b.shake * f.unit;
  out[1] += b.drop * f.unit;
}
