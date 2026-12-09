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
export const tableView = { x: 50, y: 0, z: 10 };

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
