// 「うなずく」「首を振る」の動きの定義(ゲーム本体に依存しない部分)。2Dの顔の試験ページ(tools/puppet-lab)も使う。

export interface HeadGesture {
  id: string;
  label: string; // ボタンの文字と、発言の「@名前」
  seconds: number;
  offset: (t: number) => { yaw: number, pitch: number }; // t は始めてからの秒
}

export const HEAD_GESTURES: HeadGesture[] = [
  // 2回うなずく
  { id: 'nod', label: 'うなずく', seconds: 1.2, offset: t => ({ yaw: 0, pitch: 18 * Math.pow(Math.sin(Math.PI * t / 0.6), 2) }) },
  // 左右に2往復半。始めと終わりは小さく
  { id: 'shake', label: '首を振る', seconds: 1.4, offset: t => ({ yaw: 24 * Math.sin(2 * Math.PI * t / 0.56) * Math.sin(Math.PI * t / 1.4), pitch: 0 }) },
];
