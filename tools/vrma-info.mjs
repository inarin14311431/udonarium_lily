// VRMA(VRM Animation)の中身を表示して、actions.json の1件分を出力する。ファイルは変えない。
// 使い方: node vrma-info.mjs draw.vrma [表示名]
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

const [file, label] = process.argv.slice(2);
if (!file) {
  console.error('使い方: node vrma-info.mjs モーション.vrma [表示名]');
  process.exit(1);
}

const buffer = readFileSync(file);
if (buffer.toString('ascii', 0, 4) !== 'glTF') throw new Error('VRMA(glb 形式)ではありません');
const jsonLength = buffer.readUInt32LE(12);
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength));
const binary = buffer.subarray(20 + jsonLength + 8);
const extension = gltf.extensions?.VRMC_vrm_animation;
if (!extension) throw new Error('VRMC_vrm_animation がありません');

// float の値を読む
function read(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[accessor.type];
  const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const stride = view.byteStride || size * 4;
  return Array.from({ length: accessor.count }, (_, row) =>
    Array.from({ length: size }, (_, column) => binary.readFloatLE(start + row * stride + column * 4)));
}

const bones = new Map(Object.entries(extension.humanoid.humanBones).map(([name, value]) => [value.node, name]));
const expressions = new Map();
for (const group of ['preset', 'custom']) {
  for (const [name, value] of Object.entries(extension.expressions?.[group] || {})) expressions.set(value.node, name);
}

let duration = 0;
let hips = null;
const usedBones = new Set();
const usedExpressions = [];
for (const animation of gltf.animations.slice(0, 1)) {
  for (const channel of animation.channels) {
    const sampler = animation.samplers[channel.sampler];
    const times = read(sampler.input);
    duration = Math.max(duration, times[times.length - 1][0]);
    const node = channel.target.node;
    if (expressions.has(node)) {
      // 表情は node の移動の x が強さ
      const values = read(sampler.output).map(value => value[0]);
      usedExpressions.push(`${expressions.get(node)}(最大 ${Math.max(...values).toFixed(2)}、最後 ${values.at(-1).toFixed(2)})`);
    } else if (bones.has(node)) {
      usedBones.add(bones.get(node));
      if (channel.target.path === 'translation') hips = read(sampler.output);
    }
  }
}

console.log(`ファイル: ${basename(file)}(${Math.round(statSync(file).size / 1024)}KB)`);
console.log(`長さ: ${duration.toFixed(1)} 秒`);
console.log(`表情: ${usedExpressions.join('、') || 'なし'}`);
console.log(`ボーン: ${usedBones.size} 本(${[...usedBones].join(', ')})`);
if (hips) {
  const range = axis => {
    const values = hips.map(value => value[axis]);
    return (Math.max(...values) - Math.min(...values)).toFixed(2);
  };
  console.log(`腰の移動の幅: 左右 ${range(0)}m / 上下 ${range(1)}m / 前後 ${range(2)}m`);
}

const id = basename(file).replace(/\.vrma$/i, '').replace(/[^A-Za-z0-9_-]/g, '') || 'action';
console.log('\nactions.json の1件分(R2 には file の名前でアップロードします):');
console.log(JSON.stringify(
  { id, label: label || id, file: `actions/${id}-v1.vrma`, end: 'hold', figure: true, models: ['*'], gesture: null, view: 'full' }));
