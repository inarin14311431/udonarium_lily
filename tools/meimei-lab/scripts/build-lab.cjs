// 配布用の単体 HTML を原本とし、既存の描画・PSD 取込・カメラ制御をそのまま利用する。
// 外部ライブラリの取得やリリィ本体のビルドは不要。
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')

const root = path.resolve(__dirname, '..')
const source = path.join(root, 'source', 'Meimei_M54_lab.html')
const destination = path.join(root, 'public', 'lab')
const version = text => createHash('sha256').update(text).digest('hex').slice(0, 16)
const asset = (name, text) => '/lab/' + name + '?v=' + version(text)

// 元のラボが変更されたときに、置換漏れをそのまま公開しない。
function replace(text, marker, value) {
  const i = text.indexOf(marker)
  assert.ok(i !== -1 && text.indexOf(marker, i + marker.length) === -1, '更新箇所を確認してください ' + marker.slice(0, 70))
  return text.slice(0, i) + value + text.slice(i + marker.length)
}

function extract(html, tag, end) {
  const i = html.indexOf(tag), j = html.indexOf(end, i + tag.length)
  assert.ok(i !== -1 && j > i && html.indexOf(tag, i + 1) === -1, tag)
  return {whole:html.slice(i, j + end.length), code:html.slice(i + tag.length, j)}
}

// メニューはブランド・描画状態から少し離し、タッチ時の間隔を確保する。
const nav = `    <nav class="labLinks" aria-label="関連ページ">
      <a href="/lab/">← 共通ラボ</a>
      <a href="/lab/research/">研究記録</a>
      <a href="/lab/classic/">旧ラボ</a>
    </nav>`
const webStyle = `
  .labLinks {display:flex;align-items:center;gap:4px;flex:none;padding-left:12px;border-left:1px solid #cdd3e0}
  .labLinks a {display:inline-flex;align-items:center;min-height:36px;padding:6px 10px;color:#294c71;font-size:13px;font-weight:600;white-space:nowrap;text-decoration:none;border-radius:8px}
  .labLinks a:hover {background:#e5ebf6;color:#173e64}
  .labLinks a:focus-visible {outline:3px solid #7388df;outline-offset:1px}
  #cameraPanel:focus-visible {outline:2px solid #398888;outline-offset:2px}
  @media(max-width:860px){
    .labLinks {margin-left:auto;padding-left:0;border-left:0;gap:2px}
    .labLinks a {font-size:12px;padding:5px 8px}
  }
  @media(max-width:555px){.brand h1 span {display:none}}
  @media(max-width:435px){.labLinks a {padding-inline:5px}.brand {padding-inline:0}}
  @media(max-width:389px){.brand .emblem {display:none}}
`

// 認識用コードは許可・映像開始後だけ取り寄せる。失敗時は再試行できるようにする。
function loadVision54() {
  if (!loadVision54.pending) {
    loadVision54.pending = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = '__ENGINE_PATH__'
      script.onload = () => typeof window.createVision54 === 'function' ? resolve() : reject(new Error('顔認識を初期化できませんでした。'))
      script.onerror = () => {
        script.remove()
        reject(new Error('顔認識のデータを読み込めませんでした。'))
      }
      document.head.appendChild(script)
    }).catch(error => {
      loadVision54.pending = null
      throw error
    })
  }
  return loadVision54.pending
}

// #camera は操作欄への案内。見せるだけで許可要求もモデルの読み込みもしない。
function cameraLink54() {
  function showPanel() {
    if (location.hash !== '#camera') return
    const tab = document.getElementById('tabExpression')
    if (tab.getAttribute('aria-selected') !== 'true') tab.click()
    const panel = document.getElementById('cameraPanel')
    document.getElementById('expression').scrollTop = 0
    panel.tabIndex = -1
    panel.focus({preventScroll:true})
    panel.scrollIntoView({block:'nearest'})
    const preview = document.querySelector('.preview')
    if (getComputedStyle(preview).position === 'sticky') {
      const gap = panel.getBoundingClientRect().top - preview.getBoundingClientRect().bottom
      if (gap < 8) window.scrollBy(0, gap - 8)
    }
  }
  window.lab54Ready.then(ready => {
    if (!ready) return
    showPanel()
    window.addEventListener('hashchange', showPanel)
  })
}

function build() {
  let html = fs.readFileSync(source, 'utf8').replaceAll('\r\n', '\n')
  const engine = extract(html, '<script id="vision54">', '</script>')
  const lab = extract(html, '<script id="runtime54">', '</script>')
  const css = extract(html, '<style>', '</style>')
  const style = css.code + webStyle
  assert.match(engine.code, /async function createVision54\(/)
  assert.ok(lab.code.indexOf('await navigator.mediaDevices.getUserMedia(') > 0)
  assert.ok(lab.code.indexOf('await video.play()') < lab.code.indexOf('await createVision54(delegate.value)'))
  let runtime = replace(lab.code, 'const engine=await createVision54(delegate.value)', `if(!window.createVision54){
        inform('starting','顔認識のデータを読み込んでいます…')
        await loadVision54()
        if(active!==s)return
        inform('starting','顔認識を準備しています…')
      }
      const engine=await window.createVision54(delegate.value)`)
  runtime = replace(runtime, '保存したHTMLをPC版ChromeかEdgeで開いてください。', 'HTTPS で開き、ブラウザの設定を確認してください。')
  runtime = replace(runtime, "'オフライン'", "'端末内で描画'")
  runtime += '\n' + replace(loadVision54.toString(), '__ENGINE_PATH__', asset('vision54.js', engine.code))
  runtime += '\n;(' + cameraLink54.toString() + ')()\n'
  html = replace(html, engine.whole, '')
  html = replace(html, lab.whole, '<script id="runtime54" src="' + asset('runtime54.js', runtime) + '" defer></script>')
  html = replace(html, css.whole, '<link rel="icon" href="/lab/favicon.svg" type="image/svg+xml">\n<link rel="stylesheet" href="' + asset('lab54.css', style) + '">')
  html = replace(html, '<title>メイメイ M54　上半身ポートレート</title>', [
    '<title>メイメイを動かす｜リリィ 2Dラボ M54</title>',
    '<meta name="description" content="顔の向き、笑顔、まばたき、髪の揺れをブラウザで試すメイメイの2Dラボ。カメラなしでも動かせます。">',
    '<meta property="og:title" content="メイメイを動かす｜リリィ 2Dラボ">',
    '<meta property="og:image" content="https://udonarium-lily-gl5.pages.dev/lab/research/art/demo.jpg">',
    '<meta property="og:locale" content="ja_JP">'
  ].join('\n'))
  html = replace(html, '  </header>', nav + '\n  </header>')
  assert.ok(!html.includes('vision54.js') && !html.includes('createVision54'))
  assert.doesNotMatch(html, /(?:src|href)=["'](?:https?:|\/\/)/i)
  const parts = {'meimei/index.html':html, 'runtime54.js':runtime, 'lab54.css':style, 'vision54.js':engine.code}
  for (const [name, content] of Object.entries(parts)) {
    assert.doesNotMatch(content, /file:\/\/|[a-z]:[\\/]+(?:users|documents|temp|ai)(?:[\\/]+)|localhost|127\.0\.0\.1|\/home\/|\/Users\//i, name)
    if (name.endsWith('.js')) new vm.Script(content, {filename:name})
  }
  fs.mkdirSync(path.join(destination,'meimei'), {recursive:true})
  for (const [name, content] of Object.entries(parts)) {
    fs.writeFileSync(path.join(destination, name), content)
    console.log('lab/' + name, Buffer.byteLength(content), version(content))
  }
  require('./build-shared.cjs')({root,destination,source:fs.readFileSync(source,'utf8').replaceAll('\r',''),vision:asset('vision54.js',engine.code)})
}
build()
