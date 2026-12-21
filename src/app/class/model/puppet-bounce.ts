// 全身の弾む動き(E11.1)。胴体をゴムのように伸ばさず、腰・胸・頭を固まりのまま動かし、少しずつ時間をずらす。
//   腰が先に沈む → 胸が遅れて続く → 頭がさらに遅れ、うなずきになる → 髪が最後に追いつく
// 拍では「下がって戻る」動きにする(元の位置がいちばん上)。体の絵の下端は画面の外へ沈むだけなので、浮いて見えない。
// hopBeat・hopReact・hopSway がどれも 0 なら何もしない。画面への掛け方は puppet-renderer.ts の lift。

export interface BounceSettings {
  hopBeat: number;   // 拍に合わせて沈む深さ(顔の幅の 1/265 が 1)
  hopPace: number;   // 1 秒に弾む回数
  hopReact: number;  // 話し始め・表情の切り替えで、一度はねる大きさ
  hopSway: number;   // 1 拍ごとに、左右へ体重を移す傾き(度)
  hopLead: number;   // 胸と頭の遅れの強さ(0 で全身が同時に動く)
  hopSquash: number; // 縮むと横に広がる強さ
  hopHair: number;   // 髪が遅れてついてくる強さ
}

const DOWN = 0.34; // 1 拍のうち、沈む時間の割合。戻る方をゆっくりにする
const CROUCH = 0.18, RISE = 0.2, FALL = 0.2, SETTLE = 0.7;
const COOLDOWN = 0.9; // 続けてはねない
const QUIET = 0.5;    // これだけ黙った後の話し始めで、はねる
const ease = (t: number) => t * t * (3 - 2 * t);

// 拍の形: 0(元の位置)から -1 まで短く沈み、ゆっくり戻る。phase 1 つで 1 回
export function beatCurve(phase: number): number {
  let t = phase - Math.floor(phase);
  return t < DOWN ? -ease(t / DOWN) : -1 + ease((t - DOWN) / (1 - DOWN));
}

// 左右の体重移動: 沈みきった時に、左右のどちらかへいちばん寄る(-1〜1)。2 拍で 1 往復
export function swayCurve(phase: number): number { return Math.cos(Math.PI * (phase - DOWN)); }

// 一度のはね: 深く沈んでためる → 勢いよく元の高さへ戻る(わずかに行き過ぎる)→ 着地して沈む → 収まる。始めと終わりは 0。
// 元の高さより上へは、ほとんど行かせない(下端の切れた絵では、上がる分がそのまま胴体の伸びに見える)
export function hopCurve(t: number): number {
  if (!(0 < t) || CROUCH + RISE + FALL + SETTLE <= t) return 0;
  if (t < CROUCH) return -0.8 * ease(t / CROUCH);
  t -= CROUCH;
  if (t < RISE) return -0.8 + 0.88 * (1 - (1 - t / RISE) ** 2); // 勢いよく上がり、頂点でゆるむ
  t -= RISE;
  if (t < FALL) return 0.08 - 0.48 * (t / FALL) ** 2;
  t -= FALL;
  return -0.4 * (1 - ease(t / SETTLE)) * Math.cos(Math.PI * 1.5 * t / SETTLE);
}

// ばねで追う値。硬さ f(Hz)と減衰 z で、遅れと行き過ぎが決まる
export class Follower {
  at = 0;
  private speed = 0;
  constructor(private f: number, private z: number) { }
  step(to: number, h: number) {
    let w = 2 * Math.PI * this.f;
    this.speed += (w * w * (to - this.at) - 2 * this.z * w * this.speed) * h;
    this.at += this.speed * h;
  }
  still(limit: number): boolean { return Math.abs(this.at) < limit && Math.abs(this.speed) < limit * 10; }
  reset() { this.at = this.speed = 0; }
}

export class Bounce {
  // 高さは、顔の幅の 1/265 が 1。正が上
  hip = 0;
  chest = 0;
  head = 0;  // 首が受け持つ分(胸との差)は、renderer が一部だけを高さに、残りをうなずきにする
  lag = 0;   // 髪の毛先が、頭より余分に動く高さ
  lean = 0;  // 体の傾き(度。正で時計回り)
  tilt = 0;  // 頭が傾きを打ち消す量(度)。胴体より遅れる
  private hips = new Follower(7, 0.9);
  private chests = new Follower(3.6, 0.62);
  private heads = new Follower(2.8, 0.5);
  private hairs = new Follower(1.7, 0.35);
  private leans = new Follower(2.5, 0.8);
  private tilts = new Follower(1.8, 0.6);
  private phase = 0;
  private hopAt = Infinity; // 最後にはねてからの秒
  private power = 0;
  private amount = 0;       // 拍の強さ。ゆっくり変える
  private quiet = 0;
  private face: string = null;

  get moving(): boolean { return !!(this.hip || this.chest || this.head || this.lag || this.lean || this.tilt); }

  reset() {
    this.hip = this.chest = this.head = this.lag = this.lean = this.tilt = this.phase = this.power = this.amount = this.quiet = 0;
    for (let item of [this.hips, this.chests, this.heads, this.hairs, this.leans, this.tilts]) item.reset();
    this.hopAt = Infinity;
    this.face = null;
  }

  // power: はねの強さ(1 で hopReact の大きさ)
  hop(power = 1) {
    if (this.hopAt < COOLDOWN) return;
    this.hopAt = 0;
    this.power = power;
  }

  // mouth: 口の開き 0〜1。face: 選んでいる表情(変わったらはねる)。mood: 0(沈んだ表情)〜1
  // calm: しぐさの間。いまの拍は最後まで動いて、元の位置(拍の切れ目)で止まる。次の拍は、しぐさが終わるまで始めない(止める動きで、体が余計に動かないように)
  step(delta: number, s: BounceSettings, mouth: number, face: string, mood = 1, calm = false) {
    let dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0.033;
    if (s.hopReact) {
      if (this.face !== null && this.face !== face && face) this.hop();
      if (0.25 < mouth && QUIET <= this.quiet) this.hop(0.6);
    }
    this.face = face;
    this.quiet = mouth < 0.1 ? this.quiet + dt : 0.25 < mouth ? 0 : this.quiet;
    // コマ数が変わっても同じ動きになるように刻む
    let count = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / count;
    for (let i = 0; i < count; i++) {
      if (!calm) this.phase = (this.phase + h * s.hopPace) % 2;
      else if (1e-9 < Math.abs(this.phase - Math.round(this.phase))) {
        let to = Math.ceil(this.phase), next = this.phase + h * s.hopPace;
        this.phase = (to <= next ? to : next) % 2;
      }
      this.hopAt += h;
      this.amount += (mood - this.amount) * (1 - Math.exp(-h / 0.4));
      let jump = this.hopAt < Infinity ? hopCurve(this.hopAt) : 0;
      this.hips.step(this.amount * s.hopBeat * beatCurve(this.phase) + s.hopReact * mood * this.power * jump, h);
      this.chests.step(this.hips.at, h);
      this.heads.step(this.chests.at, h);
      this.hairs.step(this.heads.at, h);
      this.leans.step(this.amount * s.hopSway * swayCurve(this.phase), h);
      this.tilts.step(this.leans.at, h);
    }
    this.hip = this.hips.at;
    this.chest = this.hip + (this.chests.at - this.hip) * s.hopLead;
    this.head = this.chest + (this.heads.at - this.chests.at) * s.hopLead;
    this.lag = (this.hairs.at - this.heads.at) * s.hopHair;
    this.lean = this.leans.at;
    this.tilt = this.tilts.at;
  }
}
