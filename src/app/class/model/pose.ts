// 手のポーズの定義と、いま出しているポーズ(three.js を読み込まない部分)。
// ポーズの追加や調整は POSES を直せばよい。ジェスチャーとの対応は GESTURE_POSES。

export type HandShape = 'open' | 'fist' | 'peace' | 'thumb' | 'point';

// [外側(その腕の側), 上, 前]。位置は身長に対する割合、向きは長さを問わない
export type Direction = [number, number, number];

export interface ArmPose {
  side: 'left' | 'right';
  from: 'head' | 'shoulder'; // 手首の位置の基準
  wrist: Direction;
  elbow: Direction;   // ひじを向ける側
  fingers: Direction; // 指先の向き
  palm: Direction;    // 手のひらの向き
  hand: HandShape;
  swing?: { axis: 0 | 1 | 2, size: number, speed: number }; // 手首を往復させる
}

export interface PoseDefinition {
  id: string;
  label: string;
  seconds: number; // 0 なら出している間(上限 HOLD_LIMIT)
  arms: ArmPose[];
}

export const POSES: PoseDefinition[] = [
  {
    id: 'wave', label: '手を振る', seconds: 2, arms: [{
      side: 'right', from: 'shoulder', wrist: [0.09, 0.075, 0.06], elbow: [1, -0.6, 0], fingers: [0, 1, 0], palm: [0, 0, 1],
      hand: 'open', swing: { axis: 0, size: 0.05, speed: 1.8 },
    }],
  },
  {
    id: 'peace', label: 'ピース', seconds: 0, arms: [{
      side: 'right', from: 'head', wrist: [0.1, -0.04, 0.07], elbow: [0.6, -1, 0.2], fingers: [0.1, 1, 0], palm: [0, 0, 1], hand: 'peace',
    }],
  },
  {
    id: 'thumbsup', label: 'サムズアップ', seconds: 0, arms: [{
      side: 'right', from: 'shoulder', wrist: [0.09, -0.03, 0.14], elbow: [0.8, -1, 0], fingers: [-1, 0, 0.5], palm: [-0.5, 0, -1], hand: 'thumb',
    }],
  },
  {
    id: 'point', label: '指差し', seconds: 0, arms: [{
      side: 'right', from: 'shoulder', wrist: [0.05, -0.01, 0.24], elbow: [0.4, -1, 0], fingers: [0.5, 0.3, 1], palm: [-0.6, -1, 0], hand: 'point',
    }],
  },
  {
    id: 'guts', label: 'ガッツポーズ', seconds: 1.5, arms: [{
      side: 'right', from: 'shoulder', wrist: [0.07, 0, 0.09], elbow: [0.6, -1, -0.3], fingers: [0, 1, 0.2], palm: [-0.4, 0, -1],
      hand: 'fist', swing: { axis: 1, size: 0.03, speed: 1.3 },
    }],
  },
  {
    id: 'think', label: '考える', seconds: 0, arms: [{
      side: 'right', from: 'head', wrist: [0.045, -0.115, 0.085], elbow: [0.2, -1, 0.3], fingers: [-0.7, 1, -0.1], palm: [0, 0, -1], hand: 'point',
    }],
  },
  {
    id: 'surprise', label: '驚く', seconds: 2, arms: (['right', 'left'] as const).map(side => ({
      side: side, from: 'head' as const, wrist: [0.05, -0.11, 0.09] as Direction, elbow: [0.6, -1, 0.2] as Direction,
      fingers: [-0.4, 1, 0] as Direction, palm: [-0.4, 0, -1] as Direction, hand: 'open' as const,
    })),
  },
];

// MediaPipe Gesture Recognizer の名前との対応(考える・驚くはボタンだけ)
export const GESTURE_POSES: { [gesture: string]: string } = {
  Open_Palm: 'wave',
  Victory: 'peace',
  Thumb_Up: 'thumbsup',
  Pointing_Up: 'point',
  Closed_Fist: 'guts',
};

const HOLD_LIMIT = 10; // 秒
const FADE_IN = 0.25;
const FADE_OUT = 0.3;

export function findPose(id: string): PoseDefinition {
  return POSES.find(pose => pose.id === id) || null;
}

export interface PoseLayer {
  pose: PoseDefinition;
  weight: number;    // 0〜1
  time: number;      // 始めてからの秒
  startedAt: number; // ms
}

interface Entry { pose: PoseDefinition; startedAt: number; endsAt: number; }

// 手を戻しながら次のポーズに移れるように、古いものを1つ残す
export class PoseSource {
  private static entries: Map<string, Entry[]> = new Map();

  static start(characterIdentifier: string, id: string) {
    let pose = findPose(id);
    if (!pose) return;
    let now = performance.now();
    PoseSource.stop(characterIdentifier);
    let previous = (PoseSource.entries.get(characterIdentifier) || []).slice(-1);
    let entry = { pose: pose, startedAt: now, endsAt: now + (pose.seconds || HOLD_LIMIT) * 1000 };
    PoseSource.entries.set(characterIdentifier, [...previous, entry]);
  }

  static stop(characterIdentifier: string) {
    let now = performance.now();
    for (let entry of PoseSource.entries.get(characterIdentifier) || []) entry.endsAt = Math.min(entry.endsAt, now);
  }

  // 出している最中(戻している途中は含まない)のポーズ
  static current(characterIdentifier: string): string {
    let now = performance.now();
    return PoseSource.entries.get(characterIdentifier)?.find(entry => now < entry.endsAt)?.pose.id || '';
  }

  static layers(characterIdentifier: string): PoseLayer[] {
    let entries = PoseSource.entries.get(characterIdentifier);
    if (!entries) return [];
    let now = performance.now();
    let layers: PoseLayer[] = [];
    let alive = entries.filter(entry => {
      let fadeIn = Math.min(1, (Math.min(now, entry.endsAt) - entry.startedAt) / 1000 / FADE_IN);
      let fadeOut = now < entry.endsAt ? 1 : 1 - (now - entry.endsAt) / 1000 / FADE_OUT;
      if (fadeOut <= 0) return false;
      let weight = fadeIn * fadeOut;
      weight = weight * weight * (3 - 2 * weight);
      layers.push({ pose: entry.pose, weight: weight, time: (now - entry.startedAt) / 1000, startedAt: entry.startedAt });
      return true;
    });
    if (alive.length) PoseSource.entries.set(characterIdentifier, alive);
    else PoseSource.entries.delete(characterIdentifier);
    return layers;
  }

  static latestStart(characterIdentifier: string): number {
    return Math.max(0, ...(PoseSource.entries.get(characterIdentifier) || []).map(entry => entry.startedAt));
  }
}

const HOLD_MS = 400;     // 同じジェスチャーがこれだけ続いたら出す
const RELEASE_MS = 300;  // これだけ見えなければ、やめたとみなす
const COOLDOWN_MS = 600; // やめた直後は出さない

// ジェスチャーに割り当てたもの。held なら、見せている間だけ出す
export interface GestureTarget { id: string; held: boolean; }

export function gesturePose(gesture: string): GestureTarget {
  let pose = findPose(GESTURE_POSES[gesture]);
  return pose ? { id: pose.id, held: !pose.seconds } : null;
}

// 認識の結果(ジェスチャー名か空)から、ポーズやアクションを出す・やめるを決める
export class GestureTrigger {
  private candidate = '';
  private since = 0;
  private active = '';
  private lostAt = 0;
  private readyAt = 0;
  private held = false;

  constructor(private resolve: (gesture: string) => GestureTarget = gesturePose) { }

  // 戻り値: 出すものの id / '' ならやめる / null は何もしない
  update(gesture: string, now: number): string {
    if (gesture !== this.candidate) {
      this.candidate = gesture;
      this.since = now;
    }
    if (this.active) {
      if (gesture === this.active) {
        this.lostAt = 0;
      } else if (!this.lostAt) {
        this.lostAt = now;
      } else if (RELEASE_MS <= now - this.lostAt) {
        this.active = '';
        this.readyAt = now + COOLDOWN_MS;
        return this.held ? '' : null; // 時間で戻るポーズやアクションは最後まで出す
      }
      return null;
    }
    let target = gesture ? this.resolve(gesture) : null;
    if (!target || now - this.since < HOLD_MS || now < this.readyAt) return null;
    this.active = gesture;
    this.held = target.held;
    this.lostAt = 0;
    return target.id;
  }

  reset() {
    this.candidate = this.active = '';
  }
}
