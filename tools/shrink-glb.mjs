// 置物用の GLB を軽くして、models.json の1件分を出力する。
// 使い方: node shrink-glb.mjs <入力.glb> <出力.glb> [最大px(既定 1024)] [--faces 30000] [--name 岩] [--height 0.6]
// テクスチャを縮める。メッシュは --faces を付けたときだけ減らす。
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, weld } from '@gltf-transform/functions';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const positional = [];
const options = {};
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) options[args[i].slice(2)] = args[++i];
  else positional.push(args[i]);
}
const [input, output, size = '1024'] = positional;
const maxSize = Number(size);
if (!input || !output || !(0 < maxSize)) {
  console.error('使い方: node shrink-glb.mjs <入力.glb> <出力.glb> [最大px] [--faces 目標ポリゴン数] [--name 表示名] [--height 高さ(マス)]');
  process.exit(1);
}

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const document = await io.readBinary(new Uint8Array(readFileSync(input)));
const root = document.getRoot();
const scene = root.getDefaultScene() || root.listScenes()[0];

function countTriangles() {
  let total = 0;
  for (const node of root.listNodes()) {
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      const indices = primitive.getIndices() || primitive.getAttribute('POSITION');
      if (primitive.getMode() === 4) total += indices.getCount() / 3;
    }
  }
  return Math.round(total);
}

const before = countTriangles();
const target = Number(options.faces);
if (0 < target && target < before) {
  await document.transform(weld());
  // 形が崩れない範囲で減らす。届かなければ許す誤差を少しずつ広げる
  for (const error of [0.002, 0.01, 0.03]) {
    const current = countTriangles();
    if (current <= target * 1.05) break;
    await document.transform(simplify({ simplifier: MeshoptSimplifier, ratio: target / current, error }));
  }
}

const textures = [];
for (const texture of root.listTextures()) {
  const data = texture.getImage();
  const { width, height, format } = await sharp(data).metadata();
  if (Math.max(width, height) <= maxSize || !['png', 'jpeg', 'webp'].includes(format)) {
    textures.push(`${width}x${height}`);
    continue;
  }
  const resized = sharp(data).resize({ width: maxSize, height: maxSize, fit: 'inside' });
  const encoded = format === 'png' ? resized.png({ compressionLevel: 9 })
    : format === 'webp' ? resized.webp({ quality: 90 }) : resized.jpeg({ quality: 92 });
  const result = await encoded.toBuffer({ resolveWithObject: true });
  texture.setImage(new Uint8Array(result.data));
  textures.push(`${width}x${height}→${result.info.width}x${result.info.height}`);
}

const binary = await io.writeBinary(document);
writeFileSync(output, binary, { flag: 'wx' }); // 既にあるファイルは上書きしない

const megabytes = bytes => `${(bytes / 1048576).toFixed(2)}MB`;
const { min, max } = getBounds(scene);
const extent = axis => +(max[axis] - min[axis]).toFixed(3);
const after = countTriangles();
console.log(`ファイル: ${megabytes(readFileSync(input).length)} → ${megabytes(binary.length)}  ${output}`);
console.log(`ポリゴン数: ${before}${after !== before ? ` → ${after}` : ''}`);
console.log(`テクスチャ: ${textures.join('、') || 'なし'}`);
console.log(`外接箱: 横 ${extent(0)} / 高さ ${extent(1)} / 奥行き ${extent(2)}(大きさはアプリが自動で合わせます)`);
if (50000 < after) console.log('ポリゴンが多めです。--faces 30000 を付けると減らせます');
if (root.listSkins().length || root.listAnimations().length) console.log('骨やアニメーションは、置物では使いません');

const id = basename(output).replace(/\.glb$/i, '').replace(/-small$/i, '').replace(/[^A-Za-z0-9_-]/g, '') || 'prop';
console.log(`\nmodels.json の1件分(R2 には props/${basename(output)} としてアップロードします):`);
console.log(JSON.stringify({
  id, name: options.name || id, file: `props/${basename(output)}`, size: binary.length, kind: 'prop', height: Number(options.height) || 1,
}));
