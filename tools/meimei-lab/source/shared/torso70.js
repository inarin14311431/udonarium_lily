// M54 (rig47.js) と同じ減衰振動。単位は標準表示時の画素。
// 支持点の速度がフレーム内で一定のときの解。揺れを再開する際は今の姿勢から始める。
function chest26(){
 const modes=[[15.5,4.6,4.6],[13.7,3.65,6.65],[12.5,4.25,1.65]].map(([w,r,limit])=>
   ({w,r,limit,f:Math.sqrt(w*w-r*r),at:0,a:0,v:0}))
 const out={x:0,y:0,roll:0,active:false}
 let ready=false
 function clear(){
   ready=false
   out.x=out.y=out.roll=0
   out.active=false
 }
 function axis(s,pos,dt){
   if(!ready){s.at=pos;s.a=s.v=0;return 0}
   const {w,r,f,limit}=s
   const u=(pos-s.at)/dt
   s.at=pos
   const eq=-2*r*u/(w*w),a=s.a-eq,v=s.v-u
   const decay=Math.exp(-r*dt),c=decay*Math.cos(f*dt),sn=decay*Math.sin(f*dt)/f
   s.a=eq+c*a+sn*(v+r*a)
   s.v=u+c*v-sn*(w*w*a+r*v)
   if(Math.abs(u)<.01&&Math.hypot(s.a,s.v/w)<.012){s.a=s.v=0;return 0}
   out.active=true
   return limit*Math.tanh(s.a/limit)
 }
 function step(yaw,nod,vertical,dt,gain){
   if(!(gain>0)){clear();return}
   if(!(dt>0&&dt<.24))clear()
   out.active=false
   // 胸郭の実際の向きに追従。上下はジャンプの並進と前傾を合成する。
   out.x=gain*axis(modes[0],15.75*yaw,dt)
   out.y=gain*axis(modes[1],.76*vertical-14.7*nod-6.75*yaw*yaw,dt)
   out.roll=gain*axis(modes[2],4.185*yaw,dt)
   ready=true
 }
 return {step,clear,out}
}
// シラモ上半身。単位は衣装原稿のピクセル。+X は画面右、+Y は下、+Z は手前。
function torso70(){
 const sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
 const mix=(a,b,t)=>a+(b-a)*t
 const chestMotion=chest26(),swing=chestMotion.out
 const tracks=new Float64Array(8)
 let ready=false
 // 減衰比1のばねの厳密解。各関節を異なる時間で同じ目標に収束させる。
 function drive(i,goal,rate,dt){
   if(!ready||dt<=0||dt>=.3){tracks[i]=goal;tracks[i+1]=0;return goal}
   const d=tracks[i]-goal,vel=tracks[i+1],a=vel+rate*d,f=Math.exp(-rate*dt)
   tracks[i]=goal+(d+a*dt)*f
   tracks[i+1]=(vel-rate*a*dt)*f
   return tracks[i]
 }
 let yaw,nod,tilt,breathing,cx,cy,sin,cos,shape=0,bounce=0
 function pose(turn,pitch,strength,sway,breath,dt,form=0,hop=0,vertical=0,chestGain=1){
   shape=form;bounce=hop
   const t=turn*(.82+.18*turn*turn),p=pitch*(.82+.18*pitch*pitch)
   const lag=sway&&strength?dt:0
   const neck=drive(0,t,24,lag)
   const chest=drive(2,t,17,lag)
   const flex=drive(4,p,16,lag)
   const collar=drive(6,p,24,lag)
   ready=true
   // 肩と前身頃は同じ角度で旋回。強さ80%なら頭が45°でも胸は6.4°まで。
   yaw=strength*chest;nod=strength*flex
   chestMotion.step(yaw,nod,vertical,dt,form===1?sway*chestGain:0)
   sin=Math.sin(yaw*Math.PI*8/180);cos=Math.cos(yaw*Math.PI*8/180)
   tilt=strength*(.031*flex+.008*collar)
   breathing=breath*strength
   // 首の付け根は胸より少し浅い。首と衣装の境界では同じ変位を使う。
   cx=100*sin+strength*2.1*(neck-chest)
   cy=-strength*(4.2*collar+1.9*flex)
   return [cx,cy]
 }
 // 衣装の正面を浅い楕円筒に沿わせ、背骨を通る縦軸まわりに投影。
 // 肩を持ち上げず、手前と奥で見える前身頃の幅の差で回転を見せる。
 function offset(u,v,out){
   const x=u-518,ax=Math.abs(x)
   const join=sm((v-449)/64)
   const arm=sm((ax-186)/87),front=1-sm((ax-18)/248)
   const shoulder=sm((866-v)/292)
   const spine=1-sm((v-718)/560)
   const bow=sm((114-ax)/44)*sm((v-465)/30)*sm((582-v)/37)
   // 上腕の手前側に袖山がある。袖口に向けて奥行きを減らす。
   const sleeve=arm*(26+21*sm((v-465)/92)*sm((912-v)/332))
   let z=144*front*(1-.22*sm((v-805)/476))+sleeve+2*bow
   let fitX=0,fitY=0
   if(shape||bounce){
     // 肩の幅と傾斜、ダーツ、腰の曲線。シャツ中央のボタンは縦一列のまま。
     const waist=sm((v-740)/177)*sm((1095-v)/170)
     const hip=sm((v-957)/187)
     const side=sm((ax-43)/157)
     const seam=sm((ax-44)/111)*sm((258-ax)/68)
     const bust=sm((v-555)/150)*sm((870-v)/125)
     const round=bust*sm((222-ax)/92)*(.38+.62*sm(ax/95))
     const slope=sm((v-449)/103)*sm((787-v)/213)
     const elbow=sm((v-559)/168)*sm((1088-v)/206)*arm
     fitX=(x<0?-shape:shape)*(-15*side*slope-6*elbow-16*waist*seam+6*hip*seam+5*round*side)
     fitY=shape*(8*slope*side-6*bust*front+2*round)+bounce*(.85*round+.72*slope*side+.32*elbow)
     z+=shape*(39*round-11*waist*front)
     if(swing.active&&v>553&&v<877&&ax<185){
       // 左右の身頃は一続きの格子。襟、シャツ中央、袖ぐり、腰ボタンで動きを止める。
       const weight=sm((v-553)/146)*sm((877-v)/126)*sm((185-ax)/62)*sm((ax-20)/68)
       const signed=(x<0?-1:1)*sm((ax-20)/84)
       const pixels=weight*(1.45/.836)
       fitX+=pixels*(swing.x+.105*signed*swing.y)
       fitY+=pixels*(swing.y+signed*swing.roll)
     }
   }
   const bend=tilt*spine
   const depth=-sin*x+(cos-1)*z+bend*(v-644)
   const k=1/(1-depth/3100)
   const dx=(cos*x+sin*z)*k-x
   const dy=(v-644)*(k-1)-z*bend-1.6*nod*spine
   const inhale=breathing*shoulder
   out[0]=mix(cx,dx+fitX+1.35*inhale*x/260,join)
   out[1]=mix(cy,dy+fitY-inhale*(1.05+1.15*arm),join)
   out[2]=1-join*(.032*yaw*x/282*spine+.014*nod*front*shoulder)
 }
 const tmp=new Float64Array(3)
 // 画面格子から衣装の参照点を逆算。顔はこの格子に含めない。
 function inverse(x,y,buf,i){
   let u=x-cx,v=y-cy
   for(let j=0;j<(shape||bounce?12:8);j++){
     offset(u,v,tmp)
     u=x-tmp[0];v=y-tmp[1]
   }
   // 強い揺れで圧縮された格子だけ、参照先が収束するまで反復する。
   if(swing.active&&v>525&&v<905&&Math.abs(u-518)<210){
     for(let j=0;j<24;j++){
       offset(u,v,tmp)
       const dx=x-tmp[0]-u,dy=y-tmp[1]-v
       u+=dx;v+=dy
       if(Math.abs(dx)+Math.abs(dy)<.0001)break
     }
   }
   buf[i]=u;buf[i+1]=v;buf[i+2]=tmp[2]
 }
 return {pose,offset,inverse,swing,angle(){return yaw},reset(){ready=false;chestMotion.clear()}}
}

// 画面上6px間隔の格子で逆写像を作り、色は最終解像度で1度だけ補間する。
// 隣接するセルは同じ端点を使い、ジャケットと袖に透明な割れ目を作らない。
function suit70(image,sides,formal){
 const rig=torso70(),step=6,stride=81*3,grid=new Float32Array(110*stride)
 let base=null,cloth=null,frame=null,material=null
 const size=832,H=1248,ratio=size/1024
 function prepare(c){
   if(base)return
   const panel=document.createElement('canvas')
   panel.width=size;panel.height=H
   const g=panel.getContext('2d')
   g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high'
   g.drawImage(image,0,0,size,H)
   const src=base=g.getImageData(0,0,size,H).data
   for(let i=0;i<src.length;i+=4){
     if(src[i+3]===255)continue
     const a=src[i+3]/255
     src[i]*=a;src[i+1]*=a;src[i+2]*=a
   }
   material=sleeves70(sides,src,size,H)
   cloth=tailor25(panel,formal,src,size,H)
   panel.width=panel.height=0
   frame=c.createImageData(480,640)
 }
 // 衣装側の襟の内側だけ、首の色から胸元の色へ連続的につなぐ。
 const neck=new Float32Array(96*3)
 function paint(c,X,Y,scale,anchor,left,right,t,form=0,tie=false){
   prepare(c)
   const src=tie?cloth.tie:base,darts=cloth.darts
   const y0=Math.max(0,Math.round(Y+anchor[1]*scale)),out=frame.data
   if(y0>=640)return
   const line=432*310
   for(let i=0;i<96;i++){
     const s=4*(line+212+Math.round(Math.max(-24,Math.min(24,1.085*(i-48)/1.45))))
     // 顎が襟にかかっても、輪郭や口を首の陰影に転写しない。
     for(let k=0;k<3;k++){
       const a=left[s+k-4]+2*left[s+k]+left[s+k+4]
       const b=right[s+k-4]+2*right[s+k]+right[s+k+4]
       neck[3*i+k]=(a+(b-a)*t)*.25
     }
   }
   const turn=rig.angle(),frac=Math.abs(turn),surface=material[turn<0?0:1]
   // 袖の側面原稿は小角度に見合う分だけ重ねる。
   const amount=.24*frac*frac*(3-2*frac)
   const rows=Math.ceil((640-y0)/step)
   for(let j=0;j<=rows;j++)for(let i=0;i<=80;i++){
     const k=j*stride+3*i
     rig.inverse(518+(step*i+.5-X)/scale,445+(y0+step*j+.5-Y)/scale,grid,k)
     grid[k]=grid[k]*ratio-.5;grid[k+1]=grid[k+1]*ratio-.5
   }
   let idx=4*480*y0
   for(let y=y0;y<640;y++){
     const row=(y-y0)/step,k=(row|0)*stride,f=row-(row|0),q=1-f
     let x=grid[k]*q+grid[k+stride]*f,v=grid[k+1]*q+grid[k+1+stride]*f,l=grid[k+2]*q+grid[k+2+stride]*f
     for(let col=1;col<=80;col++){
       const n=k+3*col,r=n+stride
       const X=grid[n]*q+grid[r]*f,V=grid[n+1]*q+grid[r+1]*f,L=grid[n+2]*q+grid[r+2]*f
       const dx=(X-x)/step,dv=(V-v)/step,dl=(L-l)/step
       for(let j=0;j<step;j++,idx+=4,x+=dx,v+=dv,l+=dl){
         if(x<0||x>=size-1||v<0||v>=H-1){out[idx+3]=0;continue}
         const a=x|0,b=v|0,s=x-a,t=v-b,i=4*(a+b*size),m=i+4*size
         if(!(src[i+3]|src[i+7]|src[m+3]|src[m+7])){out[idx+3]=0;continue}
         const h=(1-s)*(1-t),w=s*(1-t),e=(1-s)*t,g=s*t
         const alpha=h*src[i+3]+w*src[i+7]+e*src[m+3]+g*src[m+7]
         const light=alpha>.5?l*255/alpha:0
         const mixSide=amount>0&&Math.abs(x-518*ratio)>131*ratio
         for(let ch=0;ch<3;ch++){
           const a=i+ch,b=m+ch
           let base=h*src[a]+w*src[a+4]+e*src[b]+g*src[b+4]
           if(form&&x>225&&x<615)base+=form*(h*darts[a]+w*darts[a+4]+e*darts[b]+g*darts[b+4])
           if(mixSide)base+=amount*(h*surface[a]+w*surface[a+4]+e*surface[b]+g*surface[b+4]-base)
           out[idx+ch]=light*base
         }
         if(v<485*ratio&&Math.abs(x-518*ratio)<56*ratio&&out[idx]>out[idx+2]+4){
           const tone=3*Math.max(0,Math.min(95,Math.round(x/ratio-517.5)+48))
           let weight=Math.min(1,(out[idx]-out[idx+2]-4)/12)*Math.max(0,Math.min(1,(482-v/ratio)/32))
           weight=weight*weight*(3-2*weight)
           for(let k=0;k<3;k++)out[idx+k]+=weight*(neck[tone+k]-out[idx+k])
         }
         out[idx+3]=alpha
       }
       x=X;v=V;l=L
     }
   }
   c.putImageData(frame,0,0,0,y0,480,640-y0)
 }
 return {pose:rig.pose,paint,swing:rig.swing,reset:rig.reset,dispose(){frame=base=material=cloth=null}}
}
