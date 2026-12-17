// キャラクター固有の、角度別の補正(キーフォーム)。汎用の頭の立体で動かした後の位置に、制御点から求めた変位を足す。
// three.js もブラウザも使わない純粋な計算。
//
// ■ データ(JSON)
//   {
//     "format": "p2d-keyforms", "version": 1,
//     "canvas": [2048, 2048],                  座標の基準にする絵の大きさ。実際の絵と違えば、比で直す
//     "points": [ { "id": "chin", "target": "face", "at": [1045, 1318] } ],
//     "forms":  [ { "yaw": 28, "pitch": 0, "offsets": { "chin": [12, -4] } },
//                 { "yaw": -28, "pitch": 0, "positions": { "chin": [960, 1310] } } ],
//     "spread": { "face": { "mode": "local", "radius": 1 } }   省略できる
//   }
// ■ 座標系: PSD のキャンバスの画素。原点は左上、x は右、y は下が正。at は正面の絵での位置。
// ■ 角度: 度。エンジンが実際に頭を回す角度(既定の最大は yaw ±28・pitch ±14)。yaw は向かって右、pitch は下が正。
//   FaceMotion の headYaw ±30 / headPitch ±20 が、この最大角に当たる。
// ■ offsets: 標準の変形の後に足す変位。 positions: その角度での目標の位置(首の傾き・呼吸・髪の揺れ・表情が無いとき)。
//   両方あれば offsets を使う。forms に書かなかった点は、その角度では変位 0(動かさない固定点)。
// ■ 適用の順: 表情 → 髪の揺れ → 標準の変形(頭の立体) → この補正 → 首の傾き・呼吸。
//   正面(yaw 0・pitch 0)は必ず変位 0。頭への追随が弱い所(肩にかかる髪など)では、補正も同じだけ弱める。
// ■ target(補正する相手): face(顔・頬・髪の影)、eyeL / eyeR、browL / browR、nose、mouth、
//   hairFront、hairSide / hairSideL / hairSideR、hairBack、ear / earL / earR、hat、head(頭についた全部)、layer:レイヤー名。
//   L / R は向かって左 / 右。当てはまるものが複数あれば、変位を足し合わせる。face の補正は、目・鼻・口を動かさない。
// ■ 点と点の間: ウェンドランド関数(滑らかで、半径 radius の外では 0)による放射基底補間。点の上では指定の変位に一致する。
//   mode "local": 点から離れると 0 に戻る(既定: face・head・hair 系)。
//   mode "whole": 相手の全体を、点に合う平行移動・拡大・傾き(1次変換)で動かし、残りの差だけを補間する(既定: 目・眉・鼻・口・layer:)。
//   radius の単位は顔の幅の半分。
// ■ 角度の間: 角度を節点とする3次エルミート補間(傾きは両隣から決める)。値も傾きもつながるので、境目で急に変わらない。
//   左右だけ・上下だけの form があって斜めの form が無いときは、左右の補正と上下の補正を足したものを使う。

export interface KeyPoint { id: string; target: string; at: [number, number]; }
export interface KeyForm { yaw: number; pitch: number; offsets?: { [id: string]: [number, number] }; positions?: { [id: string]: [number, number] }; }
export interface KeyformData {
  format: 'p2d-keyforms';
  version: 1;
  canvas: [number, number];
  points: KeyPoint[];
  forms: KeyForm[];
  spread?: { [target: string]: { mode?: 'local' | 'whole', radius?: number } };
}

const MAX_POINTS = 256, MAX_FORMS = 32, MAX_OFFSET = 4096;

// 受け取った JSON を確かめて、使える形にする。他人の .p2d にも入っているので、おかしな値は捨てる
export function parseKeyforms(source: any): { data: KeyformData, warnings: string[] } {
  let warnings: string[] = [];
  if (!source || typeof source !== 'object') return { data: null, warnings: ['キーフォームのデータがありません'] };
  if (source.format !== undefined && source.format !== 'p2d-keyforms') return { data: null, warnings: ['キーフォームの形式が違います'] };
  if (1 < source.version) return { data: null, warnings: [`新しい版(${source.version})のキーフォームは読めません`] };
  let pair = (value: any): [number, number] => Array.isArray(value) && Number.isFinite(value[0]) && Number.isFinite(value[1])
    && Math.abs(value[0]) <= 4 * MAX_OFFSET && Math.abs(value[1]) <= 4 * MAX_OFFSET ? [value[0], value[1]] : null;
  let canvas = pair(source.canvas);
  if (!canvas || canvas[0] <= 0 || canvas[1] <= 0) { canvas = null; warnings.push('canvas(基準の絵の大きさ)がないので、読み込んだ絵と同じとみなします'); }
  let points: KeyPoint[] = [], ids = new Set<string>();
  for (let item of Array.isArray(source.points) ? source.points.slice(0, MAX_POINTS) : []) {
    let at = pair(item?.at);
    if (!at || typeof item.id !== 'string' || typeof item.target !== 'string' || ids.has(item.id)) {
      warnings.push(`制御点「${item?.id}」は、id の重なりか、at / target の誤りがあるので使いません`);
      continue;
    }
    ids.add(item.id);
    points.push({ id: item.id, target: item.target, at: at });
  }
  let forms: KeyForm[] = [];
  for (let item of Array.isArray(source.forms) ? source.forms.slice(0, MAX_FORMS) : []) {
    let yaw = Number(item?.yaw ?? 0), pitch = Number(item?.pitch ?? 0);
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || 90 < Math.abs(yaw) || 90 < Math.abs(pitch)) { warnings.push('角度の誤った form があります'); continue; }
    if (!yaw && !pitch) { warnings.push('正面(yaw 0・pitch 0)の form は使いません(正面は原画のままにします)'); continue; }
    if (forms.some(form => form.yaw === yaw && form.pitch === pitch)) { warnings.push(`yaw ${yaw}・pitch ${pitch} の form が重なっています`); continue; }
    let read = (from: any) => {
      let found: { [id: string]: [number, number] } = {};
      for (let id of Object.keys(from && typeof from === 'object' ? from : {})) {
        let value = pair(from[id]);
        if (value && ids.has(id)) found[id] = value;
        else warnings.push(`yaw ${yaw}・pitch ${pitch} の「${id}」は、制御点が無いか値の誤りがあるので使いません`);
      }
      return found;
    };
    forms.push({ yaw: yaw, pitch: pitch, offsets: read(item.offsets), positions: read(item.positions) });
  }
  let spread: KeyformData['spread'] = {};
  for (let target of Object.keys(source.spread && typeof source.spread === 'object' ? source.spread : {})) {
    let item = source.spread[target];
    spread[target] = {
      ...(item?.mode === 'local' || item?.mode === 'whole' ? { mode: item.mode } : {}),
      ...(Number.isFinite(item?.radius) && 0 < item.radius ? { radius: Math.min(20, item.radius) } : {}),
    };
  }
  return { data: { format: 'p2d-keyforms', version: 1, canvas: canvas, points: points, forms: forms, spread: spread }, warnings: warnings };
}

// 節点 nodes(昇順)での値を 3 次エルミート補間するときの、各節点の重み。外側は端の値のまま
export function angleWeights(nodes: number[], angle: number): number[] {
  let weights = nodes.map(() => 0);
  let last = nodes.length - 1;
  if (last < 0) return weights;
  if (angle <= nodes[0]) { weights[0] = 1; return weights; }
  if (nodes[last] <= angle) { weights[last] = 1; return weights; }
  let i = 0;
  while (nodes[i + 1] < angle) i++;
  let width = nodes[i + 1] - nodes[i], t = (angle - nodes[i]) / width;
  let t2 = t * t, t3 = t2 * t;
  weights[i] += 2 * t3 - 3 * t2 + 1;
  weights[i + 1] += 3 * t2 - 2 * t3;
  // 傾き: 両隣の節点を結ぶ線。端は、その区間の線
  let slope = (node: number, amount: number) => {
    let a = Math.max(0, node - 1), b = Math.min(last, node + 1);
    amount *= width / (nodes[b] - nodes[a]);
    weights[b] += amount;
    weights[a] -= amount;
  };
  slope(i, t3 - 2 * t2 + t);
  slope(i + 1, t3 - t2);
  return weights;
}

interface Field {
  points: KeyPoint[]; xs: number[]; ys: number[]; radius: number;
  // form ごとの係数: 点の重み(x, y の並び)と、1次変換 [x0, xx, xy, y0, yx, yy]
  weights: Float64Array[]; affine: number[][];
  nowWeights: Float64Array; nowAffine: number[]; active: boolean; // いまの角度での係数
}

export class Keyforms {
  private fields: { [target: string]: Field } = {};
  private yaws: number[];
  private pitches: number[];

  // scale: 絵の実際の大きさ ÷ canvas。half: 顔の幅の半分(絵の座標)
  // standard: その角度で、標準の変形だけをした位置と、頭への追随率(positions を変位に直すのに使う)
  constructor(readonly data: KeyformData, scale: number, half: number,
    standard: (point: KeyPoint, x: number, y: number, yaw: number, pitch: number) => [number, number, number?]) {
    this.yaws = [...new Set([0, ...data.forms.map(form => form.yaw)])].sort((a, b) => a - b);
    this.pitches = [...new Set([0, ...data.forms.map(form => form.pitch)])].sort((a, b) => a - b);
    for (let target of new Set(data.points.map(point => point.target))) {
      let points = data.points.filter(point => point.target === target);
      let local = /^(face|head|hat|ear|hair)/.test(target);
      let spread = data.spread?.[target];
      let whole = spread?.mode ? spread.mode === 'whole' : !local;
      let xs = points.map(point => point.at[0] * scale), ys = points.map(point => point.at[1] * scale);
      let field: Field = {
        points: points, xs: xs, ys: ys, radius: (spread?.radius ?? 1) * half, weights: [], affine: [],
        nowWeights: new Float64Array(points.length * 2), nowAffine: [0, 0, 0, 0, 0, 0], active: false,
      };
      for (let form of data.forms) {
        let moves = points.map((point, i) => {
          if (form.offsets?.[point.id]) return form.offsets[point.id].map(value => value * scale);
          let goal = form.positions?.[point.id];
          if (!goal) return [0, 0];
          let from = standard(point, xs[i], ys[i], form.yaw, form.pitch);
          let follow = Math.max(0.2, from[2] ?? 1);
          return [(goal[0] * scale - from[0]) / follow, (goal[1] * scale - from[1]) / follow];
        });
        let affine = whole ? fitAffine(xs, ys, moves, half) : [0, 0, 0, 0, 0, 0];
        let rest = moves.map((move, i) => [
          move[0] - affine[0] - affine[1] * xs[i] - affine[2] * ys[i],
          move[1] - affine[3] - affine[4] * xs[i] - affine[5] * ys[i],
        ]);
        field.affine.push(affine);
        field.weights.push(solveRadial(xs, ys, field.radius, rest));
      }
      this.fields[target] = field;
    }
  }

  get targets(): string[] { return Object.keys(this.fields); }

  // いまの角度(度)での係数を用意する。draw のはじめに1回呼ぶ
  pose(yaw: number, pitch: number) {
    let amounts = this.formWeights(yaw, pitch);
    for (let target of Object.keys(this.fields)) {
      let field = this.fields[target];
      field.nowWeights.fill(0);
      field.nowAffine = [0, 0, 0, 0, 0, 0];
      amounts.forEach((amount, form) => {
        if (!amount) return;
        for (let i = 0; i < field.nowWeights.length; i++) field.nowWeights[i] += field.weights[form][i] * amount;
        for (let i = 0; i < 6; i++) field.nowAffine[i] += field.affine[form][i] * amount;
      });
      field.active = field.nowWeights.some(value => value !== 0) || field.nowAffine.some(value => value !== 0);
    }
  }

  // form ごとの重み
  formWeights(yaw: number, pitch: number): number[] {
    let amounts = this.data.forms.map(() => 0);
    let find = (y: number, p: number) => this.data.forms.findIndex(form => form.yaw === y && form.pitch === p);
    let ys = angleWeights(this.yaws, yaw), ps = angleWeights(this.pitches, pitch);
    this.yaws.forEach((y, i) => this.pitches.forEach((p, j) => {
      let amount = ys[i] * ps[j];
      if (!amount || (!y && !p)) return;
      let form = find(y, p);
      if (0 <= form) { amounts[form] += amount; return; }
      // 斜めの form が無ければ、左右だけの form と上下だけの form を足す
      let side = y ? find(y, 0) : -1, up = p ? find(0, p) : -1;
      if (0 <= side) amounts[side] += amount;
      if (0 <= up) amounts[up] += amount;
    }));
    return amounts;
  }

  // 点(正面の絵での位置)の、いまの角度での補正の変位を out に足す
  add(target: string, x: number, y: number, amount: number, out: number[]) {
    let field = this.fields[target];
    if (!field || !field.active || !amount) return;
    let a = field.nowAffine, w = field.nowWeights;
    let dx = a[0] + a[1] * x + a[2] * y, dy = a[3] + a[4] * x + a[5] * y;
    for (let i = 0; i < field.xs.length; i++) {
      let value = radial(Math.hypot(x - field.xs[i], y - field.ys[i]) / field.radius);
      if (!value) continue;
      dx += w[i * 2] * value;
      dy += w[i * 2 + 1] * value;
    }
    out[0] += dx * amount;
    out[1] += dy * amount;
  }
}

// ウェンドランド関数(2階まで連続、r >= 1 で 0)
function radial(r: number): number {
  if (1 <= r) return 0;
  let s = 1 - r;
  return s * s * s * s * (4 * r + 1);
}

// 点の上で moves に一致する、放射基底の重み。重なった点があっても解けるように、対角をわずかに足す
function solveRadial(xs: number[], ys: number[], radius: number, moves: number[][]): Float64Array {
  let n = xs.length;
  let rows = xs.map((x, i) => [...xs.map((other, j) => radial(Math.hypot(x - other, ys[i] - ys[j]) / radius) + (i === j ? 1e-6 : 0)), ...moves[i]]);
  let solved = eliminate(rows, n);
  let weights = new Float64Array(n * 2);
  solved.forEach((row, i) => { weights[i * 2] = row[0]; weights[i * 2 + 1] = row[1]; });
  return weights;
}

// 変位に合う1次変換。1点なら平行移動、一直線なら線に沿った伸びまで。点が少ないときに暴れないよう、伸びと傾きは控えめに寄せる
function fitAffine(xs: number[], ys: number[], moves: number[][], half: number): number[] {
  let n = xs.length, mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / n;
  let cx = mean(xs), cy = mean(ys), mx = mean(moves.map(move => move[0])), my = mean(moves.map(move => move[1]));
  let sxx = 0, sxy = 0, syy = 0, right = [[0, 0], [0, 0]];
  for (let i = 0; i < n; i++) {
    let x = (xs[i] - cx) / half, y = (ys[i] - cy) / half;
    sxx += x * x; sxy += x * y; syy += y * y;
    for (let k = 0; k < 2; k++) {
      let move = moves[i][k] - (k ? my : mx);
      right[0][k] += x * move; right[1][k] += y * move;
    }
  }
  let solved = eliminate([[sxx + 1e-4, sxy, ...right[0]], [sxy, syy + 1e-4, ...right[1]]], 2);
  let [xx, yx] = solved[0].map(value => value / half), [xy, yy] = solved[1].map(value => value / half);
  return [mx - xx * cx - xy * cy, xx, xy, my - yx * cx - yy * cy, yx, yy];
}

// 掃き出し法。rows は [係数 n 個, 右辺 2 個]
function eliminate(rows: number[][], n: number): number[][] {
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(rows[pivot][i]) < Math.abs(rows[j][i])) pivot = j;
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    let top = rows[i][i] || 1e-12;
    for (let k = i; k < n + 2; k++) rows[i][k] /= top;
    for (let j = 0; j < n; j++) {
      if (j === i || !rows[j][i]) continue;
      let factor = rows[j][i];
      for (let k = i; k < n + 2; k++) rows[j][k] -= factor * rows[i][k];
    }
  }
  return rows.map(row => row.slice(n, n + 2));
}
