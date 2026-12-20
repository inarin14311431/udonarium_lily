// 視線に、頭と体が遅れてついてくる動き(E14)と、待機中に目がときどき動く動き。
//   目が先に素早く動き、頭が少し遅れて同じ方へ向き、体がさらに遅れて続く。頭が向いた分だけ、目は正面へ戻る。
// gazeTurn と gazeWander が 0 なら何もしない。角度は度で、FaceMotion と同じ(右・下が正)。
import { Follower } from './puppet-bounce';

export interface GazeSettings {
  gazeTurn: number;   // 頭と体がついてくる強さ
  gazeWander: number; // 待機中に、目がときどき動く大きさ
}

const HEAD = 0.45, BODY = 0.36;  // 視線の角度に対する、頭・体の角度
const RETURN = 0.6;              // 頭が向いた分のうち、目が正面へ戻る割合
const LIMIT = 25;

export class GazeFollow {
  eyeYaw = 0; eyePitch = 0;      // 目に足す角度
  headYaw = 0; headPitch = 0;    // 頭に足す角度
  bodyYaw = 0; bodyPitch = 0;    // 体が目指す角度(体の遅れは puppet-body.ts がさらに足す)
  private heads = { yaw: new Follower(1.5, 0.95), pitch: new Follower(1.5, 0.95) };
  private bodies = { yaw: new Follower(1, 1), pitch: new Follower(1, 1) };
  private glance = { yaw: 0, pitch: 0, left: 1.5, away: false };
  private now = { yaw: 0, pitch: 0 };

  constructor(private random: () => number = Math.random) { }

  reset() {
    for (let item of [this.heads.yaw, this.heads.pitch, this.bodies.yaw, this.bodies.pitch]) item.reset();
    this.eyeYaw = this.eyePitch = this.headYaw = this.headPitch = this.bodyYaw = this.bodyPitch = 0;
    this.glance = { yaw: 0, pitch: 0, left: 1.5, away: false };
    this.now = { yaw: 0, pitch: 0 };
  }

  // eye: 入力の視線。idle: 待機の動きの割合(カメラで動かしている間は 0)
  step(delta: number, s: GazeSettings, eye: { yaw: number, pitch: number }, idle: number) {
    if (!s.gazeTurn && !s.gazeWander) { this.reset(); return; }
    let dt = Number.isFinite(delta) ? Math.min(0.1, Math.max(0, delta)) : 0.033;
    let wander = s.gazeWander * (Number.isFinite(idle) ? Math.min(1, Math.max(0, idle)) : 0);
    this.look(dt, 0 < wander);
    let quick = 1 - Math.exp(-dt / 0.035);
    this.now.yaw += (this.glance.yaw * wander - this.now.yaw) * quick;
    this.now.pitch += (this.glance.pitch * wander - this.now.pitch) * quick;
    let bound = (value: number) => Number.isFinite(value) ? Math.min(LIMIT, Math.max(-LIMIT, value)) : 0;
    let yaw = bound(eye.yaw + this.now.yaw), pitch = bound(eye.pitch + this.now.pitch);
    let count = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / count;
    for (let i = 0; i < count; i++) {
      this.heads.yaw.step(yaw * HEAD * s.gazeTurn, h);
      this.heads.pitch.step(pitch * HEAD * 0.7 * s.gazeTurn, h);
      this.bodies.yaw.step(yaw * BODY * s.gazeTurn, h);
      this.bodies.pitch.step(pitch * BODY * 0.5 * s.gazeTurn, h);
    }
    // 正面に戻りきったら、ちょうど 0 にする(元の絵と同じに戻す)
    if (!eye.yaw && !eye.pitch && !wander && [this.heads.yaw, this.heads.pitch, this.bodies.yaw, this.bodies.pitch].every(item => item.still(0.002)) && Math.abs(this.now.yaw) + Math.abs(this.now.pitch) < 0.002) { this.reset(); return; }
    this.headYaw = this.heads.yaw.at; this.headPitch = this.heads.pitch.at;
    this.bodyYaw = this.bodies.yaw.at; this.bodyPitch = this.bodies.pitch.at;
    this.eyeYaw = this.now.yaw - this.headYaw * RETURN;
    this.eyePitch = this.now.pitch - this.headPitch * RETURN;
  }

  // 次に見る所を決める。たいていは正面を見ていて、ときどき横へ目をやって戻る
  private look(dt: number, active: boolean) {
    let g = this.glance, between = (a: number, b: number) => a + (b - a) * this.random();
    if (!active) { g.yaw = g.pitch = 0; g.left = 1.5; g.away = false; return; }
    g.left -= dt;
    if (0 < g.left) return;
    g.away = !g.away && this.random() < 0.6;
    if (g.away) {
      g.yaw = between(8, 18) * (this.random() < 0.5 ? -1 : 1);
      g.pitch = between(-6, 6);
      g.left = between(0.9, 2.2);
    } else {
      g.yaw = between(-2, 2);
      g.pitch = between(-1.5, 1.5);
      g.left = between(1.5, 4);
    }
  }
}
