// 2Dの顔の試験ページを out/ に作る。out/index.html をブラウザで開けば動く(サーバは要らない)。
// 使い方(リポジトリの直下で): node tools/puppet-lab/build.mjs
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const { build } = createRequire(resolve(root, 'package.json'))('esbuild');
const out = resolve(here, 'out');

mkdirSync(out, { recursive: true });
await build({
  entryPoints: [resolve(here, 'lab.ts')],
  outfile: resolve(out, 'lab.js'),
  bundle: true, format: 'iife', target: 'es2020', minify: true, sourcemap: false,
  absWorkingDir: root,
  // ag-psd のデバッグ用の require('util') は使わないので、本体のビルドと同じ代用品に差し替える
  alias: { util: resolve(root, 'src/shims/util.ts') },
  logLevel: 'info',
});
copyFileSync(resolve(here, 'index.html'), resolve(out, 'index.html'));
console.log('作りました: ' + resolve(out, 'index.html'));
