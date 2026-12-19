// 全身の弾む動き(E11)。一定の拍で弾む動きと、話し始め・表情の切り替えに合わせて一度はねる動きを、1つの「高さ」にまとめる。
// 絵の下端は動かさず、肩から上がいちばん大きく動く(掛け方は puppet-renderer.ts の lift)。hopBeat と hopReact が 0 なら何もしない。

export interface BounceSettings {
  hopBeat: number;   // 拍に合わせて弾む高さ(顔の幅の 1/265 が 1)
  hopPace: number;   // 1 秒に弾む回数
  hopReact: number;  // 話し始め・表情の切り替えで、一度はねる高さ
  hopSquash: number; // 沈むと横に広がり、伸びると細くなる強さ
  hopHair: number;   // 髪が遅れてついてくる強さ
}

const CROUCH = 0.16, AIR = 0.34, SETTLE = 0.8;
const COOLDOWN = 0.7; // 続けてはねない
const QUIET = 0.5;    // これだけ黙った後の話し始めで、はねる

// 一度のはね: 沈む → 跳ぶ(1 が頂点) → 着地して沈み、揺れて止まる。始めと終わりは 0
export function hopCurve(t: number): number {
  if (!(0 < t) || CROUCH + AIR + SETTLE <= t) return 0;
  if (t < CROUCH) return -0.3 * Math.sin(Math.PI * t / CROUCH);
  t -= CROUCH;
  if (t < AIR) return Math.sin(Math.PI * t / AIR);
  t -= AIR;
  return -0.35 * Math.sin(Math.PI * 4.4 * t) * Math.exp(-6 * t) * (1 - t / SETTLE);
}

// 拍の形: 上ではふわっと、下では短く返す。平均は 0 で、phase 1 つで 1 回弾む
export function beatCurve(phase: number): number {
  let s = Math.abs(Math.sin(Math.PI * phase));
  return (s + s * s) / 2 - (2 / Math.PI + 0.5) / 2;
}

export class Bounce {
  height = 0; // いまの高さ(顔の幅の 1/265 が 1。正が上)
  lag = 0;    // 髪の毛先が、体より余分に動く高さ
  private phase = 0;
  private hopAt = Infinity; // 最後にはねてからの秒
  private power = 0;
  private amount = 0;       // 拍の強さ。ゆっくり変える
  private hair = 0;
  private hairSpeed = 0;
  private quiet = 0;
  private face: string = null;

  reset() {
    this.height = this.lag = this.phase = this.power = this.amount = this.hair = this.hairSpeed = this.quiet = 0;
    this.hopAt = Infinity;
    this.face = null;
  }

  // power: はねの強さ(1 で hopReact の高さ)
  hop(power = 1) {
    if (this.hopAt < COOLDOWN) return;
    this.hopAt = 0;
    this.power = power;
  }

  // mouth: 口の開き 0〜1。face: 選んでいる表情(変わったらはねる)。mood: 0(沈んだ表情)〜1
  step(delta: number, s: BounceSettings, mouth: number, face: string, mood = 1) {
    let dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0.033;
    if (s.hopReact) {
      if (this.face !== null && this.face !== face && face) this.hop();
      if (0.25 < mouth && QUIET <= this.quiet) this.hop(0.6);
    }
    this.face = face;
    this.quiet = mouth < 0.1 ? this.quiet + dt : 0.25 < mouth ? 0 : this.quiet;
    this.phase = (this.phase + dt * s.hopPace) % 1;
    this.hopAt += dt;
    this.amount += (s.hopBeat * mood - this.amount) * (1 - Math.exp(-dt / 0.4));
    let goal = this.amount * beatCurve(this.phase) + s.hopReact * mood * this.power * hopCurve(this.hopAt);
    // 髪は、柔らかいばねで体を追う。コマ数が変わっても同じ揺れになるように刻む
    let from = this.height, count = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / count, omega = 2 * Math.PI * 1.7;
    this.height += (goal - this.height) * (1 - Math.exp(-dt / 0.025));
    for (let i = 1; i <= count; i++) {
      let to = from + (this.height - from) * i / count;
      this.hairSpeed += (omega * omega * (to - this.hair) - 2 * 0.35 * omega * this.hairSpeed) * h;
      this.hair += this.hairSpeed * h;
    }
    this.lag = (this.hair - this.height) * s.hopHair;
  }
}
