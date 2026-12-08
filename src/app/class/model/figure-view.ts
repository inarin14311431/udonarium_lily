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
