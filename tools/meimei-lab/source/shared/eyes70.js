// 5方向の目の設計値。目尻と目頭までの距離、両端の高さ、上瞼、下瞼、虹彩の半径。
function eyes70(keys){
 const mix=(a,b,t)=>a+(b-a)*t,cl=x=>Math.max(0,Math.min(1,x))
 const specs=[
  [[10.7,11,-3,1,-9.6,12.7,7.7,13.8],[28,16,-6,0,-11.9,12.5,9.85,14.15]],
  [[17,16,-3,-1,-10.5,12.2,10.65,14.05],[27,21,-4,0,-11.6,12.5,13.4,14.25]],
  [[22,24.4,-3.6,-.4,-11.75,12.55,13.95,14.55],[24.5,20.4,-3.7,.3,-11.8,12.5,14.1,14.55]],
  [[27,19,-2,-3,-12.1,12.6,12.55,14.4],[18.8,17,-4,-.4,-11.7,11.7,10.65,13.85]],
  [[29,20,-2.8,-2,-11.7,12.45,10.15,13.65],[11.6,15,-5,1,-10.2,12.5,8.05,13.7]]]
 // 原画上でまつ毛の内側を写し取る。横位置、上の縁、下の縁を瞳の中心からの距離で記述。
 // 正面を左右反転せず、見切れている目にも専用の曲線を持たせる。
 const limits=[
  [[[-11,-4,-4],[-9,-7,1],[-6,-8,8],[-2,-8.6,12],[2,-8,11],[5,-6,5],[8,-1,1],[9,0,0]],
   [[-16,-2,-2],[-12,-7,1.5],[-9,-9,5],[-6,-10.5,10],[-2,-11,12],[5,-11.3,12.1],[12,-10.6,10.4],[20,-8.8,6.4],[25,-6.9,1],[27.5,-5.5,-5.5]]],
  [[[-16,-4,-4],[-13,-7,3],[-8,-9.6,8],[-3,-10.8,11.5],[2,-10.5,12.1],[7,-9,10],[10,-6,7],[13,-3,2],[14,-1,-1]],
   [[-19,-1,-1],[-14,-6.5,4],[-9,-10,10],[-2,-12.4,12.5],[4,-12.6,12.4],[11,-12,11.3],[19,-10,7.4],[24,-7,2],[26,-5,-5]]],
  [[[-22,-2,-2],[-19,-6,3],[-14,-9.5,8],[-8,-11,11.3],[0,-11.9,12.55],[7,-11,11.2],[14,-9,8.1],[20,-5,3],[23,-2,-2]],
   [[-20,-1,-1],[-16,-5.5,5],[-11,-9,10],[-5,-11,12.2],[0,-11.7,12.5],[7,-11.8,11.6],[13,-10.8,9.7],[20,-7,5],[24,-4,-4]]],
  [[[-27,-2,-2],[-24,-5,3],[-18,-8,7.8],[-12,-10,10.9],[-3,-11.8,12],[5,-11.5,11.5],[11,-9,8],[17,-6,1],[19,-4,-4]],
   [[-16,-3,-3],[-12,-7,3],[-8,-10,8],[-3,-12,11.1],[4,-13,11],[10,-12.5,9],[15,-9.5,3],[18,-5,-5]]],
  [[[-28,-2,-2],[-24,-5.5,3],[-17,-8.8,7.8],[-10,-11,10.8],[-2,-12.2,12.2],[5,-11.7,11.6],[11,-9.5,9],[17,-6.5,2],[20,-4,-4]],
   [[-14,1,1],[-11,-4,7],[-8,-7,11],[-3,-10.4,12.5],[2,-11.8,11.5],[6,-11,7],[9,-9,3],[10.7,-6,-6]]]]
 function shape(rows,x,n){
   let i=1
   while(i<rows.length-1&&x>rows[i][0])i++
   const l=rows[i-2],r=rows[i+1],a=rows[i-1],b=rows[i]
   const w=b[0]-a[0],t=cl((x-a[0])/w),d=b[n]-a[n]
   const u=l?(b[n]-l[n])*w/(b[0]-l[0]):d
   const v=r?(r[n]-a[n])*w/(r[0]-a[0]):d
   return mix(a[n],b[n],t)+t*(1-t)*((1-t)*(u-d)-t*(v-d))
 }
 const gates=limits.map((pair,i)=>pair.map((rows,k)=>{
   const curve=new Float32Array(2*129)
   for(let j=0;j<=128;j++){
     curve[j*2]=shape(rows,j*.5-32,1)
     curve[j*2+1]=shape(rows,j*.5-32,2)
   }
   return {curve,a:rows[0][1],b:rows.at(-1)[1],l:rows[0][0],r:rows.at(-1)[0],x:keys[i].eyes[k][2],y:keys[i].eyes[k][3]}
 }))
 // 一つの開口曲線で、虹彩を隠す範囲と原画のまぶたの移動先を決める。
 // 目頭と目尻を近くに残し、中央の閉じ位置は普通の瞬きと笑顔で変える。
 function shift(slot,u,blink,smile){
   const t=cl((u-slot.l)/(slot.r-slot.l)),h=4*t*(1-t)
   const ends=mix(slot.a,slot.b,t)
   return -smile*(.45+1.55*h)+blink*(ends*.74+1.3+smile*(2.1-ends*.44)+h*(4.48-10.06*smile))
 }
 function makeBlink(i,k,eye,x0,y0,x1,y1){
   const slot=gates[i][k],w=x1-x0,h=y1-y0
   const src=eye.getImageData(x0,y0,w,h).data
   const canvas=document.createElement('canvas')
   canvas.width=w;canvas.height=h
   const brush=canvas.getContext('2d'),buf=brush.createImageData(w,h),dst=buf.data
   const soft=x=>{x=cl(x);return x*x*(3-2*x)}
   const columns=Array.from({length:w},(_,j)=>{
     const u=j+x0-slot.x
     const m=4*(32+Math.max(-31,Math.min(Math.round(u),31)))
     return {u,hi:slot.curve[m],lo:slot.curve[m+1]}
   })
   return function lid(g,blink,smile,open){
     const cy=slot.y-y0
     dst.fill(0)
     for(let x=0;x<w;x++){
       const {u,hi,lo}=columns[x]
       const lift=shift(slot,u,blink,smile)
       const top=cy+hi*open+lift,bot=cy+lo*open+lift
       // 上まつ毛の太さを残し、下の縁は頬に沿って持ち上げる。
       const lineScale=1-.29*blink-.07*smile
       for(let y=0;y<h;y++){
         const iris=y>top&&y<bot
         const v=iris?cy+(y-cy-lift)/open:y<=top?cy+hi+(y-top)/lineScale:cy+lo+(y-bot)/(.98+.02*open)
         if(v<0||v>h-1)continue
         const src0=4*((v|0)*w+x),src1=v>=h-1?src0:src0+4*w
         const a=(1-v%1)*src[src0+3],b=(v%1)*src[src1+3],alpha=a+b
         if(alpha<.5)continue
         const n=4*(y*w+x)
         const fold=soft((blink-.4)/.36)
         const keep=y>=bot?1-.92*fold:1-fold
         for(let d=0;d<3;d++)dst[n+d]=(a*src[src0+d]+b*src[src1+d])/alpha
         dst[n+3]=alpha*keep
       }
     }
     brush.putImageData(buf,0,0)
     g.drawImage(canvas,x0,y0)
     const weight=soft((blink-.2)/.40)
     if(!weight)return
     g.save()
     g.globalAlpha=weight
     const span=slot.r-slot.l
     const c=cl(span/42)
     const at=(t,delta=0)=>{
       const f=k?t:1-t,u=slot.l+span*f
       const x=slot.x+u,y=slot.y+shift(slot,u,blink,smile)
       const v=2*(32+Math.max(-31,Math.min(31,u))),j=2*(v|0)
       return [x,y+mix(slot.curve[j],slot.curve[j+2],v%1)*open+delta]
     }
     // 閉じ際の一筆。目尻に近い部分が最も厚い。
     const stroke=(t,side)=>at(t,(side?1:-1)*(.3+(2.26+.59*open)*Math.pow(Math.sin(Math.PI*Math.pow(t,1.52)),.65))*(.72+.28*c)-.74)
     g.beginPath()
     for(let n=0;n<=40;n++)g.lineTo(...stroke(n/40,0))
     g.lineTo(...at(1+.13*c,-4.3))
     g.quadraticCurveTo(...at(1.04,-.9),...at(1,.7))
     g.lineTo(...at(1+.07*c,.04))
     g.lineTo(...at(.92,1.25))
     for(let n=36;n>=0;n--)g.lineTo(...stroke(n/40,1))
     g.closePath()
     const ink=g.createLinearGradient(...at(0),...at(1))
     ink.addColorStop(0,'#8e4947');ink.addColorStop(.29,'#44242a');ink.addColorStop(.79,'#231827');ink.addColorStop(1,'#45202e')
     g.fillStyle=ink;g.fill()
     g.beginPath();g.moveTo(...at(.7,-2.6))
     g.quadraticCurveTo(...at(.81,-3.4),...at(.86,-5.5))
     g.lineTo(...at(.82,-1.8));g.closePath()
     g.moveTo(...at(.59,-2.6));g.lineTo(...at(.67,-4.72));g.lineTo(...at(.66,-2));g.fill()
     g.beginPath()
     for(let n=5;n<=37;n++)g.lineTo(...at(n/40,-4.3-Math.sin(Math.PI*n/40)*2.7))
     g.lineWidth=1;g.strokeStyle='#99534758';g.stroke()
     g.restore()
   }
 }
 function cover(slot,x,y,s){
   const u=x-slot.x
   if(u<=slot.l||u>=slot.r)return 0
   const j=(u+32)*2,m=(j|0)*2,f=j%1,d=slot.curve
   const top=mix(d[m],d[m+2],f),low=mix(d[m+1],d[m+3],f)
   const v=(y-slot.y-shift(slot,u,s.blink,s.smile))/s.aperture
   return cl((v-top+.52)*.88)*cl((low-v+.16)*.85)
 }

 // 出力格子上で左右それぞれの中心を逆算。虹彩と反射は合成後の中心に一度だけ投影する。
 function center(uv,k,x,y,startX,startY){
   let u=startX,v=startY
   for(let n=0;n<15;n++){
     const a=u*.25,b=v*.25,i=a|0,j=b|0,t=a-i,h=b-j
     const z=(i+j*109)*4+2*k
     const dx=x-mix(mix(uv[z],uv[z+4],t),mix(uv[z+436],uv[z+440],t),h)
     const dy=y-mix(mix(uv[z+1],uv[z+5],t),mix(uv[z+437],uv[z+441],t),h)
     u+=.76*dx;v+=.76*dy
     if(Math.abs(dx)+Math.abs(dy)<.006)break
   }
   return [u,v]
 }
 const canvas=document.createElement('canvas'),L=79,T=125,W=268,H=115
 canvas.width=W;canvas.height=H
 const g=canvas.getContext('2d',{willReadFrequently:true})
 const path=()=>g.beginPath(),M=(...p)=>g.moveTo(...p),B=(...p)=>g.bezierCurveTo(...p),Q=(...p)=>g.quadraticCurveTo(...p)
 function paint(c){g.fillStyle=c;g.fill()}
 function pen(c,w){g.strokeStyle=c;g.lineWidth=w;g.stroke()}
 function tint(ramp,stops){for(let i=0;i<stops.length;i+=2)ramp.addColorStop(stops[i],stops[i+1]);return ramp}
 function ramp(y,Y,...stops){return tint(g.createLinearGradient(0,y,0,Y),stops)}
 function disc(x,y,w,h,c,a=0){path();g.ellipse(x,y,w,h,a,0,Math.PI*2);paint(c)}
 // 虹彩・瞳孔・角膜の反射を分けた原寸28pxの目。まぶたの開きに関係なく同じ寸法を使う。
 function iris(x,y,rx,ry,look,turn,pitch,shine){
   g.save();g.translate(x,y);g.scale(rx/14,ry/14)
   disc(0,0,14,14,ramp(-14,14,0,'#110f25',.48,'#272246',.89,'#4f568c',1,'#312039'))
   disc(0,.1,12.7,12.7,ramp(-13,13,0,'#131327',.25,'#272154',.46,'#363567',.64,'#565489',.85,'#7f87ba',1,'#acccdf'))
   const glow=tint(g.createRadialGradient(-.7,10,1,-.7,10,13),[0,'#d5e6e9',.34,'#cee3eb77',.72,'#93c4ff29',1,'#c2deff00'])
   disc(0,3.8,11.8,9.5,glow)
   for(let j=0;j<21;j++){
     const a=.01+j*.156,ca=Math.cos(a),sa=Math.sin(a),length=2.2+Math.sin(13.7*j)*1.15
     path();M(12.4*ca,12.4*sa);Q(10.3*ca,10*sa,(12.4-length)*ca,(12.4-length)*sa)
     pen(j%3?'#aacdff44':'#42459355',.68)
   }
   path();M(-12,2.8);Q(-10,8.5,-5.6,10.1);Q(-9,5.2,-9.1,2);paint('#9db7fa9b')
   path();M(7.4,1.2);Q(10.4,1,11,5.4);Q(10.6,8,9.6,9.3);Q(9,5,7.4,1.2);paint('#95a9e8a8')
   path();M(-8.4,9);Q(.1,19,8.5,9.3);Q(1,16.3,-8.4,9);paint('#362950cb')
   disc(-.1,-1.85,3.46,5.96,ramp(-9,5,0,'#121024',.55,'#24203c',.95,'#483464b4',1,'#4a397552'))
   disc(0,-2.4,1.82,5.25,'#21193980')
   // 瞳孔の周りの放射状の模様。光とは別に虹彩の座標に残す。
   for(let j=0;j<13;j++){
     const a=.16+j*.24,ca=Math.cos(a),sa=Math.sin(a)
     const r=7.4+1.56*Math.sin(j*26.47)
     path();M(11.6*ca,11.6*sa);Q(9.4*ca-.8,9.6*sa,r*ca,r*sa)
     pen(j%3===0?'#443c7294':j%3===1?'#dae9ff81':'#bce6ff78',.83)
   }
   path();M(-6.8,7.1);Q(-2,5,0,4.9);Q(-.2,8,3.1,10.9);Q(-2,12.5,-6.8,7.1);paint('#cff3ff6d')
   disc(.2,8.7,5.1,3.3,'#e4fdff54',-.06)
   path();M(-10,2);Q(-8,8,-4,9);pen('#9dbfff9e',1)
   path();M(8.6,7.8);Q(11,5.5,11.1,2.5);pen('#bbcbffbc',.8)
   // 反射は視線より少し遅く角膜上を走る。レイヤーを瞼と同じ範囲で切る。
   g.translate(-look*1.17-turn*.8+.88,-pitch*.72+.33)
   g.globalAlpha=shine
   disc(7.5,4.3,1.31,2.64,'#b9ccf76e',-.34)
   disc(-6.3,3.2,1.55,1.07,'#6678e2a8',-.83)
   disc(.4,9.24,3.2,2.7,'#e2ffff5e',.1)
   path();M(-11.8,3.7);Q(-9,8,-8.45,9.2);Q(-10.8,9,-11.8,3.7);paint('#2e2d63bb')
   path();M(9.5,4.1);Q(10,8.1,6.2,9.8);Q(8.9,5.5,9.5,4.1);paint('#3f417c88')
   disc(3.1,3.83,1.35,1.62,'#b2cef4a8',.38)
   disc(-4.1,4.81,1.52,2.6,'#e0f7f873',-.5)
   disc(-7.42,2.15,1.28,1.14,'#b8ddffa3')
   disc(8.85,1.6,.9,.66,'#c1ebff97')
   disc(-4,-5.25,3.2,3.1,'#e9f5ff5b')
   disc(-4.05,-5.25,1.84,2.04,'#fffaf0')
   disc(-.6,-8.25,6.5,.61,'#dcdaff70')
   disc(-8.8,-6.7,1.55,.79,'#ffefd5c9',-.17)
   disc(-5.73,1.83,.87,.82,'#dce9ffdb')
   disc(4.2,6.84,1.36,.87,'#d4f5ffb5',-.29)
   disc(1.8,-8.25,1.4,.71,'#fffceec7')
   disc(4.85,-4.5,1.65,1.52,'#fbfaff')
   disc(-9.7,-1.35,2.25,.92,'#adc8ffdf',-.26)
   disc(1.4,-6.25,.73,.68,'#8eadff')
   disc(6.5,-4.6,2.5,.69,'#ebfbffcf',.04)
   disc(-4.45,-6.05,.87,1.77,'#fffbd8ae',.08)
   disc(10.75,-1.45,2.8,.69,'#d0e0fdf7',.07)
   disc(2,6.9,.86,.83,'#fff')
   disc(-7.7,4,.72,.9,'#edfdff')
   disc(6.5,3,.56,.6,'#f8faff')
   g.restore()
 }
 function drawEye(k,cx,cy,desc,p){
   const [O,I,oy,iy,up,low,rx,ry]=desc
   const blink=cl(p.blink),smile=cl(p.smile+.25*p.lidSmile),look=cl((p.gaze+1)/2)*2-1
   const gaze=look*4.4*cl((O+I)/49)
   const move=-2*smile+blink*(5-5*smile)
   const aperture=(1-blink)*(1-.14*smile)
   if(aperture>.055){
     g.save();g.translate(cx+.5,cy+.5)
     g.fillStyle=ramp(move-11*aperture,move+11*aperture,0,'#625064',.24,'#ae9eb0',.48,'#eee7f1',.77,'#fff8f6',1,'#faece7')
     g.fillRect(-O-2,move-19,I+O+4,38)
     g.transform(1,0,-p.yaw*.0038,1,0,0)
     // 各原画の虹彩の左右端から測った中心の補正量
     const centers=k?[-.36,-.68,-.05,-1.02,-1.85]:[.65,1.16,.15,.74,1.2]
     const a=cl((p.yaw+45)/90)*4,i=Math.min(3,Math.floor(a)),t=a-i
     const offset=mix(centers[i],centers[i+1],t*t*(3-2*t))
     iris(gaze+offset,-1.24-1.55*smile,rx*(1+.043*(p.form||0)),ry*(.977+.054*(p.form||0)),look,p.yaw/45,p.pitch/15,cl(p.glint??1))
     g.fillStyle=ramp(move-12*aperture,move-3*aperture,0,'#150e22ab',.36,'#20183941',.6,'#20183900',1,'#1a102300')
     g.fillRect(-O-2,move-18,I+O+4,22)
     g.fillStyle=ramp(move+3*aperture,move+12*aperture,0,'#60416c00',.82,'#60416c12',1,'#30133666')
     g.fillRect(-O-2,move,I+O+4,16)
     g.restore()
   }
   return {cx,cy,rx,ry,gaze,move,aperture,blink,smile,form:p.form||0,amount:cl((aperture-.055)/.105)}
 }
 function apply(frame,px,y,x0,y0,x1,y1,r){
   const j=((y-T)*W+px-L)*4,c=frame.data
   if(!c[j+3])return
   const k=px<frame.mid?0:1,s=frame.state[k]
   const {idx,t}=frame
   if(!s.amount)return
   const w0=cover(gates[idx][k],x0,y0,s),w1=t?cover(gates[idx+1][k],x1,y1,s):0
   const w=mix(w0,w1,t)
   // 瞳が通らない白目と下まぶたの境界は、原画の暖色の影をそのまま残す。
   const irisBand=cl((s.rx+Math.abs(s.gaze)+5.2-Math.abs(px-s.cx))*.36)
   const a=w*s.amount*c[j+3]/255*irisBand
   if(!a)return
   for(let h=0;h<3;h++)r[h]=mix(r[h],c[j+h]*r[3],a)
   if(s.form){
     const tint=s.form*a*cl((c[j+2]-c[j]-14)/37)
     r[0]-=tint*12*r[3];r[1]+=tint*18*r[3];r[2]+=tint*31*r[3]
   }
 }
 function project(uv,i,t,p){
   g.setTransform(1,0,0,1,-L,-T);g.clearRect(L,T,W,H)
   const state=[]
   for(let k=0;k<2;k++){
     const A=keys[i].eyes[k],B=keys[i+1].eyes[k],x=mix(A[2],B[2],t),y=mix(A[3],B[3],t)
     const from=t===1?null:center(uv,0,A[2],A[3],x,y)
     const to=t===0?null:center(uv,1,B[2],B[3],x,y)
     const at=j=>t===1?to[j]:t===0?from[j]:mix(from[j],to[j],t*t*(3-2*t))
     const d=specs[i][k].map((v,n)=>mix(v,specs[i+1][k][n],t))
     state.push(drawEye(k,at(0),at(1),d,p))
   }
   return {brow:p.brow,smile:cl(p.smile+.25*p.lidSmile),blink:p.blink,idx:i,t:t*t*(3-2*t),mid:(state[0].cx+state[1].cx)*.5,state,data:g.getImageData(0,0,W,H).data}
 }
 return {project,apply,makeBlink,dispose(){canvas.width=canvas.height=0}}
}
