// 読み込んだ素材はメモリ内に限り、ラボで現在表示中のモデルは呼出元が所有する。
import { readPsd } from 'ag-psd'
import { convertPsd } from '@lily/src/app/class/model/psd-to-puppet'
import { parseManifest } from '@lily/src/app/class/model/puppet-manifest'
import { parseBodyTurn } from '@lily/src/app/class/model/puppet-bodyturn'
import { readPuppetHeader, PUPPET_ROLES, PUPPET_VERSION } from '@lily/src/app/class/model/puppet-format'
import { PuppetRenderer } from '@lily/src/app/class/model/puppet-renderer'
import { PuppetGL } from '@lily/src/app/class/model/puppet-gl'
import { LAB_DEFAULT } from '@lily/tools/puppet-lab/study'

type Pose = Partial<{
  yaw:number, pitch:number, blink:number, smile:number, open:number, gaze:number, brow:number,
  vowel:string|Record<string,number>, zoom:number, t:number, dt:number, sway:number
}>
const MiB = 1024 * 1024
const PSD_LIMIT = 128, P2D_LIMIT = 48, JSON_LIMIT = 2
const clamp = (n:number, lo=0, hi=1, fallback=0) =>
  Number.isFinite(n) ? Math.max(lo,Math.min(hi,n)) : fallback
class InputError extends Error {}
function check(ok:unknown, message:string):asserts ok {
  if (!ok) throw new InputError(message)
}
function limit(f:Blob, max:number, kind:string) {
  check(f.size > 0 && f.size <= max * MiB, kind+' は空でない '+max+' MiB 以下のファイルを選んでください。')
}
function graphics(){
  let gl
  try { gl = PuppetGL.instance.gl } catch {}
  check(gl && !gl.isContextLost() && gl.getContextAttributes()?.stencil,
    'このモデルには WebGL 2 が必要です。ブラウザのハードウェア アクセラレーションを有効にして再読み込みしてください。')
  return gl
}

// 圧縮後のファイルサイズだけでは展開時の負荷を判断できない。画素データを読む前に描画範囲を点検する。
function checkCanvas(w:number,h:number){
  check(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=8192&&h<=8192&&w*h<=24*MiB,
    'キャンバスが大きすぎるか、サイズが不正です。長辺8192px・約2500万画素以内にしてください。')
}
function inspectPsd(data:ArrayBuffer){
  check(data instanceof ArrayBuffer && data.byteLength<=PSD_LIMIT*MiB, 'PSD は '+PSD_LIMIT+' MiB 以下にしてください。')
  const head = new DataView(data)
  check(head.byteLength>=26 && head.getUint32(0)===0x38425053 && head.getUint16(4)===1, '標準の PSD 形式で保存したファイルを選んでください。')
  checkCanvas(head.getUint32(18),head.getUint32(14))
  const psd = readPsd(data,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true,skipLinkedFilesData:true})
  const pending = [...(psd.children || [])]
  let pixels=0, count=0
  while(pending.length){
    const layer=pending.pop()!
    check(++count<=768, 'レイヤーとグループは合計768件以内にしてください。')
    if(layer.children)pending.push(...layer.children)
    for(const box of [layer,layer.mask,layer.realMask]){
      if(!box) continue
      const w=(box.right??0)-(box.left??0), h=(box.bottom??0)-(box.top??0)
      pixels += w*h
      check(w>=0 && h>=0 && w<=8192 && h<=8192 && pixels<=96*MiB, 'PSD のパーツが大きすぎます。画像の解像度を下げてください。')
    }
  }
  check(count>0,'パーツ分けされた PSD を選んでください。')
  return psd
}

// シラモの多方向原稿は、各レイヤーの未合成の画素とグループ名が必要。
function readPortraitPSD55(data:ArrayBuffer){
  try{
    inspectPsd(data)
    return readPsd(data,{skipCompositeImageData:true,skipThumbnail:true,useImageData:true,skipLinkedFilesData:true})
  }catch(error){
    if(error instanceof InputError)throw error
    throw new Error('PSD を開けませんでした。保存形式とレイヤーを確認してください。')
  }
}
async function fromPsd(file:File, json:File[], stem:string){
  limit(file,PSD_LIMIT,'PSD')
  let manifest, turn
  for(const side of json){
    limit(side,JSON_LIMIT,'JSON')
    let data
    try { data=JSON.parse(await side.text()) }
    catch { throw new InputError('JSON を読めません。UTF-8 のファイルを選んでください。') }
    if(data?.format==='p2d-body-turn'){
      check(!turn,'体の回転用 JSON は1件だけ選んでください。')
      turn=parseBodyTurn(data).data
      check(turn,'体の回転用 JSON の対応点と寸法を確認してください。')
    } else {
      check(!manifest && data && (Array.isArray(data)||data.layers||data.parts||data.config||data.body_turn||data.keyforms||data.view_materials),
        'PSD に添えられるのは manifest と体の回転用 JSON が各1件までです。')
      manifest=parseManifest(data)
    }
  }
  const {width,height}=inspectPsd(await file.arrayBuffer())
  if(turn){
    manifest ??= {layers:{},warnings:[]}
    manifest.bodyTurn=turn
  }
  if(manifest?.bodyTurn){
    const [w,h]=manifest.bodyTurn.canvas
    check(Math.abs(width*h/(height*w)-1)<.01,'PSD と体の回転用 JSON の縦横比が合いません。')
  }
  return convertPsd(file,stem,manifest)
}

// 圧縮された実画像の寸法も復号前に照合する。P2D で使う静止 PNG と WebP のみ。
function matchingSize(bytes:Uint8Array, mime:string, w:number, h:number){
  if(bytes.length<24)return false
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(mime==='image/png')return d.getUint32(0)===0x89504e47 && d.getUint32(4)===0x0d0a1a0a &&
    d.getUint32(12)===0x49484452 && w===d.getUint32(16) && h===d.getUint32(20)
  if(mime!=='image/webp'||d.getUint32(0)!==0x52494646||d.getUint32(8)!==0x57454250)return false
  for(let i=12;i+8<=bytes.length;){
    const id=d.getUint32(i),size=d.getUint32(i+4,true),a=i+8
    if(a+size>bytes.length)return false
    if(id===0x56503820)return size>=10&&w===(d.getUint16(a+6,true)&16383)&&h===(d.getUint16(a+8,true)&16383)
    if(id===0x5650384c){
      if(size<5||bytes[a]!==0x2f)return false
      const xy=d.getUint32(a+1,true)
      return w===1+(xy&16383)&&h===1+((xy>>>14)&16383)
    }
    if(id===0x56503858){
      const u24=(j:number)=>d.getUint16(j,true)+(bytes[j+2]<<16)
      if(size<10||(bytes[a]&2)||w!==1+u24(a+4)||h!==1+u24(a+7))return false
    }
    i=a+size+(size&1)
  }
  return false
}

// 旧版の readPuppetHeader でヘッダーと各画像の範囲を検査する。異常終了時に
// 途中まで復号した分も確実に閉じるため、画像はまとめて Promise.all に渡さない。
async function decode(data:ArrayBuffer, opened:ImageBitmap[], maxTexture:number) {
  const {header,imageStart}=readPuppetHeader(data)
  checkCanvas(header.width,header.height)
  check(header.version===PUPPET_VERSION && header.layers.length>0 && header.layers.some(l=>!l.hidden),
    '表示できるレイヤーのある P2D を選んでください。')
  check(header.layers.every(l=>typeof l.name==='string' && PUPPET_ROLES.includes(l.role) && Number.isFinite(l.opacity)),
    'P2D のレイヤー名や役割を確認してください。')
  let pixels=0
  for(const item of [...header.layers,...(header.masks||[]),...(header.views||[])]){
    const {x,y,w,h}=item
    pixels+=w*h
    check(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=maxTexture&&h<=maxTexture&&pixels<=64*MiB &&
      Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<=16384&&Math.abs(y)<=16384,
      'P2D のパーツの大きさが表示範囲を超えています。')
  }
  async function read(items:{offset:number,length:number,mime:string,w:number,h:number}[]){
    const images:ImageBitmap[]=[]
    for(const it of items){
      const bytes=new Uint8Array(data,imageStart+it.offset,it.length)
      check(matchingSize(bytes,it.mime,it.w,it.h),'P2D の画像形式または寸法が一致しません。')
      const bitmap=await createImageBitmap(new Blob([bytes],{type:it.mime}))
      opened.push(bitmap)
      check(bitmap.width===it.w && bitmap.height===it.h,'P2D に記載の部品寸法と画像が一致しません。')
      images.push(bitmap)
    }
    return images
  }
  return {header,images:await read(header.layers),masks:await read(header.masks||[]),views:await read(header.views||[])}
}

function mouth(p:Pose){
  const vowels=['a','i','u','e','o'], names=['aa','ih','ou','ee','oh']
  const shape=p.vowel
  const weights=vowels.map(k=>typeof shape==='string'?Number(k===shape):clamp(shape?.[k]))
  const total=weights.reduce((a,b)=>a+b,0)
  const open=clamp(p.open)
  const values:Record<string,number>={}
  for(let i=0;i<5;i++) values[names[i]]=total>0 ? open*weights[i]/total : (i===0?open:0)
  values.brow_surprised=clamp(p.brow)
  values.brow_angry=clamp(-p.brow)
  return values
}
function modelFor(renderer:PuppetRenderer, header:any, blob:Blob, name:string, notes:number){
  const cfg=header.config||{}, own=cfg.tuning||{}, study=renderer.study
  if(own.legacy!==true)for(const [k,v] of Object.entries(LAB_DEFAULT)){
    if(!(k in own) && !(k in cfg)) Object.assign(study,{[k]:v})
  }
  const yawBase=clamp(cfg.yaw,1,90,28), pitchBase=clamp(cfg.pitch,1,90,14)
  const maxYaw=Math.min(yawBase,study.yawLimit),maxPitch=Math.min(pitchBase,study.pitchLimit)
  const base={hair:study.hairSway,chest:study.chestSway,beat:study.hopBeat,react:study.hopReact,rock:study.hopSway}
  let disposed=false
  return {
    name,parts:header.layers.length,maxYaw,maxPitch,blob,
    info:[header.width+' × '+header.height+' px',renderer.deformation.used==='A'?'標準変形':'形状キー',header.bodyTurn?'体の対応点あり':'',notes?'変換時の補足 '+notes+'件':''].filter(Boolean).join(' ・ '),
    draw(canvas:HTMLCanvasElement,p:Pose={}){
      if(disposed)return
      const blink=clamp(p.blink),smile=clamp(p.smile)
      const sway=clamp(p.sway,0,1,1)
      study.hairSway=base.hair*sway
      study.chestSway=base.chest*sway
      study.hopBeat=base.beat*sway
      study.hopReact=base.react*sway
      study.hopSway=base.rock*sway
      // パペットの pitch は下向きが正。入力30°/20°で各モデルの基準角に届く。
      const motion={
        blinkLeft:blink,blinkRight:blink,expressions:mouth(p),
        eyeYaw:25*clamp(p.gaze,-1),eyePitch:0,headRoll:0,
        headYaw:30*clamp(p.yaw,-maxYaw,maxYaw)/yawBase,
        headPitch:-20*clamp(p.pitch,-maxPitch,maxPitch)/pitchBase
      }
      renderer.draw(canvas,motion,{zoom:clamp(p.zoom,0,1,.55),time:clamp(p.t,0,Number.MAX_SAFE_INTEGER),delta:clamp(p.dt,.001,.1,1/30)},smile?{happy:smile}:{})
    },
    dispose(){
      if(disposed)return
      disposed=true
      renderer.dispose()
    }
  }
}
async function open(files:File[]){
  const all=Array.from(files), main=all.filter(f=>/\.(psd|p2d)$/i.test(f.name)), side=all.filter(f=>/\.json$/i.test(f.name))
  check(all.length<=3 && main.length===1 && side.length===all.length-1,'PSD 1件と任意の JSON、または P2D 1件を選んでください。')
  const file=main[0],psd=/\.psd$/i.test(file.name),name=file.name.replace(/\.[^.]+$/,'').replace(/[\x00-\x1f<>]/g,'').slice(0,100)||'モデル'
  check(psd||!side.length,'P2D は単独で開いてください。JSON は PSD と一緒に使います。')
  const opened:ImageBitmap[]=[]
  let renderer:PuppetRenderer|undefined
  let stage='PSD'
  try{
    const gl=graphics()
    const converted=psd ? await fromPsd(file,side,name):null
    const blob=converted?.blob||file
    stage='P2D'
    limit(blob,P2D_LIMIT,'P2D')
    const puppet=await decode(await blob.arrayBuffer(),opened,Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),8192))
    renderer=new PuppetRenderer(puppet)
    const model=modelFor(renderer,puppet.header,blob,name,converted?.warnings.length||0)
    // 描画できることを別の画布で確かめてから渡す。現在表示中のモデルには触れない。
    const probe=document.createElement('canvas')
    probe.width=480;probe.height=640
    model.draw(probe,{})
    graphics()
    check(probe.getContext('2d')!.getImageData(0,0,480,640).data.some((v,i)=>i%4===3&&v>8),
      '表示できる絵が見つかりません。レイヤーの表示設定を確認してください。')
    return model
  }catch(error){
    try{renderer?.dispose()}catch{}
    for(const image of opened)image.close()
    if(error instanceof InputError)throw error
    throw new Error(stage+' を読み込めませんでした。レイヤー構成とファイル形式を確認してください。')
  }
}
Object.assign(globalThis,{Puppet55:{open},readPortraitPSD55})
