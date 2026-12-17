// 網目の三角形が、裏返ったり潰れたりしていないかを調べる(純粋な計算)。
// 面積比 = 変形後の符号付き面積 ÷ 変形前の符号付き面積。1 で元のまま、0 以下で裏返り、小さいほど潰れている。

export interface MeshData { base: ArrayLike<number>; moved: ArrayLike<number>; index: ArrayLike<number>; }

export interface MeshReport {
  triangles: number;  // 調べた三角形の数
  folded: number[];   // 裏返った(面積比 0 以下)三角形の番号
  squeezed: number[]; // 裏返ってはいないが、limit より潰れた三角形の番号
  smallest: number;   // いちばん小さい面積比
  largest: number;
}

// visible: 三角形の中心(変形前の座標)に絵があるか。省略すると全部を調べる
export function inspectMesh(mesh: MeshData, visible: (x: number, y: number) => boolean = null, limit = 0.2): MeshReport {
  let report: MeshReport = { triangles: 0, folded: [], squeezed: [], smallest: Infinity, largest: -Infinity };
  let { base, moved, index } = mesh;
  for (let t = 0; t * 3 < index.length; t++) {
    let a = index[t * 3] * 2, b = index[t * 3 + 1] * 2, c = index[t * 3 + 2] * 2;
    if (visible && !visible((base[a] + base[b] + base[c]) / 3, (base[a + 1] + base[b + 1] + base[c + 1]) / 3)) continue;
    let before = area(base, a, b, c);
    if (Math.abs(before) < 0.02) continue; // 閉じた口の中のように、もとから面積の無い三角形
    let ratio = area(moved, a, b, c) / before;
    report.triangles++;
    report.smallest = Math.min(report.smallest, ratio);
    report.largest = Math.max(report.largest, ratio);
    if (!(0 < ratio)) report.folded.push(t);
    else if (ratio < limit) report.squeezed.push(t);
  }
  return report;
}

function area(p: ArrayLike<number>, a: number, b: number, c: number): number {
  return (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1]);
}
