// コマをどの角度から描くかの計算(three.js を読み込まない部分)

export interface Vector { x: number; y: number; z: number; }

export interface FigureView {
  // コマから見たカメラの向き(x: コマの右手方向 / y: 上 / z: 正面)
  direction: Vector;
  // 画面の上方向(真上から見たときも向きが決まるように指定する)
  up: Vector;
  roll: number; // 度
}

// 描く範囲は身長の何倍の正方形か(どの角度でも体が収まる大きさ)
export const FRAME_SCALE = 1.15;

// 盤面の現在の視点(度)。GameTableComponent が更新する
export const tableView = { x: 50, y: 0, z: 10, eye: { x: 500, y: 1200, z: 800 } };

const RAD = Math.PI / 180;

// 盤面は rotateY(y) rotateX(x) rotateZ(z) で表示されるので、
// 画面の向きを逆に回して盤面の座標にし、さらにコマの向きの分を戻す。
export function computeFigureView(view: { x: number, y: number, z: number }, rotate: number, roll: number): FigureView {
  let toPiece = (screen: Vector): Vector => {
    let [sy, cy] = [Math.sin(-view.y * RAD), Math.cos(-view.y * RAD)];
    let a = { x: cy * screen.x + sy * screen.z, y: screen.y, z: -sy * screen.x + cy * screen.z };
    let [sx, cx] = [Math.sin(-view.x * RAD), Math.cos(-view.x * RAD)];
    let b = { x: a.x, y: cx * a.y - sx * a.z, z: sx * a.y + cx * a.z };
    let turn = -(view.z + rotate) * RAD;
    let c = { x: Math.cos(turn) * b.x - Math.sin(turn) * b.y, y: Math.sin(turn) * b.x + Math.cos(turn) * b.y, z: b.z };
    // CSS の (右, 手前, 高さ) から three.js の (右, 高さ, 手前) へ
    return { x: c.x, y: c.z, z: c.y };
  };
  return { direction: toPiece({ x: 0, y: 0, z: 1 }), up: toPiece({ x: 0, y: -1, z: 0 }), roll: roll };
}

export interface Billboard {
  center: { x: number, y: number };   // 要素の中での台座の中心
  foot: Vector;                        // 台座の中心から足元まで
  offset: Vector;                      // 移動中のずれ
  world: Vector;                       // 足元の盤面上の座標
  anchor: { x: number, y: number };    // 絵の中の足元の位置(0〜1)
  side: number;                        // 絵の一辺(px)
  pull: number;                        // 視点に引き寄せる割合
  view: Vector;                        // 盤面の視点(度)
}

// 絵を描いた板は画面と平行にして、絵の中の足元を台座の中心に合わせる。
// 足元の高さのままだと板の下側が床に埋まるので、視点に向かって少し引き寄せ、同じ割合で縮める。
// 視点を中心にした拡大縮小なので、画面上の位置と大きさは変わらない。
// 視点の位置(--table-eye-*)は GameTableComponent が盤面の座標で設定する。
export function billboardStyle(board: Billboard): { [name: string]: string } {
  let { center, foot, offset, world, anchor, side, pull, view } = board;
  let move = (axis: 'x' | 'y' | 'z') => `calc(${foot[axis] + offset[axis]}px + (var(--table-eye-${axis}, ${world[axis]}px) - ${world[axis]}px) * ${pull})`;
  return {
    'left': (center.x - anchor.x * side) + 'px',
    'top': (center.y - anchor.y * side) + 'px',
    'width': side + 'px',
    'height': side + 'px',
    'transform-origin': `${anchor.x * side}px ${anchor.y * side}px`,
    'transform': `translate3d(${move('x')}, ${move('y')}, ${move('z')}) rotateZ(${-view.z}deg) ` +
      `rotateX(${-view.x}deg) rotateY(${-view.y}deg) scale(${1 - pull})`
  };
}

// 置物は横に広いことがあるので、底面の手前側が床に埋まらない分だけ引き寄せる(width, depth は高さに対する比)
export function propPull(heightPx: number, width: number, depth: number): number {
  return Math.min(0.45, Math.max(0.04, heightPx * Math.hypot(width, depth) / 2 / 900));
}

// 向きの補正が直角に近いと、横幅と奥行きが入れ替わる
export function footprint(width: number, depth: number, turn: number): [number, number] {
  let half = Math.abs(turn % 180);
  return 45 < half && half < 135 ? [depth, width] : [width, depth];
}

// 描いた絵の中で足元がどこにあるか(絵の左上を 0,0、右下を 1,1 とする)
export function computeFootAnchor(view: FigureView, frame = FRAME_SCALE): { x: number, y: number } {
  let { direction: d, up: u } = view;
  let right = { x: u.y * d.z - u.z * d.y, y: u.z * d.x - u.x * d.z, z: u.x * d.y - u.y * d.x };
  // 絵は体の中心を回して傾けるので、足元は中心から身長の半分だけ下を同じ角度回した所
  let foot = { x: -0.5 * Math.sin(view.roll * RAD), y: -0.5 * Math.cos(view.roll * RAD), z: 0 };
  let dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z;
  return { x: 0.5 + dot(foot, right) / frame, y: 0.5 - dot(foot, u) / frame };
}

// 置物を「本物の3Dをその視点から見た絵」にするための計算。長さは置物の高さを1とする(three.js の座標)。
// 板は画面と平行で足元を通る面に置き、視点を中心にその面へ投影した絵を描くので、
// 画面上ではどの角度・位置から見ても、盤面に本物の立体を置いたのと同じ形になる。
export interface PropProjection {
  eye: Vector;                 // 視点の位置
  right: Vector;               // 板の右方向
  up: Vector;                  // 板の上方向
  normal: Vector;              // 板から視点のほうへ向く向き
  light: Vector;               // 光の向き(盤面に固定。視点を回しても陰の付き方は変わらない)
  distance: number;            // 視点から板までの距離
  left: number; top: number; width: number; height: number; // 板の中の描く範囲(足元が原点)
  pull: number;                // 板が床に埋まらないように視点へ寄せる割合
}

export interface PropBox { width: number; depth: number; top: number; } // 高さ1に対する大きさ。底面は -0.5

const TABLE_LIGHT = { x: -0.35, y: 0.55, z: 0.75 }; // 盤面の (右, 手前, 高さ)
const MAX_EXTENT = 14;

export function computePropProjection(
  view: { x: number, y: number, z: number }, rotate: number, turn: number,
  eye: Vector, foot: Vector, heightPx: number, box: PropBox
): PropProjection {
  // 盤面の向きから置物の向きへ: 置物の回転を戻して、(右, 手前, 高さ) を (右, 高さ, 手前) にする
  let [s, c] = [Math.sin(-rotate * RAD), Math.cos(-rotate * RAD)];
  let toPiece = (v: Vector): Vector => ({ x: c * v.x - s * v.y, y: v.z, z: s * v.x + c * v.y });
  let dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z;

  let { direction: normal, up } = computeFigureView(view, rotate, 0);
  let right = { x: up.y * normal.z - up.z * normal.y, y: up.z * normal.x - up.x * normal.z, z: up.x * normal.y - up.y * normal.x };

  let relative = toPiece({ x: (eye.x - foot.x) / heightPx, y: (eye.y - foot.y) / heightPx, z: (eye.z - foot.z) / heightPx });
  let distance = Math.max(0.1, dot(relative, normal));
  let [eyeU, eyeV] = [dot(relative, right), dot(relative, up)];

  // 外接箱の8つの角を板へ投影して、描く範囲を決める
  let [st, ct] = [Math.sin(turn * RAD), Math.cos(turn * RAD)];
  let [u0, u1, v0, v1] = [0, 0, 0, 0];
  for (let sx of [-0.5, 0.5]) {
    for (let sz of [-0.5, 0.5]) {
      for (let y of [-0.5, box.top]) {
        let [x, z] = [sx * box.width, sz * box.depth];
        let corner = { x: ct * x + st * z, y: y + 0.5, z: -st * x + ct * z }; // 足元(底面の中心)からの位置
        let depth = Math.max(distance * 0.15, distance - dot(corner, normal));
        let scale = distance / depth;
        let u = Math.min(MAX_EXTENT, Math.max(-MAX_EXTENT, eyeU + (dot(corner, right) - eyeU) * scale));
        let v = Math.min(MAX_EXTENT, Math.max(-MAX_EXTENT, eyeV + (dot(corner, up) - eyeV) * scale));
        [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
      }
    }
  }
  [u0, u1, v0, v1] = [u0 - 0.03, u1 + 0.03, v0 - 0.03, v1 + 0.03];

  // 板の一番低い所が床より上になる分だけ、視点へ寄せる(見た目の位置と大きさは変わらない)
  let lowest = (Math.min(u0 * right.y, u1 * right.y) + Math.min(v0 * up.y, v1 * up.y)) * heightPx;
  let eyeHeight = eye.z - foot.z;
  let pull = eyeHeight - lowest > 1 ? (1 - lowest) / (eyeHeight - lowest) : 0;
  pull = Math.min(0.6, Math.max(0.02, pull));

  let length = Math.hypot(TABLE_LIGHT.x, TABLE_LIGHT.y, TABLE_LIGHT.z);
  let light = toPiece({ x: TABLE_LIGHT.x / length, y: TABLE_LIGHT.y / length, z: TABLE_LIGHT.z / length });
  let from = { x: relative.x, y: relative.y - 0.5, z: relative.z };
  return { eye: from, right, up, normal, light, distance, left: u0, top: v1, width: u1 - u0, height: v1 - v0, pull };
}
