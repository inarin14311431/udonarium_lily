'use strict'
const byId=id=>document.getElementById(id)
const motion=byId('motion'),hero=byId('hero')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let playing=false
function setMotion(enabled){
  playing=enabled
  motion.setAttribute('aria-pressed',String(playing))
  motion.setAttribute('aria-label',playing?'動きを止める':'動きを再生')
  motion.title=motion.getAttribute('aria-label')
  hero.src=playing?'art/hero-motion.webp':'art/hero.webp'
}
motion.hidden=false
motion.addEventListener('click',()=>setMotion(!playing))
hero.addEventListener('error',()=>{if(playing)setMotion(false)})
reduced.addEventListener?.('change',()=>{if(reduced.matches)setMotion(false)})
if(!reduced.matches&&!navigator.connection?.saveData){
  window.addEventListener('load',()=>{if(!motion.matches(':focus'))setMotion(true)},{once:true})
}
const slider=byId('turn'),drawing=byId('drawing')
function turn(value){
  slider.value=String(value)
  const index=slider.valueAsNumber,yaw=(index-4)*11.25
  const label=(yaw===0?'正面':yaw<0?'本人の右':'本人の左')+' '+Math.abs(yaw)+'°'
  drawing.style.backgroundPositionX=index*12.5+'%'
  drawing.setAttribute('aria-label','メイメイの向き　'+label)
  slider.setAttribute('aria-valuetext',label)
  byId('angle').textContent=label
  byId('prev').disabled=index===0
  byId('next').disabled=index===8
}
slider.oninput=()=>turn(slider.valueAsNumber)
byId('prev').onclick=()=>turn(slider.valueAsNumber-1)
byId('next').onclick=()=>turn(slider.valueAsNumber+1)
byId('center').onclick=()=>turn(4)
turn(slider.valueAsNumber)
