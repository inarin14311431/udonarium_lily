// 動作確認用のエフェクト素材を、コードだけで作る(外部の素材は使わない)。
// 光る円・広がる輪・昇る粒を、透明な動くWebPとスプライトシート(横並びの連番)で書き出し、effects.json も出す。
// 使い方: node make-test-effects.mjs 出力フォルダ
import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const out = process.argv[2];
if (!out) {
  console.error('使い方: node make-test-effects.mjs 出力フォルダ');
  process.exit(1);
}
mkdirSync(join(out, 'effects'), { recursive: true });

// ---- 描く道具(RGBA、0〜255) ----
function canvas(size) {
  return { size, data: Buffer.alloc(size * size * 4) };
}

// 加算で色をのせる(アルファは最大を取る)
function plot(image, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= image.size || y >= image.size || a <= 0) return;
  const i = (y * image.size + x) * 4;
  const d = image.data;
  const alpha = Math.min(1, a / 255);
  d[i] = Math.min(255, d[i] + r * alpha);
  d[i + 1] = Math.min(255, d[i + 1] + g * alpha);
  d[i + 2] = Math.min(255, d[i + 2] + b * alpha);
  d[i + 3] = Math.min(255, Math.max(d[i + 3], a));
}

// 中心からの距離 d に応じた強さを、画像全体に塗る
function paint(image, color, strength) {
  const c = (image.size - 1) / 2;
  for (let y = 0; y < image.size; y++) {
    for (let x = 0; x < image.size; x++) {
      const k = strength(Math.hypot(x - c, y - c) / c, Math.atan2(y - c, x - c));
      if (k > 0) plot(image, x, y, color[0], color[1], color[2], 255 * Math.min(1, k));
    }
  }
}

const ring = (d, center, width) => Math.max(0, 1 - Math.abs(d - center) / width);

// ---- 各エフェクト ----
// 火花: 中心が光って、線が放射状に飛ぶ
function spark(t) {
  const image = canvas(128);
  const fade = 1 - t;
  paint(image, [255, 220, 120], (d, a) => {
    const rays = Math.pow(Math.max(0, Math.cos(a * 4)), 12) * ring(d, 0.15 + t * 0.7, 0.18);
    const core = Math.max(0, 1 - d / (0.35 * (1 - t) + 0.05)) ** 2;
    return (rays + core) * fade;
  });
  return image;
}

// 魔法陣: 二重の輪と、回る目盛り(床に貼る)
function circle(t) {
  const image = canvas(256);
  const turn = t * Math.PI * 2 / 6;
  paint(image, [120, 200, 255], (d, a) => {
    const outer = ring(d, 0.92, 0.025);
    const inner = ring(d, 0.62, 0.02);
    const ticks = ring(d, 0.77, 0.07) * (Math.cos((a + turn) * 12) > 0.6 ? 1 : 0);
    const star = ring(d, 0.4, 0.015) * (Math.cos((a - turn * 2) * 5) > 0.2 ? 1 : 0);
    const glow = Math.max(0, 1 - d) * 0.12;
    return outer + inner + ticks * 0.8 + star * 0.8 + glow;
  });
  return image;
}

// 炎: 昇る粒(スプライトシート用)
function flame(t) {
  const image = canvas(128);
  const c = 63.5;
  for (let n = 0; n < 40; n++) {
    const seed = n * 12.9898;
    const lane = (Math.sin(seed) * 0.5 + 0.5) * 0.7 - 0.35;
    const rise = (t + (Math.sin(seed * 3.1) * 0.5 + 0.5)) % 1;
    const x = c + lane * 100 * (1 - rise * 0.6) + Math.sin(rise * 9 + n) * 4;
    const y = 120 - rise * 105;
    const radius = 17 * (1 - rise) + 3;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const k = Math.max(0, 1 - Math.hypot(dx, dy) / radius);
        plot(image, Math.round(x + dx), Math.round(y + dy), 255, 90 + 140 * (1 - rise), 20, 255 * Math.min(1, k * 1.6) * (1 - rise * 0.4));
      }
    }
  }
  return image;
}

// 爆発: 火の玉が広がって消える
function explosion(t) {
  const image = canvas(192);
  paint(image, [255, 150, 40], (d, a) => {
    const radius = 0.25 + t * 0.7;
    const body = Math.max(0, 1 - d / radius) ** 0.8 * (1 - t * 0.9);
    const shock = ring(d, radius, 0.06) * (1 - t);
    const rough = 1 + Math.sin(a * 7 + t * 5) * 0.08;
    return (body * 1.1 + shock) * rough;
  });
  return image;
}

// 守り: 足元から広がる輪が繰り返す(コマに付ける)
function aura(t) {
  const image = canvas(160);
  paint(image, [140, 255, 170], (d) => {
    const wave = (t + 0) % 1;
    const second = (wave + 0.5) % 1;
    return 1.8 * (ring(d, 0.2 + wave * 0.75, 0.12) * (1 - wave) + ring(d, 0.2 + second * 0.75, 0.12) * (1 - second));
  });
  return image;
}

// ---- 書き出し ----
async function animated(name, make, frames, seconds) {
  const images = Array.from({ length: frames }, (_, i) => make(i / frames));
  const size = images[0].size;
  const file = join(out, 'effects', name);
  await sharp(Buffer.concat(images.map(image => image.data)), { raw: { width: size, height: size * frames, channels: 4, pageHeight: size } })
    .webp({ loop: 0, delay: Array(frames).fill(Math.round(seconds * 1000 / frames)), quality: 85, alphaQuality: 95, effort: 4 })
    .toFile(file);
  return file;
}

async function sheet(name, make, frames, columns) {
  const images = Array.from({ length: frames }, (_, i) => make(i / frames));
  const size = images[0].size;
  const rows = Math.ceil(frames / columns);
  const data = Buffer.alloc(size * columns * size * rows * 4);
  images.forEach((image, index) => {
    const ox = (index % columns) * size;
    const oy = Math.floor(index / columns) * size;
    for (let y = 0; y < size; y++) image.data.copy(data, ((oy + y) * size * columns + ox) * 4, y * size * 4, (y + 1) * size * 4);
  });
  const file = join(out, 'effects', name);
  await sharp(data, { raw: { width: size * columns, height: size * rows, channels: 4 } }).webp({ quality: 85, alphaQuality: 95, effort: 4 }).toFile(file);
  return file;
}

const list = [];
const add = (entry, file) => list.push({ ...entry, size: entry.size, _kb: Math.round(statSync(file).size / 1024) });

add({ id: 'spark', label: '火花', file: 'effects/spark-v1.webp', mode: 'stand', life: 'once', seconds: 0.8, size: 1, loop: false, blend: 'add' },
  await animated('spark-v1.webp', spark, 10, 0.8));
add({ id: 'explosion', label: '爆発', file: 'effects/explosion-v1.webp', mode: 'stand', life: 'once', seconds: 1.0, size: 2, loop: false, blend: 'add' },
  await animated('explosion-v1.webp', explosion, 14, 1.0));
add({ id: 'circle', label: '魔法陣', file: 'effects/circle-v1.webp', mode: 'floor', life: 'stay', seconds: 3, size: 3, loop: true, blend: 'add' },
  await animated('circle-v1.webp', circle, 24, 3));
add({ id: 'flame', label: '炎', file: 'effects/flame-v1.webp', mode: 'stand', life: 'stay', seconds: 1.2, size: 1, loop: true, blend: 'add', frames: 12, columns: 4, fps: 10 },
  await sheet('flame-v1.webp', flame, 12, 4));
add({ id: 'aura', label: '守り', file: 'effects/aura-v1.webp', mode: 'attach', life: 'stay', seconds: 1.6, size: 1.5, loop: true, blend: 'add' },
  await animated('aura-v1.webp', aura, 16, 1.6));

const entries = list.map(({ _kb, ...entry }) => entry);
writeFileSync(join(out, 'effects.json'), JSON.stringify(entries, null, 2) + '\n');
for (const item of list) console.log(`${item.file}  ${item._kb}KB`);
console.log(`${join(out, 'effects.json')} を書き出しました`);
