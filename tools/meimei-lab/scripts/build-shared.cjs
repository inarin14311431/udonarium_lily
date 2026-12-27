'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const {createHash} = require('node:crypto')

// シラモとメイメイを独立して読み込めるようにする。公開するファイルだけを生成。
module.exports = function buildShared({root, destination, source, vision}) {
  const dir = path.join(root, 'source/shared')
  const text = f => fs.readFileSync(path.join(dir, f), 'utf8').replaceAll('\r', '')
  const image = f => JSON.stringify(fs.readFileSync(path.join(dir, f)).toString('base64'))
  const script = names => names.map(text).join('\n;\n')
  const emit = (name, code) => {
    const size = Buffer.byteLength(code)
    assert(size < 25 * 1024 * 1024, name)
    assert.doesNotMatch(code, /file:\/\/|[a-z]:[\\/]+(?:users|documents|temp|ai)[\\/]+|localhost|127\.0\.0\.1|\/home\/|\/Users\//i, name)
    if (name.endsWith('.js')) new vm.Script(code, {filename:name})
    fs.writeFileSync(path.join(destination, name), code)
    const id = createHash('sha256').update(code).digest('hex').slice(0, 16)
    console.log('lab/' + name, size, id)
    return '/lab/' + name + '?v=' + id
  }
  fs.mkdirSync(path.join(destination, 'shared'), {recursive:true})

  // M54 の単体版を唯一の原稿にして、メイメイを二重管理しない。
  const first = source.indexOf('// M24 固定視点')
  const last = source.indexOf('module.exports=Meimei53', first)
  const data = source.match(/<script id="payload54" type="application\/json">([\s\S]*?)<\/script>/)
  assert(first > 0 && last > first && data && JSON.parse(data[1]).views.length === 5)
  const renderer = source.slice(first, last + 'module.exports=Meimei53'.length)
  const meimei = emit('shared/meimei.js', [
    ';(function(module){', renderer, 'function dataMeimei55(){return ' + data[1] + '}',
    text('meimei55.js'), '})();'
  ].join('\n;\n'))

  const siramo = emit('shared/siramo.js', [
    ';(function(){',
    'const hairFlow55=' + text('flow.json'),
    'const sides70=' + image('suitSides.png'),
    'const formalPNG25=' + image('formal.png'),
    'const suitPNG55=' + image('suit.png'),
    'const hairOriginal19=' + text('hair19.json'),
    'const portraitDefault55=' + text('siramo.json'),
    script(['eyes70.js','expression.js','shape.js','head70.js','strand-field.js',
            'hair70.js','sleeves70.js','tailor25.js','torso70.js','portrait.js']),
    '})();'
  ].join('\n;\n'))

  // ファイル取込用の変換器はリリィ本体と同じ依存関係でビルドする。
  const repo = path.resolve(root, '../..')
  const local = require('node:module').createRequire(path.join(repo, 'package.json'))
  const pkg = dep => path.dirname(local.resolve(dep + '/package.json'))
  const licenses = ['ag-psd','pako','base64-js'].map(dep =>
    dep+'\n'+fs.readFileSync(path.join(pkg(dep),'LICENSE'),'utf8')).join('\n')
  const bundle = local('esbuild').buildSync({
    absWorkingDir:repo,entryPoints:[path.join(dir,'puppet55.ts')],
    bundle:true,format:'iife',platform:'browser',target:'es2020',
    minify:true,sourcemap:false,write:false,legalComments:'inline',
    banner:{js:'/*\n'+licenses.replaceAll('*/','* /')+'\n*/'},
    alias:{'@lily':repo,'ag-psd':pkg('ag-psd'),util:path.join(repo,'src/shims/util.ts')}
  })
  const puppet = emit('shared/puppet.js', bundle.outputFiles[0].text)

  const urls = JSON.stringify({siramo,meimei,vision,puppet})
  const app = emit('shared/app.js', 'const labScripts=' + urls + ';\n' +
    script(['loader.js','profile.js','strand-dynamics.js','strand-profiles.js',
            'temple70.js','shift25.js','tracking54.js','camera54.js','app.js']))
  const css = emit('shared/lab.css', text('ui.css'))
  const html = text('index.html').replace('__LAB_JS__',app).replace('__LAB_CSS__',css)
  assert.doesNotMatch(html, /(?:src|href)=["'](?:https?:|\/\/)|<style|<script(?! src=)|__LAB_/i)
  emit('index.html', html)
}
