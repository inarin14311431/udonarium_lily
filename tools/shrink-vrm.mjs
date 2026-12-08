// VRM 内のテクスチャを縮小して、配信用の軽量版を作る。
// 使い方: node shrink-vrm.mjs <入力.vrm> <出力.vrm> [最大px(既定 2048)]
// 画像以外(メッシュ・ボーン・作者や利用許諾などのメタ情報)は変えない。
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const [input, output, size = '2048'] = process.argv.slice(2);
const maxSize = Number(size);
if (!input || !output || !(0 < maxSize)) {
  console.error('使い方: node shrink-vrm.mjs <入力.vrm> <出力.vrm> [最大px]');
  process.exit(1);
}

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const source = readFileSync(input);
if (source.readUInt32LE(0) !== GLB_MAGIC) throw new Error('VRM(GLB)ではありません');
let json, bin;
for (let offset = 12; offset < source.length;) {
  const length = source.readUInt32LE(offset);
  const type = source.readUInt32LE(offset + 4);
  const data = source.subarray(offset + 8, offset + 8 + length);
  if (type === CHUNK_JSON) json = JSON.parse(data.toString('utf8'));
  if (type === CHUNK_BIN) bin = data;
  offset += 8 + length;
}
if (!json || !bin) throw new Error('GLB の中身を読めません');
if (json.buffers.length !== 1) throw new Error('バッファが複数ある VRM には対応していません');

const views = json.bufferViews.map(view => {
  const start = view.byteOffset || 0;
  return bin.subarray(start, start + view.byteLength);
});

for (const [index, image] of (json.images || []).entries()) {
  if (image.bufferView === undefined) continue;
  const data = views[image.bufferView];
  const { width, height, format } = await sharp(data).metadata();
  if (Math.max(width, height) <= maxSize) continue;
  if (format !== 'png' && format !== 'jpeg') continue;
  const resized = sharp(data).resize({ width: maxSize, height: maxSize, fit: 'inside' });
  views[image.bufferView] = await (format === 'png' ? resized.png({ compressionLevel: 9 }) : resized.jpeg({ quality: 92 })).toBuffer();
  console.log(`画像${index}: ${width}x${height} → 最大${maxSize}px`);
}

const pad = (data, fill) => Buffer.concat([data, Buffer.alloc((4 - data.length % 4) % 4, fill)]);

const parts = [];
let byteOffset = 0;
json.bufferViews.forEach((view, index) => {
  view.byteOffset = byteOffset;
  view.byteLength = views[index].length;
  parts.push(pad(views[index], 0));
  byteOffset += parts[index].length;
});
json.buffers[0].byteLength = byteOffset;

const chunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.writeUInt32LE(data.length, 0);
  head.writeUInt32LE(type, 4);
  return Buffer.concat([head, data]);
};
const body = Buffer.concat([
  chunk(CHUNK_JSON, pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20)),
  chunk(CHUNK_BIN, Buffer.concat(parts)),
]);
const header = Buffer.alloc(12);
header.writeUInt32LE(GLB_MAGIC, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + body.length, 8);

writeFileSync(output, Buffer.concat([header, body]), { flag: 'wx' }); // 既にあるファイルは上書きしない
console.log(`${(source.length / 1048576).toFixed(1)}MB → ${((12 + body.length) / 1048576).toFixed(1)}MB: ${output}`);
