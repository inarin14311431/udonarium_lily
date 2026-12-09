// エフェクト素材(動くWebP / PNG(APNG)/ GIF / スプライトシート)の大きさ・コマ数・長さを表示して、
// effects.json の1件分を出力する。ファイルは変えない。
// 使い方:
//   動く画像:           node effect-info.mjs spark.webp 火花
//   スプライトシート:   node effect-info.mjs flame.webp 炎 --frames 12 --columns 4 --fps 10
// 追加の指定: --mode floor|stand|attach  --life stay|once  --size 1.5  --blend add  --no-loop  --seconds 0.8
import { statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2);
const options = {};
const positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--no-loop') options.loop = false;
  else if (args[i].startsWith('--')) options[args[i].slice(2)] = args[++i];
  else positional.push(args[i]);
}
const [file, label] = positional;
if (!file) {
  console.error('使い方: node effect-info.mjs 素材.webp [表示名] [--frames N --columns C --fps F] [--mode stand] [--life once] [--size 1] [--blend add]');
  process.exit(1);
}

const bytes = statSync(file).size;
const meta = await sharp(file, { animated: true }).metadata();
const sheet = options.frames && options.columns;
const width = meta.width;
const frameHeight = meta.pageHeight || meta.height;
const pages = meta.pages || 1;
const delays = meta.delay || [];
const total = delays.reduce((sum, ms) => sum + (ms || 100), 0) / 1000;

console.log(`ファイル: ${basename(file)}(${Math.round(bytes / 1024)}KB)`);
if (sheet) {
  const frames = Number(options.frames);
  const columns = Number(options.columns);
  const fps = Number(options.fps || 12);
  const rows = Math.ceil(frames / columns);
  console.log(`スプライトシート: ${width}×${frameHeight}px、${columns}列×${rows}行、1コマ ${Math.floor(width / columns)}×${Math.floor(frameHeight / rows)}px、${frames}コマ`);
  console.log(`長さ: ${(frames / fps).toFixed(2)} 秒(毎秒 ${fps} コマ)`);
} else {
  console.log(`画像: ${width}×${frameHeight}px、${pages}コマ、${pages > 1 ? `長さ ${total.toFixed(2)} 秒` : '静止画'}`);
  if (pages > 1 && !meta.hasAlpha) console.log('注意: 透明(アルファ)がありません');
}
if (!meta.hasAlpha) console.log('注意: 透明(アルファ)がありません。背景が四角く出ます');
if (bytes > 500 * 1024) console.log('注意: 500KB を超えています。各ブラウザが読み込むので、小さくするのがおすすめです');
if (width > 1024 || frameHeight > 1024) console.log('注意: 大きい絵です。表示は最大 512px に縮めて使います');

const id = basename(file, extname(file)).replace(/-v\d+$/, '');
const entry = {
  id,
  label: label || id,
  file: `effects/${basename(file)}`,
  mode: options.mode || 'stand',
  life: options.life || 'stay',
  seconds: options.seconds ? Number(options.seconds) : Number((sheet ? Number(options.frames) / Number(options.fps || 12) : total).toFixed(2)),
  size: Number(options.size || 1),
  loop: options.loop === false ? false : (options.life || 'stay') !== 'once',
  blend: options.blend || 'normal',
};
if (sheet) Object.assign(entry, { frames: Number(options.frames), columns: Number(options.columns), fps: Number(options.fps || 12) });
console.log('\neffects.json の1件分:');
console.log(JSON.stringify(entry));
