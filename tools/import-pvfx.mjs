// PVFX Foundry(CC0 のドット絵エフェクト集)から、卓で使う分を選んで effects.json と絵を作る。
// 使い方: node tools/import-pvfx.mjs <展開したフォルダ> <出力先フォルダ>
// 出力先に effects/*.png と effects.json ができる。Worker の R2 へ同じ構成で置く。
import fs from 'fs';
import path from 'path';

// [プログラム名, 表示名, mode(省略は stand)]
const PICKS = [
  // 攻撃・命中
  ['melee/sword-combo', '斬撃'],
  ['melee/spin-slash', '回転斬り'],
  ['melee/dagger-slash', '短剣'],
  ['melee/spear-thrust', '刺突'],
  ['melee/hammer-smash', '叩きつけ'],
  ['melee/whip-crack', '鞭'],
  ['impacts/hit-spark', '火花'],
  ['impacts/crit-hit', '会心'],
  ['impacts/block-guard', '防御'],
  ['impacts/death-poof', '消滅'],
  ['impacts/ground-slam', '地割れ', 'floor'],
  // 魔法
  ['explosions/small-explosion', '爆発'],
  ['explosions/big-explosion', '大爆発'],
  ['fire/fireball-impact', '火球'],
  ['fire/fire-pillar', '火柱'],
  ['lightning/lightning-strike', '落雷'],
  ['ice/ice-spike', '氷柱'],
  ['ice/frost-nova', '氷結', 'floor'],
  ['water/water-splash', '水しぶき'],
  ['holy/holy-heal', '回復'],
  ['holy/holy-smite', '聖なる一撃'],
  ['holy/resurrect', '蘇生'],
  ['shadow/curse', '呪い'],
  ['shadow/shadow-burst', '闇の爆発'],
  ['arcane/magic-circle', '魔法陣', 'floor'],
  ['arcane/teleport-in', '転移'],
  ['ui/level-up', 'レベルアップ'],
  ['ui/heal-plus', '回復+'],
  // 感情
  ['emotes/alert-exclaim', '！'],
  ['emotes/question-mark', '？'],
  ['emotes/heart-pop', 'ハート'],
  ['emotes/sweat-drop', '汗'],
  ['emotes/lightbulb-idea', 'ひらめき'],
  ['emotes/anger-vein', '怒り'],
  ['emotes/music-notes', '音符'],
  // 場に残る
  ['fire/campfire', 'たき火'],
  ['fire/fire-tornado', '炎の渦'],
  ['fire/ground-flames', '地面の炎', 'floor'],
  ['ui/loot-beam', '光の柱'],
  ['shadow/ghost-wisp', '鬼火'],
  ['telegraphs/aoe-circle-loop', '範囲警告', 'floor'],
  ['holy/sanctuary', '聖域', 'floor'],
  ['ice/frozen-ground', '凍った地面', 'floor'],
  // コマに付く状態
  ['status/burning-aura', '燃焼', 'attach'],
  ['status/frozen-chill', '凍結', 'attach'],
  ['status/poisoned', '毒', 'attach'],
  ['status/sleep', '睡眠', 'attach'],
  ['status/stun-stars', '気絶', 'attach'],
  ['status/confused', '混乱', 'attach'],
  ['status/charm-hearts', '魅了', 'attach'],
  ['status/bleeding', '出血', 'attach'],
  ['status/blessed', '加護', 'attach'],
  ['status/power-up-aura', '強化', 'attach'],
  ['status/berserk', '狂暴', 'attach'],
  ['status/target-mark', '標的', 'attach'],
  ['holy/shield-bubble', '結界', 'attach'],
];

// 頭の上に出す絵(出したときの高さを1マスにする)
const LIFTED = new Set(['emotes/alert-exclaim', 'emotes/question-mark', 'emotes/heart-pop', 'emotes/sweat-drop', 'emotes/lightbulb-idea', 'emotes/anger-vein', 'emotes/music-notes', 'status/stun-stars']);

const [root, out] = process.argv.slice(2);
if (!root || !out) {
  console.error('使い方: node tools/import-pvfx.mjs <展開したフォルダ> <出力先フォルダ>');
  process.exit(1);
}
fs.mkdirSync(path.join(out, 'effects'), { recursive: true });

const list = [];
for (const [program, label, mode = 'stand'] of PICKS) {
  const dir = path.join(root, 'effects', ...program.split('/'), 'lit', 'grid');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const [width, height] = manifest.source_size;
  const seconds = manifest.frames.reduce((sum, f) => sum + f.duration.numerator_ms / f.duration.denominator, 0) / 1000;
  const loop = manifest.loop_mode === 'loop';
  const name = 'pvfx-' + program.replace('/', '-') + '-v1.png';
  fs.copyFileSync(path.join(dir, 'sprite-sheet.png'), path.join(out, 'effects', name));
  list.push({
    id: 'pvfx-' + program.replace('/', '-'),
    label: label,
    file: 'effects/' + name,
    mode: mode,
    life: loop ? 'stay' : 'once',
    seconds: Math.round(seconds * 1000) / 1000,
    size: Math.max(0.75, Math.round(Math.max(width, height) / 48 * 4) / 4),
    loop: loop,
    blend: 'normal',
    frames: manifest.frames.length,
    columns: 8,
    fps: Math.round(manifest.frames.length / seconds * 100) / 100,
    pixel: true,
    ...(LIFTED.has(program) ? { lift: 1 } : {}),
  });
}
fs.writeFileSync(path.join(out, 'effects.json'), JSON.stringify(list, null, 2));
console.log(list.length + ' 件を ' + out + ' に作りました');
