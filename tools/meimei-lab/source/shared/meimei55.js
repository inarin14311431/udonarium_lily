// メイメイのラボ M54 と同じ向き（本人の左、上が正）。共通ラボの時計は秒。
const W55=480,H55=640
const clip55=(x,min=0,max=1,normal=0)=>Number.isFinite(x)?Math.min(max,Math.max(min,x)):normal
function face55(p){
  const vowel=p.vowel||''
  const a=clip55(p.tongueOut)
  const face={
    blink:clip55(p.blink),open:clip55(p.open,0,1,Meimei38.vowels[vowel]?.open||0),
    smile:clip55(p.smile),brow:clip55(p.brow,-1),gaze:clip55(p.gaze,-1),
    cheek:clip55(p.cheek,-1),lidSmile:clip55(p.lidSmile,-1),vowel
  }
  if(!a)return face
  // 口を開いてから舌を出す。まばたきや手動の視線は同時に操作できる。
  const tease=Meimei53.tease(a)
  for(const k of ['blink','open','smile','cheek','lidSmile'])tease[k]=Math.max(tease[k],face[k])
  for(const k of ['gaze','brow'])if(face[k])tease[k]=face[k]
  return tease
}
function frame55(ctx,portrait,zoom,yaw,pitch){
  const close=zoom>.55
  const d=close?(zoom-.55)/.45:(.55-zoom)/.55
  const ease=d*d*(3-2*d)
  const s=1+(close?.78:-.17)*ease
  // 原稿の下端は腰。引いたときも腰を画面の下につけ、寄るときは目の中心に少し追従。
  const q=Meimei29.pose(yaw,pitch)
  const shift=close?.68*ease*((q.near+q.far)*.5+20-W55*.5):0
  const x=W55*.5-(W55*.5+shift)*s,y=close?0:H55*(1-s)
  ctx.save()
  ctx.setTransform(1,0,0,1,0,0)
  ctx.clearRect(0,0,W55,H55)
  ctx.imageSmoothingEnabled=true
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(portrait,x,y,W55*s,H55*s)
  ctx.restore()
}
function view55({rig,spacing,parts}){
  // 読み込みは共通。揺れの履歴はモデルを選ぶたびに独立させる。
  const motion=new Meimei53.Motion()
  const chains=new globalThis.StrandDynamics.StrandMotion(globalThis.StrandProfiles.meimei)
  function hairChannels(h){
    // Meimei33.flex is in screen space. Preserve the separate earring and
    // chest motion channels from the existing M54 renderer.
    const x=[],y=[]
    for(let i=0;i<chains.guides.length;i++){
      const guide=chains.guides[i],p=guide.points.at(-1)
      x.push((p.x-p.ax)*[2.8,1.54,1.02,1.02,1.12,1.12][i])
      y.push((p.ay-p.y)*(i<2?2.2:1.42))
    }
    return {...h,x,y,active:chains.active}
  }
  let time=null,hair,crop=null,disposed=false
  return {
    name:'メイメイ',hasStrands:true,strandTips:()=>chains.tips([0,1,3]),strandsActive:()=>chains.active,parts,info:'M54・水平5方向の原稿と上半身',maxYaw:45,maxPitch:15,
    draw(canvas,p={}){
      if(disposed)return
      if(canvas.width!==W55)canvas.width=W55
      if(canvas.height!==H55)canvas.height=H55
      const yaw=clip55(p.yaw,-45,45),pitch=clip55(p.pitch,-15,15)
      const zoom=clip55(p.zoom,0,1,.55),gain=clip55(p.sway,0,1,1)
      const t=Number.isFinite(p.t)?p.t:0
      const dt=Number.isFinite(p.dt)?p.dt:t-(time??t)
      const jump=!dt&&(yaw!==motion.y||pitch!==motion.p)
      if(time===null||t<time||dt<0||dt>.45||!gain||jump){
        motion.reset(yaw,pitch)
        hair=undefined
      }else if(dt>0){
        const next=motion.step(yaw,pitch,Math.min(.067,dt))
        hair=next.active||next.jewel?.active||next.chest?.active?next:undefined
      }
      if(gain)chains.advance(yaw,pitch,time===null||t<time?0:dt,p.hairSoft,p.hairDamp)
      else chains.reset(yaw,pitch)
      time=t
      const breath=t%2===0?0:gain*Math.sin((t%4)*Math.PI/2)
      const options={yaw,pitch,...face55(p),spacing,star:1,bodyStrength:1,breath,hair:p.strandPhysics!==false?hairChannels(hair):hair,
        hairStrength:gain,jewelStrength:gain,chestStrength:gain,hide:['paper']}
      if(zoom===.55)return rig.drawPortrait(canvas,options)
      if(!crop){
        crop=document.createElement('canvas')
        crop.width=W55;crop.height=H55
      }
      rig.drawPortrait(crop,options)
      frame55(canvas.getContext('2d'),crop,zoom,yaw,pitch)
    },
    dispose(){
      disposed=true
      if(crop)crop.width=crop.height=0
      crop=hair=null
    }
  }
}
async function prepare55(){
  const data=dataMeimei55()
  const rig=await Meimei53.load(data)
  // drawPortrait が非表示にする原稿の襟を含む。初めて反対を向く瞬間の準備を済ませる。
  for(const side of [rig.left,rig.right])side.setup(['paper','collar_edge','collar_fabric'],[])
  return {rig,spacing:data.irisSpacing,parts:data.views[2].layers.length+Body42.layers.length+1}
}
let ready55
globalThis.Meimei55={
  async open(){
    if(!ready55)ready55=prepare55().catch(error=>{ready55=null;throw error})
    return view55(await ready55)
  }
}
