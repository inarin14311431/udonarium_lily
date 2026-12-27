// 左右は本人基準。片側4秒の間は左右角を固定し、残り2秒で反対側へ。
// 同じ軌道をラボ、旧版との比較映像、単体のプレビューで使う。
function templePose68(seconds){
  const s=((seconds%12)+12)%12,t=s%6
  const ease=u=>u<=0?0:u>=1?1:u*u*(3-2*u)
  const yaw=(s<6?1:-1)*(1-2*ease((t-4)/2))
  const pitch=-ease(t)+2*ease((t-1)/2)-ease(t-3)
  return [yaw,pitch]
}
// 本人の右45°・上5.54°を静止させ、上端、水平、上端を経て正面と往復。
function sidePose68(seconds){
  const s=((seconds%12)+12)%12
  const ramp=x=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,x)))
  const base=5.54/15
  const tilt=base+(1-base)*ramp((s-.8)/1.22)-ramp((s-2.16)/1.53)+ramp((s-3.82)/1.55)-(1-base)*ramp((s-10.42)/1.35)
  const toward=ramp((s-5.54)/2.36)-ramp((s-7.9)/2.36)
  return [toward-1,tilt]
}
// 右に振り向いて頷き、正面を通って左を見上げる。左右角の速度もゼロでつなぐ。
function bodyPose68(seconds){
  const s=((seconds%12)+12)%12
  const ease=x=>x<=0?0:x>=1?1:.5-.5*Math.cos(Math.PI*x)
  const move=(a,b)=>ease((s-a)/(b-a))
  const yaw=-move(.20,1.83)+move(3.35,5.18)+move(5.63,7.2)-move(9.30,11.32)
  const pitch=-.84*(move(1.96,2.52)-move(2.52,3.25))+move(6.95,7.92)-move(8.56,9.48)-.31*(move(10.28,10.73)-move(10.73,11.4))
  return [yaw,pitch]
}
// 水平角、上下角、視線、瞬き、微笑み。停止中に視線だけを動かし、顔を回す区間で両端の差を確認。
function eyePose68(seconds){
  const t=(seconds%12+12)%12
  const ease=(a,b)=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,(t-a)/(b-a))))
  const yaw=-ease(1.6,3.72)+2*ease(4.64,8.02)-ease(9.3,11.56)
  const pitch=5.54/15*(ease(2.66,3.62)-ease(4.84,5.85))-.43*(ease(7.72,8.52)-ease(8.58,9.38))
  const look=.62*ease(.25,.81)-1.16*ease(.85,1.71)+.54*ease(2.35,3.8)+.46*(ease(4.85,6.74)-ease(7.22,8.2))
  const blink=Math.max(...[1.53,4.35,7.18,10.41].map(c=>Math.exp(-(((t-c)/.102)**2))))
  const smile=.66*(ease(8.45,10.07)-ease(10.64,11.97))
  return {yaw,pitch,gaze:look,blink,smile}
}
// 普通の瞬き、右22.5°の耳前、右45°からの戻り、左向きの笑顔を同じ時系列で比較。
function lidPose69(seconds){
  const t=(seconds%12+12)%12
  const ease=(a,b)=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,(t-a)/(b-a))))
  const yaw=-.5*ease(.9,2.65)-.5*ease(3.64,5.18)+1.75*ease(5.95,8.75)-.75*ease(9.9,11.92)
  const pitch=.37*(ease(3.36,5.28)-ease(5.88,7.11))-.39*(ease(7.54,8.68)-ease(8.71,9.79))
  const gaze=.51*ease(0,.44)-.93*ease(.8,2.5)+.42*ease(3.33,4.84)+.6*(ease(5.3,6.67)-ease(7.56,8.55))
  const blink=Math.max(...[[.6,.26],[3.13,.47],[5.78,.16],[9.42,.41]].map(([c,r])=>.5+.5*Math.cos(Math.PI*Math.min(1,Math.abs(t-c)/r))))
  const smile=ease(7.62,9.28)-ease(10.12,11.84)
  return {yaw,pitch,gaze,blink,smile,brow:.44*(ease(.05,.6)-ease(.86,1.61))-.4*(ease(2.16,2.92)-ease(3.4,4.35))+.27*smile}
}
// 振り向き、静止、横顔での頷き、左右の切り返し。各停止区間で毛先を観察する。
function strandPose70(seconds){
 const t=(seconds%12+12)%12
 const rise=(a,b)=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,(t-a)/(b-a))))
 const yaw=-.5*rise(.38,.98)-.5*rise(1.73,2.29)+2*rise(4.5,5.64)-rise(7.45,8.28)-.65*rise(8.95,9.55)+1.3*rise(9.55,10.31)-.65*rise(10.31,10.97)
 const pitch=rise(2.76,3.3)-1.84*rise(3.31,3.78)+.84*rise(3.82,4.32)-.94*rise(6.08,6.56)+.94*rise(6.56,7.13)
 return {yaw,pitch,blink:0,gaze:0,smile:0,brow:0}
}
// Right turn with a slow pass through the exposed tips and a nod at 45 degrees.
function earPose71(seconds){
 const t=(seconds%8+8)%8
 const ease=(a,b)=>.5-.5*Math.cos(Math.PI*Math.min(1,Math.max(0,(t-a)/(b-a))))
 const yaw=-.31*ease(.12,1.12)-.39*ease(.72,2.98)-.30*ease(2.56,3.58)+ease(6.45,7.87)
 const pitch=ease(3.86,4.54)-2*ease(4.54,5.47)+ease(5.47,6.23)
 return {yaw,pitch}
}
if(typeof module!=='undefined')module.exports={earPose71,strandPose70,lidPose69,eyePose68,templePose68,sidePose68,bodyPose68}
