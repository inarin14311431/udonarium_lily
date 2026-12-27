// リリィの顔連動と同じく顔の認識を毎秒最大15回に制限し、描画と揺れは別に進める。
// セッションごとに所有権を分け、許可ダイアログやモデル初期化の途中でも停止できる。
function mountCamera54(host){
  const get=name=>document.getElementById('camera'+name)
  const panel=get('Panel'),toggle=get('Toggle'),stopButton=get('Stop'),status=get('Status')
  const mirror=get('Mirror'),gain=get('Gain'),face=get('Face'),device=get('Device')
  const delegate=get('Delegate')
  const video=get('Video'),preview=get('Preview'),calibrate=get('Calibrate')
  const half=document.getElementById('half41'),idle=status.textContent
  let active=null
  const inform=(state,msg)=>{
    if(panel.dataset.state!==state)panel.dataset.state=state
    if(status.textContent!==msg)status.textContent=msg
  }
  function controls(){
    const on=!!active,starting=on&&!active.engine
    toggle.setAttribute('aria-pressed',String(on))
    toggle.textContent=!on?'カメラを開始':starting?'開始を取消':'カメラを停止'
    half.hidden=on
    stopButton.hidden=!on
    calibrate.disabled=!active?.found||!!active.pending
    device.disabled=delegate.disabled=!!starting
    video.hidden=!(on&&preview.checked)
    if(active){
      active.map.mirror=mirror.checked
      active.map.sensitivity=gain.valueAsNumber/100
    }
    const value=gain.value+'%'
    get('GainOut').textContent=value
    gain.setAttribute('aria-valuetext',value)
    const p=gain.valueAsNumber-50
    gain.style.setProperty('--rail','linear-gradient(90deg,#176c70 '+p+'%,#cbdfe0 '+p+'%)')
  }
  preview.onchange=mirror.onchange=gain.oninput=controls
  function release(stream){
    if(stream)for(const track of stream.getTracks())track.stop()
  }
  function stop(message='',error=false){
    const s=active
    if(!s)return
    active=null
    cancelAnimationFrame(s.frame)
    release(s.stream)
    video.srcObject=null
    try{s.engine?.close()}catch{}
    s.map.reset()
    preview.checked=false
    controls()
    inform(error?'error':'off',message||idle)
    host.end()
  }
  async function devices(s){
    if(!navigator.mediaDevices.enumerateDevices)return
    try{
      const sources=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId)
      if(s!==active)return
      const current=device.value
      device.replaceChildren(new Option('既定のカメラ',''))
      sources.forEach((d,i)=>device.add(new Option(d.label||'カメラ '+(i+1),d.deviceId)))
      if(sources.some(d=>d.deviceId===current))device.value=current
    }catch{} // 機器の一覧が制限されていても、既定のカメラで続ける。
  }
  function fail(s,err){
    if(active!==s)return
    const messages={
      NotAllowedError:'カメラの許可が必要です。サイトの設定を確認してから、もう一度開始してください。',
      NotFoundError:'カメラが見つかりません。接続を確認してください。',
      OverconstrainedError:'選んだカメラが使えません。別のカメラを選んでください。',
      NotReadableError:'カメラを開けません。他のアプリが使用中でないか確認してください。',
      SecurityError:'ブラウザまたはOSの設定でカメラの使用が制限されています。'
    }
    const other=s.engine?'顔の認識が止まりました。再度カメラを開始してください。':
      s.stream?'顔認識を準備できませんでした。PC版のChromeまたはEdgeで開いてください。':'カメラを開けませんでした。設定を確認してください。'
    stop(messages[err?.name]||other,true)
  }
  function tick(s,now){
    if(s!==active)return
    if(document.hidden){stop('画面が非表示になったため停止しました。');return}
    try{
      // 推論に時間がかかった次のコマを「顔を見失った時間」に含めない。
      // 映像が実際に途切れた場合は時計を進め、通常通り正面へ戻す。
      const dt=Math.max(0,now-s.lastTick)
      s.lastTick=now
      const fresh=video.readyState>=2&&video.videoWidth>0&&video.currentTime!==s.previous
      const stalled=now-s.detected>350&&!fresh
      // 遅い描画中に同じ映像が続く場合は、次の映像を受け取れるよう再描画を間引く。
      if(!fresh&&!stalled&&dt>=100&&s.found){
        s.frame=requestAnimationFrame(t=>tick(s,t))
        return
      }
      s.motionTime+=stalled?dt:Math.min(100,dt)
      if(now-s.detected>=1000/15){
        if(fresh||now-s.detected>550){
          s.detected=now
          if(fresh)s.previous=video.currentTime
          const result=fresh?s.engine.detectForVideo(video,now):null
          s.found=s.map.update(result,s.motionTime)
          if(s.found)s.seen=now
          if(s.pending){
            if(s.found&&s.map.calibrate()){
              s.pending=0
              s.calibratedUntil=performance.now()+1600
            }else if(now>=s.pending)s.pending=0
          }
          calibrate.disabled=!s.found||!!s.pending
          if(s.pending)inform('waiting','正面を合わせています…')
          else if(s.found)inform('on',now<s.calibratedUntil?'今の顔を正面に合わせました。':
            (s.calibratedUntil?'連動中　正面設定済み':'連動中　正面を向いて「今を正面に」'))
          else if(now-s.seen>300)inform('waiting','顔を探しています。カメラの方を向いてください。')
        }
      }
      if(now-s.drawn>=1000/30-1){
        s.drawn=now
        if(s.seen!==-Infinity)host.draw(s.map.sample(s.motionTime),now,Math.max(0,now-s.start),face.checked)
      }
      if(active===s)s.frame=requestAnimationFrame(t=>tick(s,t))
    }catch(e){fail(s,e)}
  }
  async function start(){
    if(active||document.hidden)return
    if(!navigator.mediaDevices?.getUserMedia){
      inform('error','カメラを利用できません。HTTPSで開き、カメラの許可を確認してください。')
      return
    }
    if(!host.begin())return
    const s=active={map:new Tracking54(),engine:null,stream:null,frame:0,found:false,seen:-Infinity,
      detected:-Infinity,drawn:-Infinity,previous:-1,calibratedUntil:0,pending:0}
    controls()
    inform('starting','カメラの使用許可を待っています…')
    try{
      const settings={width:{ideal:640},height:{ideal:480},frameRate:{ideal:24,max:30}}
      if(device.value)settings.deviceId={exact:device.value}
      else settings.facingMode={ideal:'user'}
      const stream=await navigator.mediaDevices.getUserMedia({video:settings,audio:false})
      if(active!==s){release(stream);return}
      s.stream=stream
      const track=stream.getVideoTracks()[0]
      if(!track||track.readyState==='ended'){stop('カメラが切断されました。',true);return}
      track.addEventListener('ended',()=>{if(active===s)stop('カメラが切断されました。',true)},{once:true})
      video.muted=true
      video.playsInline=true
      video.srcObject=stream
      inform('starting','顔認識を準備しています…')
      await video.play()
      if(active!==s)return
      devices(s)
      if(!window.createVision54){
        inform('starting','顔認識のデータを読み込んでいます…')
        await loadLabScript('vision')
        if(active!==s)return
      }
      const engine=await window.createVision54(delegate.value)
      if(active!==s){engine.close();return}
      s.engine=engine
      s.start=s.lastTick=performance.now()
      s.motionTime=0
      controls()
      inform('waiting','顔を探しています。カメラの方を向いてください。')
      s.frame=requestAnimationFrame(t=>tick(s,t))
    }catch(e){fail(s,e)}
  }
  toggle.onclick=()=>active?stop():start()
  stopButton.onclick=()=>stop()
  device.onchange=delegate.onchange=()=>{if(active){stop();start()}}
  calibrate.onclick=()=>{
    if(!active?.found)return
    // 押した時点の古い値を使わず、次に届いた有効な画像を基準にする。
    active.pending=performance.now()+1200
    calibrate.disabled=true
    inform('waiting','正面を合わせています…')
  }
  window.addEventListener('pagehide',()=>stop())
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop('画面が非表示になったため停止しました。')})
  controls()
  return {stop}
}
