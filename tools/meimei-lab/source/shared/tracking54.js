// リリィの face-tracking-map.ts と同じ座標・表情名を使う。入力は左右反転前の映像。
// 画面右向きが正、上下はメイメイの「上が正」に合わせる。時刻は同じ時計のミリ秒。
class Tracking54 {
  constructor({mirror=false,sensitivity=1}={}){
    this.mirror=mirror
    this.sensitivity=sensitivity
    this.reset()
  }
  reset(){
    this.reading=this.baseline=null
    this.lastSeen=this.at=-Infinity
    this.shown={yaw:0,pitch:0,blink:0,open:0,smile:0,gaze:0,brow:0,cheek:0,lidSmile:0,
                a:0,i:0,u:0,e:0,o:0}
    this.target={...this.shown}
  }
  static read(result){
    const m=result?.facialTransformationMatrixes?.[0]?.data
    if(!m||m.length!==16)return null
    const length=Math.hypot(m[8],m[9],m[10])
    if(!Number.isFinite(length)||length<1e-6)return null
    const shapes=Object.create(null)
    for(const {categoryName,score} of result.faceBlendshapes?.[0]?.categories||[]){
      if(Number.isFinite(score))shapes[categoryName]=Math.max(0,Math.min(1,score))
    }
    // 列優先行列の顔正面ベクトル。距離による拡大率と平行移動は角度に入れない。
    const deg=180/Math.PI
    return {yaw:Math.atan2(m[8],m[10])*deg,
            pitch:Math.atan2(m[9],Math.hypot(m[8],m[10]))*deg,shapes}
  }
  static map(reading,baseline){
    const clamp=x=>Math.max(0,Math.min(1,x))
    const raw=name=>reading.shapes[name]||0,base=name=>baseline?.shapes[name]||0
    const val=name=>clamp((raw(name)-base(name))/Math.max(.2,1-base(name)))
    const pair=name=>(val(name+'Left')+val(name+'Right'))/2
    const blinkSide=side=>{
      const name='eyeBlink'+side
      const floor=Math.min(.45,Math.max(.15,base(name)+.1))
      return clamp((raw(name)+.2*val('eyeSquint'+side)-floor)/(.55-floor))
    }
    const l=blinkSide('Left'),r=blinkSide('Right')
    // まぶたは左右共通。横顔で遠い目だけを閉眼と誤認したとき両目を閉じない。
    const blink=Math.min(l,r)+.5*Math.min(.2,Math.abs(l-r))
    const look=f=>(f('eyeLookOutLeft')+f('eyeLookInRight')-f('eyeLookInLeft')-f('eyeLookOutRight'))*.5
    const eye=look(raw)-look(base)
    const gaze=Math.sign(eye)*clamp((Math.abs(eye)-.035)/.48)*(1-blink)
    const smile=clamp((pair('mouthSmile')-.15)/.55)
    const up=clamp((val('browInnerUp')+pair('browOuterUp'))*.8-.1)
    const down=clamp(pair('browDown')*1.8-.15)
    const brow=up-down
    const cheek=.42*smile
    const lidSmile=clamp(.42*smile+.45*pair('eyeSquint'))
    // 唇の形に応じて混ぜる。検出の口の開きを優先し、閉じた笑顔では発声させない。
    const open=clamp((val('jawOpen')-.022)/(.45-.022))
    const o=clamp(val('mouthFunnel')*1.6)
    const u=(1-o)*clamp((val('mouthPucker')-.3)*2)
    const wide=(1-o-u)*clamp(2*pair('mouthStretch')+clamp(pair('mouthSmile')-.3)*.8)
    const i=wide*clamp((.65-open)/.34),e=wide-i,a=Math.max(0,1-u-o-wide)
    const amount=clamp(open/.28)
    const head=(key)=>{
      const angle=reading[key]-(baseline?.[key]||0)
      // 正面で角度がゼロを往復する間の揺れを抑え、2°からは実測値に戻す。
      const t=clamp((Math.abs(angle)-.45)/1.55)
      return angle*t*t*(3-2*t)
    }
    return {yaw:head('yaw'),pitch:head('pitch'),blink,open,smile,gaze,brow,cheek,lidSmile,
            a:amount*a,i:amount*i,u:amount*u,e:amount*e,o:amount*o}
  }
  update(result,timeMs){
    if(!Number.isFinite(timeMs)||timeMs<this.at)return false
    const reading=Tracking54.read(result)
    if(!reading||timeMs-this.lastSeen>260)this.advance(timeMs)
    this.reading=reading
    if(!reading)return false
    this.lastSeen=timeMs
    this.target=Tracking54.map(reading,this.baseline)
    this.advance(timeMs)
    return true
  }
  calibrate(){
    if(!this.reading||this.at-this.lastSeen>260)return false
    this.baseline=this.reading
    this.target=Tracking54.map(this.reading,this.baseline)
    return true
  }
  advance(timeMs){
    if(!Number.isFinite(timeMs)||timeMs<=this.at)return
    const start=Math.max(this.at,timeMs-2000)
    this.at=timeMs
    const direction=this.mirror?-1:1
    const gain=Number.isFinite(this.sensitivity)?Math.min(2,Math.max(.5,this.sensitivity)):1
    for(const k in this.shown){
      const head=k==='yaw'||k==='pitch'
      const mouth=k==='open'||k.length===1
      let target=this.target[k]
      if(head){
        const limit=k==='yaw'?45:15
        target=Math.max(-limit,Math.min(limit,target*gain))
      }
      if(k==='yaw'||k==='gaze')target*=direction
      // 一時的な取りこぼしは保持する。目・口は早めに戻して閉眼や開口を残さない。
      const expiry=this.lastSeen+(head?260:125)
      const live=this.reading?Math.max(0,Math.min(timeMs,expiry)-start):0
      const lost=Math.max(0,timeMs-Math.max(start,expiry))
      const old=this.shown[k]
      const tau=head?87:k==='blink'?(target>old?15:30):mouth?38:k==='gaze'?70:95
      const delta=(target-old)*(1-Math.exp(-live/tau))
      const cap=head?live*(k==='yaw'?.28:.15):1
      const next=old+Math.max(-cap,Math.min(cap,delta))
      const decayed=next*Math.exp(-lost/(head?132:84))
      this.shown[k]=Math.abs(decayed)<(head?.005:.0001)?0:decayed
    }
  }
  sample(timeMs){
    this.advance(timeMs)
    const {a,i,u,e,o,...pose}=this.shown
    pose.vowel=pose.open>.001?{a,i,u,e,o}:''
    return pose
  }
}
if(typeof module!=='undefined'&&module.exports)module.exports=Tracking54
