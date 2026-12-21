// 体の回転の絵(__turn_R24 など)の寸法を、段階ごとに測る(E35)。
// 使い方: node tools/puppet-lab/measure-turn.mjs <manifest.json> [R|L]
// 顔の幅(face_skin の幅)を 1 として、各部位の「中心x」「幅」「上端y」「下端y」を、段階ごとに並べる。
// 見るところ: 段階どうしで、上端・下端(縦の寸法)が大きくずれていないか。中心が行ったり来たりしていないか。
// manifest の bbox は [x, y, 幅, 高さ]。0° は、正面の絵(置き換え元)。
import fs from 'node:fs';
const file = process.argv[2];
const dir = (process.argv[3] || 'R').toUpperCase();
if (!file) { console.error('manifest.json を指定してください'); process.exit(1); }
const man = JSON.parse(fs.readFileSync(file, 'utf8'));
const parts = man.parts, byId = new Map(parts.map(p => [p.id, p]));
const fw = byId.get('face_skin')?.bbox?.[2] ?? 1;
const rows = new Map();
for (const p of parts) {
  const t = p.turn; if (!t || t.direction !== dir || !p.bbox) continue;
  const base = p.id.replace(/__turn_[RL]\d*$/, '');
  const front = byId.get(base) ?? byId.get(p.replace_ids?.[0]);
  if (!rows.has(base)) rows.set(base, new Map());
  const r = rows.get(base);
  if (front?.bbox && !r.has(0)) r.set(0, front.bbox);
  r.set(t.degrees, p.bbox);
}
const degs = [...new Set([...rows.values()].flatMap(r => [...r.keys()]))].sort((a, b) => a - b);
const f = v => (v / fw).toFixed(2).padStart(6);
console.log(`顔の幅 = ${fw}px。顔の幅に対する比。 [中心x / 幅 / 上端y / 下端y] ()内は、正面との差(下端は、上端+高さ)`);
for (const [base, r] of rows) {
  console.log('\n' + base);
  const ref = r.get(0);
  for (const d of degs) {
    const b = r.get(d); if (!b) continue;
    const dt = ref && d ? (b[1] - ref[1]) / fw : 0, db = ref && d ? (b[1] + b[3] - ref[1] - ref[3]) / fw : 0;
    // つなぎ目(腕の上端・下端、襟など)が、正面と 0.04 以上ずれると、段階の切り替えで、段差になる。※ を付ける
    const dd = ref && d ? `  (正面との差: 上端${dt.toFixed(2)} 下端${db.toFixed(2)})${Math.abs(dt) > 0.04 || Math.abs(db) > 0.04 ? ' ※' : ''}` : '';
    console.log(`  ${String(d).padStart(2)}° ${f(b[0] + b[2] / 2)} ${f(b[2])} ${f(b[1])} ${f(b[1] + b[3])}${dd}`);
  }
}
