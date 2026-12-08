// コマのモーション(three.js を読み込まない部分)。
// 動きの状態は同期しない。台座は今まで通り移動先にすぐ出て、フィギュアの「表示上の位置」が
// 歩く・走る速さで追いかける。各ブラウザが自分の画面で再生する。
import { EventSystem } from '../core/system';

// 見た目の調整はここだけを直せばよい。距離の単位はマス
export const MOTION_TUNE = {
  walkSpeed: 2.5,       // マス/秒
  runSpeed: 6,
  runDistance: 4,       // 残りがこれ以上なら走る
  fastDrag: 5,          // 移動先がこれより速く動くなら走る(マス/秒)
  teleportDistance: 20, // 1回でこれ以上動いたら瞬間移動
  catchUpSeconds: 3,    // どんなに離れても、およそこの時間で追いつく
  turnSpeed: 540,       // 度/秒
  stopDelay: 0.15,      // 着いてから止まるまで(秒)。ドラッグ中に足が止まらないように
  joinSnapSeconds: 5,   // 部屋につないだ直後は歩かせない
  // 足の運び(角度はラジアン)。歩幅は脚の長さと swing から決まるので、足が床を滑らない
  walk: { swing: 0.48, knee: 0.9, arm: 0.45, elbow: 0.25, bob: 0.012, lean: 0.04, stretch: 1 },
  run: { swing: 0.8, knee: 1.7, arm: 0.9, elbow: 1.3, bob: 0.03, lean: 0.22, stretch: 1.35 },
  // コマの首振り。カメラの角度を gain 倍して(上限は度)、neck の割合だけ首に、残りを頭に付ける
  head: { gain: 1.3, maxYaw: 50, maxPitch: 30, maxRoll: 25, neck: 0.4 },
};

export interface Gait {
  phase: number; // 足の運び(ラジアン)
  move: number;  // 0=立ち姿 1=歩く・走る
  run: number;   // 0=歩き 1=走り
}

export interface Point { x: number; y: number; z: number; }

export interface StepOption {
  grid: number;     // 1マスの px
  height: number;   // フィギュアの身長の px
  legRatio: number; // 脚の長さ / 身長
  rotate: number;   // コマに設定された向き(度)
  canWalk: boolean; // 倒れているコマは歩かせず、滑らせる
}

const HISTORY_MS = 300;

export class PieceMotion {
  private static snapUntil = 0;

  // 入室すると、初めから置いてあるコマの位置が書き換わる。つないだ直後は瞬間移動にする
  static listen() {
    let waiting = false;
    EventSystem.register(PieceMotion)
      .on('OPEN_NETWORK', () => waiting = true)
      .on('CONNECT_PEER', () => {
        if (!waiting) return;
        waiting = false;
        PieceMotion.snapUntil = performance.now() + MOTION_TUNE.joinSnapSeconds * 1000;
      });
  }

  active = false;
  heading = 0; // 動いている間の向き(度)
  readonly gait: Gait = { phase: 0, move: 0, run: 0 };

  private target: Point = null;
  private shown: Point = null;
  private running = false;
  private still = 0; // 着いてからの時間(秒)
  private history: { time: number, distance: number }[] = [];

  get position(): Point { return this.shown; }

  // 表示上の位置と、本当の位置(台座)との差
  get offset(): Point {
    if (!this.shown) return { x: 0, y: 0, z: 0 };
    return { x: this.shown.x - this.target.x, y: this.shown.y - this.target.y, z: this.shown.z - this.target.z };
  }

  // 台座の位置が変わった。snap なら歩かせずにその場に出す
  setTarget(next: Point, grid: number, rotate: number, snap: boolean) {
    let previous = this.target;
    this.target = { x: next.x, y: next.y, z: next.z };
    let jump = previous ? Math.hypot(next.x - previous.x, next.y - previous.y) : 0;
    let now = performance.now();
    if (!previous || snap || now < PieceMotion.snapUntil || MOTION_TUNE.teleportDistance * grid <= jump) {
      this.finish(rotate);
      return;
    }
    if (!this.active) {
      if (previous.x === next.x && previous.y === next.y && previous.z === next.z) return;
      this.active = true;
      this.heading = rotate;
      this.still = 0;
    }
    this.history.push({ time: now, distance: jump });
  }

  // 歩かせるのをやめて、今の本当の位置に出す
  finish(rotate: number) {
    this.shown = this.target && { ...this.target };
    this.heading = rotate;
    this.active = false;
    this.running = false;
    this.history = [];
    this.gait.phase = this.gait.move = this.gait.run = 0;
  }

  step(delta: number, option: StepOption) {
    if (!this.active) return;
    let tune = MOTION_TUNE;
    let now = performance.now();
    this.history = this.history.filter(sample => now - sample.time < HISTORY_MS);
    // 速さは、位置が続けて届いているとき(ドラッグ中)だけ数える。一度に飛ぶ移動は距離で判断する
    let targetSpeed = 3 <= this.history.length
      ? this.history.slice(1).reduce((sum, sample) => sum + sample.distance, 0) / (HISTORY_MS / 1000) / option.grid
      : 0;

    let dx = this.target.x - this.shown.x;
    let dy = this.target.y - this.shown.y;
    let remain = Math.hypot(dx, dy);
    let travel = 0;
    let facing = option.rotate;

    if (0.5 < remain || 0.5 < Math.abs(this.target.z - this.shown.z)) {
      this.still = 0;
      if (tune.runDistance * option.grid <= remain || tune.fastDrag < targetSpeed) this.running = true;
      let speed = (this.running ? tune.runSpeed : tune.walkSpeed) * option.grid;
      speed = Math.max(speed, remain / tune.catchUpSeconds);
      travel = remain <= 0.5 ? remain : Math.min(remain, speed * delta);
      let rate = remain ? travel / remain : 1;
      this.shown.x += dx * rate;
      this.shown.y += dy * rate;
      this.shown.z += (this.target.z - this.shown.z) * (remain ? rate : Math.min(1, delta * 10));
      if (0.5 < remain) facing = Math.atan2(-dx, dy) * 180 / Math.PI;
    } else {
      this.shown = { ...this.target };
      this.still += delta;
    }

    let walking = option.canWalk && this.still < tune.stopDelay;
    if (!walking) facing = option.rotate;
    else if (this.still) facing = this.heading;

    let turn = tune.turnSpeed * delta;
    let difference = ((facing - this.heading) % 360 + 540) % 360 - 180;
    this.heading = Math.abs(difference) <= turn ? facing : this.heading + Math.sign(difference) * turn;

    let gait = this.gait;
    gait.move += ((walking ? 1 : 0) - gait.move) * Math.min(1, delta * 10);
    gait.run += ((this.running ? 1 : 0) - gait.run) * Math.min(1, delta * 6);
    let mix = (a: number, b: number) => a + (b - a) * gait.run;
    let cycle = 4 * option.legRatio * option.height * Math.sin(mix(tune.walk.swing, tune.run.swing)) * mix(tune.walk.stretch, tune.run.stretch);
    gait.phase = (gait.phase + travel / cycle * Math.PI * 2) % (Math.PI * 2);

    if (!walking && gait.move < 0.02 && this.heading === option.rotate && tune.stopDelay <= this.still) this.finish(option.rotate);
  }
}
