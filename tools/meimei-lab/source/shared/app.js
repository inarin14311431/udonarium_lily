;(function(){
  'use strict'
  const id=s=>document.getElementById(s)
  const list=s=>[...document.querySelectorAll(s)]
  const on=(el,value)=>el.setAttribute('aria-pressed',String(!!value))
  const clip=(x,a,b)=>Math.max(a,Math.min(b,x))
  const val=(x,otherwise=0)=>Number.isFinite(x)?x:otherwise
  const button=(text,data={})=>{
    const b=document.createElement('button')
    b.type='button'; b.textContent=text; Object.assign(b.dataset,data)
    return b
  }
  const notice=message=>{id('notice').textContent=message||'';id('notice').hidden=!message}
  const explain=e=>notice(e?.message||'処理できませんでした。もう一度お試しください。')
  const A=id('a'),B=id('b'),view=id('view')
  const siramo={key:'siramo',name:'シラモ（白雲）',ext:'json',source:async()=>{await loadLabScript('siramo');return window.Portrait55.open()}}
  const meimei={key:'meimei',name:'メイメイ',source:async()=>{await loadLabScript('meimei');return window.Meimei55.open()}}
  const items=[siramo,meimei]
  let current=null,other=null,dual=false,serial=0,busy=false,closed=false
  const neutral={blink:0,smile:0,open:0,gaze:0,brow:0,cheek:0,lidSmile:0,vowel:'',tongueOut:0}
  let pose={...neutral,yaw:0,pitch:0,zoom:.55,sway:1,bodyFollow:.8,glint:1,strandPhysics:true,hairSoft:.54,hairDamp:.48}
  let yawMax=45,pitchMax=15,look='',frame=0,last=0,time=0,tail=0
  let playing=false,half=false,elapsed=0,startPose,blinkAt=-1,cameraPose=null,drag=null
  const scales={a:.9,i:.31,u:.38,e:.56,o:.68}
  const vowels=Object.keys(scales)
  // 姿の変化は再生中のポーズやカメラのトラッキングと独立した時間軸。
  let style={form:0,tie:false},shift=null,chestGain=1
  id('chestGain').oninput=()=>{
    chestGain=id('chestGain').valueAsNumber/100
    change()
  }
  id('hop').onclick=()=>{
    if(busy||shift||!current||style.form!==1)return
    shift={from:1,to:1,seconds:0,tie:style.tie}
    change()
  }
  function styleManual(form){
    shift=null
    style={form,tie:form===1}
    change()
  }
  function styleSync(){
    id('hop').hidden=id('chestControl').hidden=style.form!==1
    id('hop').disabled=!!shift||busy
    const gain=id('chestGain')
    gain.value=String(Math.round(chestGain*100))
    gain.style.setProperty('--pct',(gain.valueAsNumber/1.5)+'%')
    id('chestOut').value=gain.value+'%'
    gain.setAttribute('aria-valuetext',gain.value+'%')
    const pct=100*style.form
    const input=id('form'),out=id('formOut')
    input.value=String(Math.round(pct));input.style.setProperty('--pct',pct+'%')
    const value=input.value+'%'
    out.value=value;input.setAttribute('aria-valuetext',value)
    list('[data-form]').forEach(b=>on(b,Math.abs(+b.dataset.form-pct)<.01))
    const button=id('shiftPlay')
    on(button,!!shift)
    const label=shift?'■ ここで止める':style.form===1?'▶ 元に戻す':'▶ 女性に変化'
    if(button.textContent!==label)button.textContent=label
  }
  function rememberStyle(){
    const item=eyeOwner()
    if(item)item.dress={form:style.form,chestGain,costume:id('costume').value}
    return item
  }
  function restoreStyle(){
    const item=eyeOwner()
    const cfg=item?.dress||item?.model?.savedForm
    const form=cfg?.form??0
    style={form,tie:form===1}
    chestGain=cfg?.chestGain??1
    id('costume').value=cfg?.costume||'auto'
  }
  function withStyle(p,item=eyeOwner()){
    if(id('shiftPanel').hidden)return p
    if(item!==eyeOwner()){
      const cfg=item?.dress||item?.model?.savedForm
      const form=cfg?.form??0
      return {...p,form,chestGain:cfg?.chestGain??1,tie:cfg?.costume==='tie'||(cfg?.costume!=='bow'&&form===1)}
    }
    const choice=id('costume').value
    return {...p,...style,chestGain,tie:choice==='auto'?style.tie:choice==='tie'}
  }
  function styleStep(dt){
    if(!shift)return
    shift.seconds+=dt*(half?.5:1)
    style=shift25(shift.from,shift.to,shift.seconds,shift.tie)
    if(style.done){
      style={form:shift.to,tie:!!shift.to}
      shift=null;tail=performance.now()+500
    }
    styleSync()
  }
  function endShift(){
    if(shift){shift=null;style={form:style.form,tie:style.form===1};styleSync()}
  }
  id('shiftPlay').onclick=()=>{
    if(busy||!current)return
    if(shift)endShift()
    else shift={from:style.form,to:style.form===1?0:1,seconds:0,tie:style.tie}
    change()
  }
  id('costume').onchange=()=>change()
  list('[data-form]').forEach(b=>b.onclick=()=>styleManual(+b.dataset.form/100))
  const inputs={}
  function signed(n,positive,negative){
    const x=Math.round(Math.abs(n)*100)/100
    return (x?(n>0?positive:negative):'')+x+'°'
  }
  function range(group,key,name,min,max,step=1){
    const label=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output')
    input.type='range';input.id=key;input.min=min;input.max=max;input.step=step
    out.id=key+'Out';out.htmlFor.add(key)
    label.append(name,input,out);id(group+'Sliders').append(label)
    if(key==='form'){
      input.oninput=()=>styleManual(input.valueAsNumber/100)
      return
    }
    inputs[key]={input,out}
    input.oninput=()=>{
      const next=input.valueAsNumber
      if(group==='hair'||key==='bodyFollow'||key==='glint'||key==='sway'){
        // 動作やカメラ連動を止めずに強さを変更できる。
        if(playing)startPose[key]=next/100
        if(cameraPose)cameraPose[key]=next/100
      }else manual()
      pose[key]=next/(group==='head'?1:100)
      if(group==='face'){
        look='';pose.tongueOut=0
        if(key==='smile'){pose.cheek=.42*pose.smile;pose.lidSmile=.42*pose.smile}
      }
      change()
    }
  }
  range('shift','form','女性化',0,100)
  range('head','yaw','左右',-45,45,.05)
  range('head','pitch','上下',-15,15,.05)
  for(const [key,name,min] of [['smile','笑顔',0],['open','口の開き',0],['blink','目を閉じる',0],['gaze','視線',-100],['brow','眉の高さ',-100]])range('face',key,name,min,100)
  range('face','glint','瞳の光',0,100)
  range('other','zoom','ズーム',0,100)
  range('other','sway','揺れ',0,100)
  range('other','bodyFollow','体の連動',0,100)
  range('hair','hairSoft','やわらかさ',0,100)
  range('hair','hairDamp','減衰',0,100)
  const chart=id('trail').getContext('2d'),trail=[]
  const hairModel=()=>current?.model?.hasStrands?current:dual&&other?.model?.hasStrands?other:null
  const colors=['#155ec6','#228169','#9c55af']
  function timeline(){
    const item=hairModel()
    if(id('hairLab').hidden||!pose.strandPhysics||!item)return
    const q=item.model.strandTips()
    if(!trail.length||trail.at(-1)[0]!==time)trail.push([time,...q.map(x=>x*pose.sway)])
    while(trail.length&&trail[0][0]<time-2)trail.shift()
    const c=chart
    c.clearRect(0,0,560,210)
    c.lineWidth=1.5
    for(let n=1;n<6;n++){
      c.strokeStyle=n===3?'#a8bacf':'#dce6f4'
      c.beginPath();c.moveTo(0,n*35);c.lineTo(560,n*35);c.stroke()
    }
    for(let k=0;k<3;k++){
      c.lineWidth=3.1;c.lineJoin='round';c.strokeStyle=colors[k]
      c.beginPath()
      for(const s of trail)c.lineTo(550-(time-s[0])*273,105-clip(s[k+1]*7,-98,98))
      c.stroke();c.beginPath();c.fillStyle=colors[k]
      c.arc(550,105-clip(trail.at(-1)[k+1]*7,-98,98),5,0,Math.PI*2);c.fill()
    }
  }
  function setHair(values){
    for(const q of [pose,playing&&startPose,cameraPose])if(q)Object.assign(q,values)
    trail.length=0
    on(id('chains'),pose.strandPhysics);on(id('classic'),!pose.strandPhysics)
    id('chainPanel').hidden=!pose.strandPhysics
    change()
  }
  id('resetHair').onclick=()=>{id('oldNod').checked=id('oldEar').checked=false;setHair({oldNod:false,hairSoft:.54,hairDamp:.48,originalHair:false})}
  id('chains').onclick=()=>setHair({strandPhysics:true})
  id('classic').onclick=()=>setHair({strandPhysics:false})
  id('playEar').onclick=()=>{id('scene').value='rightLock';play()}
  id('playNod').onclick=()=>{id('scene').value='temples';play()}
  id('oldNod').onchange=()=>{
    id('oldEar').checked=false
    setHair({originalHair:false,oldNod:id('oldNod').checked})
  }
  id('oldEar').onchange=()=>{
    id('oldNod').checked=false
    setHair({oldNod:false,originalHair:id('oldEar').checked})
  }
  id('playBody').onclick=()=>{id('scene').value='body';play()}
  id('playHair').onclick=()=>{id('scene').value='strands';play()}
  // 比較で主役を替えても、読み込んだ原稿と内蔵モデルの目の設定を混ぜない。
  const eyeOwner=()=>current?.model?.hasSuit?current:dual&&other?.model?.hasSuit?other:null
  const useOriginal=item=>item?.sourceEyes??item?.model?.savedForm?.sourceEyes??!!item?.added
  function followControl(){
    id('shiftPanel').hidden=id('suitControls').hidden||id('bust').checked
    if(id('shiftPanel').hidden)endShift()
    id('irisChoice').hidden=id('suitControls').hidden||id('bust').checked
    inputs.glint.input.parentElement.hidden=id('irisChoice').hidden||id('sourceEyes').checked
    id('playBody').hidden=id('bodyHint').hidden=inputs.bodyFollow.input.parentElement.hidden=id('suitControls').hidden||id('bust').checked
  }
  function clampPose(p){
    return {...p,yaw:clip(val(p.yaw),-yawMax,yawMax),pitch:clip(val(p.pitch),-pitchMax,pitchMax)}
  }
  function sync(){
    styleSync()
    const maxBody=pose.bodyFollow*8
    const label=maxBody?'顔を45°振ると、胸は約'+Number(maxBody.toFixed(1))+'°回ります。':'胴体の回転を止めています。'
    if(id('bodyHint').textContent!==label)id('bodyHint').textContent=label
    for(const [k,{input,out}] of Object.entries(inputs)){
      const angle=k==='yaw'||k==='pitch'
      const value=val(pose[k])*(angle?1:100)
      input.value=String(Math.round(value/(+input.step))*(+input.step))
      const pct=100*(input.valueAsNumber-Number(input.min))/(Number(input.max)-Number(input.min)||1)
      input.style.setProperty('--pct',pct+'%')
      const text=k==='yaw'?signed(value,'左','右'):k==='pitch'?signed(value,'上','下'):Math.round(value)+'%'
      out.value=text;input.setAttribute('aria-valuetext',text)
    }
    list('[data-yaw]').forEach(b=>on(b,Math.abs(Number(b.dataset.yaw)-pose.yaw)<.025))
    list('[data-look]').forEach(b=>on(b,look===b.dataset.look))
    list('[data-vowel]').forEach(b=>on(b,pose.vowel===b.dataset.vowel))
  }
  function limits(){
    const both=dual?[current.model,other.model]:[current.model]
    yawMax=Math.min(...both.map(m=>Math.abs(val(m.maxYaw,45))))
    pitchMax=Math.min(...both.map(m=>Math.abs(val(m.maxPitch,15))))
    for(const [k,limit] of [['yaw',yawMax],['pitch',pitchMax]]){
      const input=inputs[k].input
      input.min=-limit;input.max=limit;input.disabled=!limit
    }
    id('angles').replaceChildren(...[-1,-.5,0,.5,1].map(f=>{
      const n=yawMax*f
      const b=button(f?signed(n,'左','右'):'正面',{yaw:n})
      b.onclick=()=>{manual();pose.yaw=n;change()}
      return b
    }))
    pose=clampPose(pose)
    const hasTease=current===meimei||dual&&other===meimei
    document.querySelector('[data-look=tease]').hidden=!hasTease
    if(!hasTease){pose.tongueOut=0;if(look==='tease')look=''}
  }
  function draw(p,dt){
    if(!current||closed)return
    const framePose={...p,t:time,dt,bust:id('bust').checked,sourceEyes:id('sourceEyes').checked}
    current.model.draw(A,current.model.hasSuit?withStyle(framePose):framePose)
    if(dual)other.model.draw(B,{...(other.model.hasSuit?withStyle(framePose,other):framePose),sourceEyes:useOriginal(other)})
    timeline()
  }
  function schedule(){
    if(!frame&&!cameraPose&&!document.hidden&&current&&!closed)frame=requestAnimationFrame(tick)
  }
  function change(settle=true){
    pose=clampPose(pose)
    sync()
    if(settle)tail=performance.now()+700
    schedule()
  }
  function stopFrames(){
    cancelAnimationFrame(frame);frame=0;last=0;tail=0
  }
  function playbackUI(){
    id('auto').textContent=playing?'■ 止める':'▶ 動かす'
    on(id('auto'),playing);on(id('half41'),half)
  }
  function manual(){
    if(cameraPose)camera.stop()
    if(playing||blinkAt>=0){
      if(blinkAt>=0)pose.blink=startPose.blink
      playing=false;blinkAt=-1;look='';playbackUI()
    }
  }
  function edgePose62(seconds){
    const s=((seconds%12)+12)%12,t=s%6
    const ease=u=>{u=Math.max(0,Math.min(1,u));return u*u*(3-2*u)}
    const end=ease((t-4.42)/1.58)
    return [(s<6?1:-1)*ease(t/1.65)*(1-end),-ease((t-1.75)/1.19)+2*ease((t-3)/1.42)-end]
  }
  function autoPose(s){
    const mode=id('scene').value,angle=Math.PI*2
    const sin=(period,phase=0)=>Math.sin(angle*s/period+phase)
    const blink=Math.max(...[1.4,4.2,4.56].map(at=>Math.exp(-(((s%6.7-at)/.075)**2))))
    const p={...startPose,blink:Math.max(startPose.blink,blink)}
    if(mode==='rightLock'){
      const a=earPose71(s)
      Object.assign(p,neutral,{yaw:yawMax*a.yaw,pitch:pitchMax*a.pitch})
    }else if(mode==='strands'){
      const a=strandPose70(s)
      Object.assign(p,neutral,{yaw:yawMax*a.yaw,pitch:pitchMax*a.pitch})
    }else if(mode==='lids'){
      const a=lidPose69(s)
      Object.assign(p,neutral,{yaw:yawMax*a.yaw,pitch:pitchMax*a.pitch,gaze:a.gaze,blink:a.blink,smile:a.smile,open:.25*a.smile,brow:a.brow})
    }else if(mode==='eyes'){
      const a=eyePose68(s)
      Object.assign(p,{yaw:yawMax*a.yaw,pitch:pitchMax*a.pitch,gaze:a.gaze,blink:a.blink,smile:a.smile,open:.25*a.smile,brow:.2*a.smile})
    }else if(mode==='body'){
      const [h,v]=bodyPose68(s)
      Object.assign(p,{yaw:yawMax*h,pitch:pitchMax*v,gaze:.23*h})
    }else if(mode==='edges'||mode==='temples'||mode==='sideburn'){
      const [h,v]=mode==='sideburn'?sidePose68(s):mode==='temples'?templePose68(s):edgePose62(s)
      Object.assign(p,{yaw:yawMax*h,pitch:pitchMax*v,gaze:0,blink:0})
    }else if(mode==='roots'){
      const a=angle*s/12
      Object.assign(p,{yaw:-yawMax*Math.sin(a)**3,pitch:pitchMax*Math.sin(3*a),gaze:0,blink:0})
    }else if(mode==='nine'){
      const path=[[0,0],[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0],[0,0]]
      const lane=(s/1.65)%9,j=Math.floor(lane),u=clip((lane-j)/.73,0,1)
      const axis=k=>path[j][k]+(path[j+1][k]-path[j][k])*u*u*(3-2*u)
      Object.assign(p,{yaw:yawMax*axis(0),pitch:pitchMax*axis(1),blink:0,gaze:0})
    }else if(mode==='lift'){
      Object.assign(p,{yaw:startPose.yaw,pitch:pitchMax*(1-Math.cos(angle*s/4.8))*.5,gaze:0,blink:0})
    }else if(mode==='high'){
      Object.assign(p,{yaw:-yawMax*sin(16),pitch:pitchMax,gaze:0,blink:0})
    }else if(mode==='low'){
      Object.assign(p,{yaw:-yawMax*sin(16),pitch:-pitchMax,gaze:0,blink:0})
    }else if(mode==='profile'){
      const w=angle*s/16
      const r=clip(Math.sin(w)*1.6,-1,1)
      const nod=clip((Math.abs(Math.sin(w))-.70)/.30,0,1)
      Object.assign(p,{yaw:-yawMax*r*(1.5-.5*r*r),pitch:pitchMax*(2*nod*nod*(3-2*nod)-1),gaze:0,blink:0})
    }else if(mode==='hair'){
      Object.assign(p,{yaw:yawMax*sin(16),pitch:0,gaze:0,blink:0})
    }else if(mode==='turn'){
      p.yaw=yawMax*sin(6.8);p.gaze=.34*sin(6.8,.35)
    }else if(mode==='nod'){
      p.pitch=pitchMax*sin(3.5)
    }else if(mode==='talk'){
      const at=s/.82%6,slot=Math.floor(at)
      const k=vowels[slot]||''
      p.vowel=k;p.open=k?scales[k]*Math.sin(Math.PI*(at-slot))**.72:0
      p.pitch=startPose.pitch-1.5*p.open
    }else if(mode==='all'){
      const smile=(1-Math.cos(angle*s/5.6))*.5
      Object.assign(p,{yaw:yawMax*sin(8.4),pitch:pitchMax*.64*sin(4.2),
        gaze:.36*sin(8.4,.46),smile,blink,brow:smile*.27,cheek:.48*smile,
        lidSmile:.54*smile,open:smile*(.4+.25*sin(2.8)),vowel:'a',tongueOut:0})
    }
    return clampPose(p)
  }
  function tick(now){
    frame=0
    if(!current||cameraPose||document.hidden||closed)return
    const dt=last?clip((now-last)/1000,.001,.1):1/30
    last=now
    const advance=dt*(playing&&half?.5:1)
    time+=advance
    try{
      if(playing){
        elapsed+=advance
        pose=autoPose(elapsed);sync()
      }else if(blinkAt>=0){
        const u=clip((now-blinkAt)/260,0,1)
        pose.blink=startPose.blink+(1-startPose.blink)*Math.sin(Math.PI*u)**2
        if(u>=1){pose.blink=startPose.blink;blinkAt=-1;look=''}
        sync()
      }
      styleStep(dt)
      draw(pose,advance)
      if(shift||playing||blinkAt>=0||now<tail||current.model.strandsActive?.()||current.model.chestActive?.()||(dual&&(other.model.strandsActive?.()||other.model.chestActive?.())))schedule()
      else last=0
    }catch(e){playing=false;blinkAt=-1;last=0;playbackUI();explain(e)}
  }
  function play(){
    manual()
    if(!current||busy)return
    playing=true;elapsed=0;look='';startPose={...pose};last=0
    playbackUI();schedule()
  }
  id('auto').onclick=()=>{if(playing){manual();change()}else play()}
  id('scene').onchange=()=>{if(['strands','rightLock'].includes(id('scene').value)&&hairModel())pane('hairLab');play()}
  id('half41').onclick=()=>{half=!half;playbackUI()}
  id('sourceEyes').onchange=()=>{
    const owner=eyeOwner()
    if(owner)owner.sourceEyes=id('sourceEyes').checked
    followControl();change()
  }
  id('bust').onchange=()=>{followControl();change()}
  id('center').onclick=()=>{manual();pose.yaw=pose.pitch=0;change()}
  id('reset').onclick=()=>{manual();Object.assign(pose,neutral);look='';change()}
  const presets={
    soft:{smile:.44,cheek:.2,lidSmile:.16},
    bright:{smile:1,open:.58,brow:.26,cheek:.58,lidSmile:.4},
    closed:{smile:1,blink:1,open:.21,brow:.15,lidSmile:1,cheek:.55},
    tease:{smile:.8,open:.52,lidSmile:.47,cheek:.56,tongueOut:1}
  }
  list('[data-look]').forEach(b=>b.onclick=()=>{
    manual()
    look=b.dataset.look
    if(look==='blink'){startPose={...pose};blinkAt=performance.now()}
    else Object.assign(pose,neutral,presets[look])
    change()
  })
  id('vowels').replaceChildren(...['','a','i','u','e','o'].map((k,i)=>{
    const b=button(['なし','あ','い','う','え','お'][i],{vowel:k})
    b.onclick=()=>{manual();look='';pose.vowel=k;pose.open=scales[k]||0;pose.tongueOut=0;change()}
    return b
  }))
  function pane(name){
    list('[data-pane]').forEach(b=>{
      const active=b.dataset.pane===name
      on(b,active);id(b.dataset.pane).hidden=!active
    })
    if(name==='hairLab'){trail.length=0;timeline()}
  }
  list('[data-pane]').forEach(b=>b.onclick=()=>pane(b.dataset.pane))
  function background(name){
    view.dataset.bg=name
    list('.swatches button').forEach(b=>on(b,b.dataset.bg===name))
  }
  list('.swatches button').forEach(b=>b.onclick=()=>background(b.dataset.bg))
  for(const canvas of [A,B]){
    canvas.style.touchAction='none'
    canvas.onpointerdown=e=>{
      if(!current||busy||drag||e.button!==0)return
      manual()
      const rect=canvas.getBoundingClientRect()
      canvas.setPointerCapture(e.pointerId)
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,w:rect.width,h:rect.height,yaw:pose.yaw,pitch:pose.pitch}
    }
    canvas.onpointermove=e=>{
      if(!drag||drag.id!==e.pointerId)return
      pose.yaw=drag.yaw+(e.clientX-drag.x)/drag.w*2.4*yawMax
      pose.pitch=drag.pitch-(e.clientY-drag.y)/drag.h*3*pitchMax
      change()
    }
    canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null}
  }
  const camera=mountCamera54({
    begin(){
      if(!current||busy||closed)return false
      manual();stopFrames();drag=null
      cameraPose={...pose}
      return true
    },
    draw(values,now,ms,face){
      if(!cameraPose)return
      const dt=last?clip((now-last)/1000,.001,.1):1/30
      last=now;time+=dt
      pose=clampPose({...cameraPose,...(face?{...neutral,...values}:{yaw:values.yaw,pitch:values.pitch})})
      styleStep(dt)
      draw(pose,dt);sync()
    },
    end(){
      if(!cameraPose)return
      pose=cameraPose;cameraPose=null;last=0
      if(!closed)change()
    }
  })
  id('cameraGain').addEventListener('input',gain)
  function gain(){
    const input=id('cameraGain')
    input.style.setProperty('--pct',(input.valueAsNumber-50)+'%')
  }
  function updateControls(){
    for(const k of ['add','import','forget','export','compare','other','auto','half41','scene','cameraToggle','png','nine']){
      id(k).disabled=busy||(!current&&!['add','import'].includes(k))
    }
    list('#models button').forEach(b=>b.disabled=busy)
    id('loading').hidden=!busy
  }
  function refresh(){
    id('models').replaceChildren(...items.map(item=>{
      const b=button(item.name,{model:item.key})
      b.title=item.name;on(b,item===current)
      b.onclick=()=>{if(item!==current)switchTo(item,dual,item===other?current:other)}
      return b
    }))
    id('other').replaceChildren(...items.filter(i=>i!==current).map(i=>new Option(i.name,i.key,false,i===other)))
    id('nameA').textContent=current.name
    A.setAttribute('aria-label',current.name)
    B.setAttribute('aria-label',other?.name||'比較する相手')
    id('right').hidden=!dual;view.classList.toggle('dual',dual);on(id('compare'),dual)
    id('profileTitle').textContent=current.name
    const hairItem=hairModel()
    trail.length=0
    document.querySelector('[data-pane="hairLab"]').hidden=!hairItem
    document.querySelector('#scene option[value="strands"]').hidden=!hairItem
    if(!hairItem&&!id('hairLab').hidden)pane('pose')
    id('nodCheck').hidden=id('earCheck').hidden=!eyeOwner()
    id('oldEar').parentNode.hidden=!eyeOwner()?.model?.hasHairComparison
    document.querySelector('#scene option[value="rightLock"]').hidden=!eyeOwner()
    if(!eyeOwner()&&id('scene').value==='rightLock')id('scene').value='all'
    id('strandName').textContent=hairItem?.name||''
    const m=current.model
    id('profile').textContent=m.info||''
    id('sourceEyes').checked=useOriginal(eyeOwner())
    id('suitControls').hidden=!(m.hasSuit||dual&&other?.model?.hasSuit)
    followControl()
    id('inventory').textContent=m.parts+' パーツ　左右 ±'+m.maxYaw+'°　上下 ±'+m.maxPitch+'°'
    id('export').hidden=!m.blob
    id('export').textContent=(current.ext==='json'?'JSON':'P2D')+'を保存'
    id('forget').hidden=!current.added
    limits()
    id('stats').textContent=(dual?'共通範囲　':'')+'左右 ±'+yawMax+'°　上下 ±'+pitchMax+'°'
    updateControls()
    sync()
  }
  async function ensure(item){
    if(!item.model){
      item.model=await item.source()
      if(item.added)item.name=item.model.name||item.name
    }
    return item.model
  }
  async function switchTo(next,both=false,partner=null){
    if(busy||closed)return false
    manual();endShift();rememberStyle();stopFrames();drag=null
    notice('');busy=true
    id('loading').textContent='キャラクターを準備中…';updateControls()
    if(!partner||partner===next)partner=items.find(i=>i!==next)
    const saved={current,other,dual,pose,look}
    try{
      await ensure(next)
      if(both)await ensure(partner)
      if(closed){next.model.dispose();if(both)partner.model.dispose();return false}
      if(!items.includes(next))items.push(next)
      current=next;other=partner;dual=both
      restoreStyle();refresh()
      draw(pose,0)
      if(next.added)next.source=null
      return true
    }catch(e){
      if(next.added&&next.source){
        next.model?.dispose()
        const pos=items.indexOf(next)
        if(pos>=0)items.splice(pos,1)
      }
      ;({current,other,dual,pose,look}=saved)
      if(current){restoreStyle();refresh();draw(pose,0)}
      explain(e)
      return false
    }finally{
      busy=false;updateControls()
      if(current&&!closed)change()
    }
  }
  id('compare').onclick=()=>switchTo(current,!dual,other)
  id('other').onchange=()=>switchTo(current,true,items.find(i=>i.key===id('other').value))
  async function importFiles(files){
    if(!files.length||busy)return
    const file=files[0]
    const portrait=files.length===1&&(/\.json$/i.test(file.name)||window.Profile55.isSiramoPSD(file.name))
    const item={
      key:'user'+(++serial),name:file.name,added:true,ext:portrait?'json':'p2d',
      source:async()=>{
        if(portrait)await loadLabScript('siramo')
        if(!portrait||/\.psd$/i.test(file.name))await loadLabScript('puppet')
        return portrait?window.Portrait55.open(file):window.Puppet55.open(files)
      }
    }
    if(await switchTo(item,dual,dual?current:other))pane('assets')
  }
  id('files').onchange=e=>{
    const files=[...e.target.files]
    e.target.value=''
    importFiles(files)
  }
  id('add').onclick=id('import').onclick=()=>id('files').click()
  id('forget').onclick=async()=>{
    if(!current?.added||busy)return
    const old=current
    if(await switchTo(dual?other:siramo)){
      items.splice(items.indexOf(old),1)
      old.model.dispose()
      other=items.find(i=>i!==current)
      refresh()
    }
  }
  function save(blob,name){
    if(!blob){notice('ファイルを作成できませんでした。');return}
    const url=URL.createObjectURL(blob)
    const a=document.createElement('a')
    a.href=url;a.download=name.replace(/[\\/:*?"<>|]/g,'_')
    document.body.append(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  // 表情をそのままにして同じ時刻・同じ倍率で9面を描く。揺れの履歴は各コマで切る。
  const contact=id('contact')
  id('dismiss').onclick=()=>contact.close()
  contact.onclose=()=>{
    id('tiles').replaceChildren()
    id('saveNine').onclick=null
    if(current&&!closed){draw({...pose,sway:0},0);change()}
  }
  id('nine').onclick=async()=>{
    if(!current||closed||busy||contact.open)return
    manual()
    stopFrames()
    endShift()
    const item=current,base={...(current.model.hasSuit?withStyle(pose):pose),sway:0,t:time,dt:0,bust:id('bust').checked,sourceEyes:id('sourceEyes').checked}
    const crop=item.model.hasSuit&&!base.bust
    if(crop){base.zoom=.72;base.fixedFrame=true}
    const h=crop?408:640,w=480
    contact.classList.toggle('full',!crop)
    id('nineTitle').textContent=item.name+(base.form?'　女性化 '+Math.round(base.form*100)+'%':'')+'　9面図'
    id('tiles').textContent='9方向を描画中…'
    id('saveNine').disabled=true
    contact.showModal()
    try{
      const temp=document.createElement('canvas')
      temp.width=w;temp.height=640
      const tiles=[],tileset=document.createElement('canvas')
      tileset.width=3*w;tileset.height=3*h
      const g=tileset.getContext('2d')
      for(let j=0;j<9;j++){
        if(j%3===0)await new Promise(resolve=>requestAnimationFrame(resolve))
        if(!contact.open||item!==current||closed)return
        const x=j%3,y=Math.floor(j/3)
        const yaw=(x-1)*yawMax,pitch=(1-y)*pitchMax
        item.model.draw(temp,{...base,yaw,pitch})
        const tile=document.createElement('canvas')
        tile.width=w;tile.height=h
        tile.setAttribute('aria-hidden','true')
        tile.getContext('2d').drawImage(temp,0,0)
        g.drawImage(tile,w*x,h*y)
        const label=(yaw?signed(yaw,'左','右'):'正面')+(pitch?'　'+signed(pitch,'上','下'):'')
        const b=button(label,{cell:j})
        b.prepend(tile)
        on(b,Math.abs(pose.yaw-yaw)<.025&&Math.abs(pose.pitch-pitch)<.025)
        b.onclick=()=>{pose.yaw=yaw;pose.pitch=pitch;sync();contact.close()}
        tiles.push(b)
      }
      id('tiles').replaceChildren(...tiles)
      id('saveNine').onclick=()=>tileset.toBlob(blob=>save(blob,item.name+'_9面図.png'),'image/png')
      id('saveNine').disabled=false
    }catch(e){contact.close();explain(e)}
  }
  id('export').onclick=()=>{
    if(current.model.hasSuit){
      const opts={form:style.form,chestGain,costume:id('costume').value,sourceEyes:useOriginal(current)}
      save(current.model.saveForm(opts),current.name+'_女性化'+Math.round(100*style.form)+'.json')
    }else save(current.model.blob,current.name+'.'+current.ext)
  }
  id('png').onclick=()=>{
    try{
      const c=document.createElement('canvas')
      c.width=dual?960:480;c.height=640
      const g=c.getContext('2d')
      g.drawImage(A,0,0);if(dual)g.drawImage(B,480,0)
      const name=current.name+(!id('shiftPanel').hidden&&style.form?'_女性化'+Math.round(100*style.form):'')+(dual?'・'+other.name:'')+'.png'
      c.toBlob(blob=>save(blob,name),'image/png')
    }catch(e){explain(e)}
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)stopFrames()
    else if(current&&!cameraPose)change()
  })
  window.addEventListener('pagehide',event=>{
    stopFrames()
    if(event.persisted)return
    closed=true
    items.forEach(i=>i.model?.dispose())
  })
  window.addEventListener('pageshow',e=>{if(e.persisted&&current)change()})
  function route(){if(location.hash==='#female'&&eyeOwner()){pane('pose');styleManual(1)}else if(location.hash==='#nod'&&eyeOwner()){pane('hairLab');id('scene').value='temples'}else if(location.hash==='#body'&&eyeOwner()){pane('pose');id('scene').value='body'}else if(location.hash==='#ear'&&eyeOwner()){pane('hairLab');id('scene').value='rightLock'}else if(location.hash==='#hair'&&hairModel()){pane('hairLab');id('scene').value='strands'}else if(location.hash==='#camera'){pane('webcam');id('cameraPanel').scrollIntoView({block:'nearest'})}}
  window.addEventListener('hashchange',route)
  background('white');playbackUI();gain();pane('pose')
  window.lab55Ready=(async()=>{
    const first=location.hash==='#meimei'?meimei:siramo
    let loaded=await switchTo(first)
    if(!loaded){
      const fallback=first===meimei?siramo:meimei
      loaded=await switchTo(fallback)
      if(loaded)notice(first.name+'を開けなかったため、'+fallback.name+'を表示しています。')
    }
    route()
    return loaded
  })()
})()
