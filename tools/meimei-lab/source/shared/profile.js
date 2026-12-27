// シラモ S01〜S26 の5方向原稿。描画器が参照する項目だけを取り出す。
;(function(){
  'use strict'
  const W=432,H=438,format='lily.portrait.v1'
  const ids=['R45','R225','F','L225','L45']
  const fields={nose:2,chin:2,face:12,crown:18,hair:30,fringe:20,collar:12}
  const check=(ok,msg)=>{if(!ok)throw new Error(msg)}
  const array=(x,n)=>Array.isArray(x)&&x.length===n
  const valid=(x,limit)=>Number.isFinite(x)&&x>=0&&x<limit
  const sizeMessage='画像は横432 × 縦438ピクセルにそろえてください。'
  const pngMessage='各方向の画像には、PNGのデータをBase64で入れてください。'
  const cleanName=s=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f]/g,' ').trim():''
  const named=(name,type)=>Array.from(name).slice(0,59-type.length).join('')+'・'+type

  // 画像を開く前に、PNGであること、寸法、チャンクの範囲を点検する。
  function checkPNG(png){
    check(typeof png==='string'&&png.length>=60&&png.length<=4*1024*1024,pngMessage)
    let raw
    try{raw=atob(png)}catch{throw new Error(pngMessage)}
    check(btoa(raw)===png&&raw.startsWith('\x89PNG\r\n\x1a\n'),pngMessage)
    const u32=i=>raw.charCodeAt(i)*16777216+raw.charCodeAt(i+1)*65536+raw.charCodeAt(i+2)*256+raw.charCodeAt(i+3)
    check(u32(8)===13&&raw.slice(12,16)==='IHDR',pngMessage)
    check(u32(16)===W&&u32(20)===H,sizeMessage)
    let data=false
    for(let i=33;i+12<=raw.length;){
      const len=u32(i),tag=raw.slice(i+4,i+8)
      i+=12+len
      check(i<=raw.length&&tag!=='IHDR',pngMessage)
      check(tag!=='acTL','動くPNGは使用できません。5方向をそれぞれ静止画にしてください。')
      if(tag==='IDAT'&&len)data=true
      if(tag==='IEND'&&data&&!len&&i===raw.length)return
    }
    throw new Error('PNGの末尾まで読み込めません。画像を確認してください。')
  }
  async function image(png){
    checkPNG(png)
    return new Promise((resolve,reject)=>{
      const img=new Image()
      img.onload=()=>{
        if(img.naturalWidth===W&&img.naturalHeight===H)resolve(img)
        else reject(new Error(sizeMessage))
      }
      img.onerror=()=>reject(new Error('PNGを開けません。画像が壊れていないか確認してください。'))
      img.src='data:image/png;base64,'+png
    })
  }

  function view(v,i){
    const id=ids[i],yaw=(i-2)*22.5
    const error=id+' のパーツの座標か数が正しくありません。'
    check(v?.id===id&&v.yaw===yaw,'5方向のビューは R45、R225、F、L225、L45 の順で、角度を −45° から 22.5° 刻みにしてください。')
    const points=(a,n)=>{
      check(array(a,n)&&a.every((v,k)=>valid(v,k%2?H:W)),error)
      return a.slice()
    }
    check(Number.isInteger(v.parts)&&v.parts>0&&v.parts<=768,error)
    check(array(v.eyes,2)&&array(v.brows,2)&&array(v.mouth,4),error)
    const eyes=v.eyes.map(eye=>{
      check(array(eye,6),error)
      const [l,r,x,y,rad,poly]=eye
      check(valid(l,W)&&valid(r,W)&&l<r&&valid(x,W)&&valid(y,H)&&valid(rad,W)&&rad>0,error)
      check(Array.isArray(poly)&&poly.length>=6&&poly.length<=512&&poly.length%2===0,error)
      return [l,r,x,y,rad,points(poly,poly.length)]
    })
    const [x,y,width,rot]=v.mouth
    check(valid(x,W)&&valid(y,H)&&valid(width,W)&&width>0&&Number.isFinite(rot)&&Math.abs(rot)<=Math.PI,error)
    const out={id,yaw,eyes,brows:v.brows.map(b=>points(b,6)),mouth:v.mouth.slice(),parts:v.parts,png:v.png}
    for(const [key,n] of Object.entries(fields))out[key]=points(v[key],n)
    return out
  }
  async function json(file,base){
    let data
    try{data=JSON.parse(await file.text())}
    catch{throw new Error('JSONを読み込めません。UTF-8で保存したファイルを選んでください。')}
    check(data?.format===format&&array(data.views,5),'5方向のキャラクターJSONを選んでください。PSDの補助JSONはPSDと一緒に選びます。')
    check(data.width===W&&data.height===H,sizeMessage)
    const name=cleanName(data.name)
    check(name&&Array.from(name).length<=60,'キャラクター名を1〜60文字で指定してください。')
    const views=data.views.map(view)
    // 画像の破損は表示を切り替える前に検出する。ファイル内のURLは読み込まない。
    for(const v of views){
      try{await image(v.png)}catch(e){throw new Error(v.id+' の画像を確認してください。'+e.message)}
    }
    let style25
    if(data.style25&&data.costume==='s01-blue'){
      const {form,costume,sourceEyes,chestGain=1}=data.style25
      check(Number.isFinite(form)&&form>=0&&form<=1&&['auto','bow','tie'].includes(costume)&&typeof sourceEyes==='boolean','姿の設定を確認してください。')
      check(Number.isFinite(chestGain)&&chestGain>=0&&chestGain<=1.5,'胸の揺れは0〜150％で指定してください。')
      style25={form,costume,sourceEyes,chestGain}
    }
    return {style25,format,width:W,height:H,name:name===base.name?named(name,'JSON'):name,costume:data.costume==='s01-blue'?data.costume:'',views}
  }
  function surface(){
    const c=document.createElement('canvas')
    c.width=W;c.height=H
    return c
  }
  function groupImage(root){
    const canvas=surface(),scratch=surface(),scratchCtx=scratch.getContext('2d')
    let parts=0
    function draw(layer,ctx,depth){
      // 原稿では正面以外の角度グループが非表示。その内側はPSDの表示設定を尊重する。
      if(depth&&layer.hidden)return
      const opacity=layer.opacity??1
      check(Number.isFinite(opacity)&&opacity>=0&&opacity<=1,'PSDの不透明度を確認してください。')
      if(!opacity)return
      const group=Array.isArray(layer.children)
      check(!layer.blendMode||layer.blendMode==='normal'||(group&&layer.blendMode==='pass through'),
        '「'+layer.name+'」の描画モードを通常にしてください。')
      check(!layer.clipping&&!layer.mask&&!layer.realMask,'「'+layer.name+'」のマスクを適用してからPSDを保存してください。')
      let src
      if(group){
        check(depth<32,'グループの階層が深すぎます。PSDを整理してから開いてください。')
        // 透明度のあるグループは、一度合成した結果に対して透明度を掛ける。
        src=opacity<1?surface():null
        const target=src?src.getContext('2d'):ctx
        for(const child of layer.children)draw(child,target,depth+1)
        if(!src)return
      }else{
        let pixels=layer.imageData
        if(!pixels?.width||!pixels.height)return
        const x=layer.left??0,y=layer.top??0
        if(x>=W||y>=H||x+pixels.width<=0||y+pixels.height<=0)return
        if(!(pixels instanceof ImageData))pixels=new ImageData(pixels.data,pixels.width,pixels.height)
        scratchCtx.clearRect(0,0,W,H)
        scratchCtx.putImageData(pixels,x,y)
        src=scratch
        parts++
      }
      ctx.globalAlpha=opacity
      ctx.drawImage(src,0,0)
      ctx.globalAlpha=1
    }
    draw(root,canvas.getContext('2d'),0)
    check(parts>0,root.name+' のグループに表示できるレイヤーがありません。')
    return {parts,png:canvas.toDataURL('image/png').split(',')[1]}
  }
  async function psd(file,base){
    check(typeof globalThis.readPortraitPSD55==='function','PSDの読み込み機能を準備できません。ラボを開き直してください。')
    const data=globalThis.readPortraitPSD55(await file.arrayBuffer())
    check(data.width===W&&data.height===H,sizeMessage)
    const groups=ids.map(id=>{
      const found=(data.children||[]).filter(layer=>layer.name===id&&Array.isArray(layer.children))
      check(found.length===1,'PSDの最上位に「'+id+'」のグループを1つ用意してください。')
      return found[0]
    })
    const views=base.views.map((v,i)=>({...view(v,i),...groupImage(groups[i])}))
    const extra=cleanName(file.name.slice(0,-4).replace(/^Siramo_S[0-9]+/i,'').replace(/^[-_ ]+/,''))
    const name=named(base.name+(extra?' '+extra:''),'PSD')
    return {format,name,width:W,height:H,costume:base.costume,views}
  }
  // ファイル名の版番号は拡張可能。寸法と5グループの検査は psd で行う。
  const isSiramoPSD=name=>/^Siramo_S(?:0[1-9]|[1-9][0-9]+).*\.psd$/i.test(name)
  async function read(file,defaultProfile){
    if(!file)return defaultProfile
    const isPsd=isSiramoPSD(file.name)
    check(isPsd||/\.json$/i.test(file.name),'シラモの5方向PSDか、ラボ用のキャラクターJSONを選んでください。')
    const limit=isPsd?128:16
    check(file.size>0&&file.size<=limit*1024*1024,'空でない '+limit+' MiB 以下のファイルを選んでください。')
    return isPsd?psd(file,defaultProfile):json(file,defaultProfile)
  }
  globalThis.Profile55={read,image,isSiramoPSD}
})()
