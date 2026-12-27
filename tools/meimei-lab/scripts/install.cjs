// リリィのビルド後、公開用フォルダに Web 版と従来の試験ページを共存させる。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const dest=path.resolve(process.argv[2]||path.join(root,'../../dist/udonarium_lily'))
const lab=path.join(dest,'lab'),classic=path.join(lab,'classic')
const read=file=>fs.readFileSync(file,'utf8')
assert(fs.existsSync(path.join(dest,'index.html'))&&fs.existsSync(path.join(dest,'assets/config.yaml')),'リリィの配布フォルダーを指定してください')
assert(!/localhost|127\.0\.0\.1/i.test(read(path.join(dest,'assets/config.yaml'))),'公開用 config.yaml を確認してください')
const legacy=process.argv[3]?path.resolve(process.argv[3]):path.join(root,'../puppet-lab/out')
const old=read(path.join(legacy,'index.html'))
assert(old.includes('src="lab.js"')&&old.includes('2Dの顔 試験ページ'),'旧ラボのビルドを確認してください')
const oldJs=fs.readFileSync(path.join(legacy,'lab.js'))
require('./build-lab.cjs')
const pub=path.join(root,'public/lab')
const assets=['hero.webp','hero-motion.webp','details-eye.webp','details-mouth.webp','demo.jpg','vowels.jpg','hair.jpg','jaw.jpg','moving.webp','turns.webp']
const files=['index.html','meimei/index.html',...fs.readdirSync(path.join(pub,'shared')).filter(f=>/^(app|meimei|siramo|puppet)\.js$|^lab\.css$/.test(f)).map(f=>'shared/'+f),'runtime54.js','vision54.js','lab54.css','favicon.svg','research/index.html','research/research.js','research/style.css',...assets.map(a=>'research/art/'+a)]
for(const f of files)assert(fs.statSync(path.join(pub,f)).size>0,f)
fs.mkdirSync(classic,{recursive:true})
fs.writeFileSync(path.join(classic,'index.html'),old.replace('</h1>','</h1><a href="/lab/" style="font-size:13px;color:inherit;">共通ラボへ ↗</a>'))
fs.writeFileSync(path.join(classic,'lab.js'),oldJs)
// 古い HTML がまだキャッシュにある場合も壊さない。
fs.writeFileSync(path.join(lab,'lab.js'),oldJs)
for(const f of files){
  const file=path.join(lab,f)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.copyFileSync(path.join(pub,f),file)
}
const headers=path.join(dest,'_headers')
const current=fs.existsSync(headers)?read(headers):''
const other=current.replace(/# BEGIN MEIMEI LAB[\s\S]*?# END MEIMEI LAB\s*/g,'').trimEnd()
fs.writeFileSync(headers,(other?other+'\n\n':'')+read(path.join(root,'pages-headers.txt')).trim()+'\n')
console.log('ラボと研究記録を配置しました',lab)
