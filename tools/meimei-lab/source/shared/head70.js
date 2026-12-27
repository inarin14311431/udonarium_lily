// S26 シラモ。xyは上半身に固定した画面座標、内部の顔格子だけを原画座標へ戻す。
// 5方向の原画で異なる傾きや前後位置を、両目の中点と顎先から補正する。
function head70(A,B,u,turn,pitch,open,breath,views,index){
  const sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
  const mix=(a,b)=>a+(b-a)*u
  const eye=(i,d)=>mix(A.eyes[i][d],B.eyes[i][d])
  const left=eye(0,2),right=eye(1,2),width=right-left
  const center=k=>(views[k].eyes[0][2]+views[k].eyes[1][2])*.5
  let midX=(left+right)/2
  if(views){
    const velocity=center(index+1)-center(index)
    if(index)midX-=.44*u*(1-u)*(1-u)*(velocity-center(index)+center(index-1))
    if(index<3)midX+=.44*u*u*(1-u)*(velocity-center(index+2)+center(index+1))
  }
  const midY=(eye(0,3)+eye(1,3))/2
  const slope=(eye(1,3)-eye(0,3))/width
  const t=turn,t2=t*t,down=Math.max(0,-pitch)
  const cx=212.5+(63-8*t2)*t-.25*t2
  const cy=196-.9*t2
  const separation=91-24*t2
  const chin=mix(A.chin[0],B.chin[0]),base=mix(A.chin[1],B.chin[1])
  const chinX=216+(68-13*t2)*t
  const chinY=298-2*t2+3.3*open
  // 耳を通るローカルX軸で回転し、次に水平回転を投影する。
  // 各列の奥行きは正面のピクセルと同じ尺度。鎖骨に近づく側は可動幅を抑える。
  const angle=pitch*Math.PI/12*(1-.27*down),sn=Math.sin(angle),cs=Math.cos(angle)
  const yawSin=Math.sin(t*Math.PI/4)*(1-.43*down),pivot=204
  const noseX=mix(A.nose[0],B.nose[0])+cx-midX
  const noseY=mix(A.nose[1],B.nose[1])+cy-midY
  const noseRadius=24-4*t2
  function depth(x,y){
    const middle=cx+(chinX-cx)*sm((y-cy)/90)
    const u=(x-middle)/(separation*.5)
    const edge=sm((Math.abs(u)-.82)/1.58)
    const zRear=sm((-u*t-.72)/2.14)
    const cheek=sm((y-190)/46)
    const forehead=sm((182-y)/62)
    const heel=sm((y-250)/51)
    const nx=(x-noseX)/noseRadius,ny=(y-noseY)/25
    const nose=16*sm(1-.63*(nx*nx+ny*ny))
    const lower=sm((y-206)/54)
    return 84+11*cheek-15*forehead-(12+32*down)*heel+nose
       -edge*(8+13*lower)-zRear*(7+21*lower)-1.25*Math.min(u*u,2)
  }
  // 左上を向くとき、耳より前に出る下顎の横移動を抑える。
  // 整合するように輪郭の投影と顔の逆写像で同じ弧を使う。
  const look=sm((t-.28)/.71)*sm(pitch)
  const arc=r=>sn*r*(1-.36*look*sm((r-1)/66))
  function project(x,y,z=depth(x,y)){
    const r=y-pivot
    return [x+yawSin*(arc(r)+(cs-1)*z),pivot+cs*r-sn*z-breath]
  }
  // 動く肌から服に近づくにつれて制動する処理は使わない。首の下地は描画器で独立に合成。
  const shift=cx-midX, drift=chinX-chin-shift
  const grid={x:0,y:0}
  function point(screenX,screenY){
    let x=screenX,y=screenY+breath
    if(sn){
      // 同じ回転の逆写像を顔格子で解く。顎線にも同じ写像を使う。
      const v=screenY+breath-pivot
      y+=sn*85
      for(let i=0;i<4;i++){
        const z=depth(x,y),d=(v+sn*z)/cs
        x=screenX-yawSin*(arc(d)+(cs-1)*z)
        y=pivot+d
      }
    }
    const dy=y-cy, horizontal=x-cx
    const lower=sm((dy-24)/79)
    const eyeZone=sm((50-Math.abs(dy))/26)
    const align=horizontal*(width/separation-1)*eyeZone
    // 顎へ近づくほど面を内側に回し込む。鼻から口の周囲は守り、頬の外縁を多めに動かす。
    const side=sm((Math.abs(horizontal)-19)/50)
    const cheek=sm((dy-4)/47)*(.5+.5*sm((105-dy)/34))
    const wrap=(.04*t2+.056*down+.014*Math.abs(t))*side*cheek
    const roll=Math.max(-.62,Math.min(.62,horizontal/separation))
    const tilt=roll*(slope*width-.55*t*pitch)*sm((91-Math.abs(dy))/51)
    grid.x=x-shift-drift*lower+align+horizontal*wrap
    grid.y=midY+dy+tilt+lower*(base-chinY+cy-midY)
    return grid
  }
  const jaw=project(chinX,chinY)
  return {look,point,cx,cy,chinX:jaw[0],chinY:jaw[1],separation,shift,project,open,
    nose:project(noseX,noseY),sn,cs,pivot,yawSin,breath}
}

// 各原画の顎の17点を動いた頭の位置に投影し、隣り合う輪郭を1本の曲線に整える。
// このマスクは顔にだけ適用する。首、耳、髪の縁とは独立。
function jaw70(index,u,pose,turn,pitch){
 const a=contour56[index],b=contour56[index+1],sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
 const knots=[]
 for(let i=0;i<a.length;i+=2){
   const x=a[i]+(b[i]-a[i])*u,y=a[i+1]+(b[i+1]-a[i+1])*u
   let px=x+pose.shift,py=y+pose.chinY-(a[17]+(b[17]-a[17])*u)
   for(let n=0;n<10;n++){
     const v=pose.point(px,py)
     px+=.84*(x-v.x);py+=.84*(y-v.y)
   }
   knots.push([px,py])
 }
 // 奥の頬は元絵の縁が髪の下へ入り込む。顎先からの距離を共通の弧にそろえる。
 const side=turn<0?-1:1,mag=Math.abs(turn),farMix=sm(mag/.64)
 const profile=[
   [0,0,0,0], [6,.6,6,.6], [14,4.7,12,5.3], [28,12.6,21,15.8],
   [43,23.5,30,28], [56,35.8,36.7,40.3], [66,50,41.5,54],
   [73,67,44.7,69],[77,86,46,85]
 ]
 const lateral=mag*(.91+.09*mag)
 const center=216+(68-13*turn*turn)*turn
 for(let k=1;k<=8;k++){
   const [a,b,c,d]=profile[k],v=knots[8+side*k]
   const [px,py]=pose.project(center+side*(a+(c-a)*lateral),296+2*(1-turn*turn)+3.3*pose.open*(1-k/8)-b-(d-b)*lateral)
   const weight=farMix*(k<6?.82:.76)
   const cheekInset=[0,0,.5,1.8,2.8,3.6,2.9,1.3,0][k]*pose.look
   v[0]+=weight*(px-v[0])-cheekInset
   v[1]+=weight*(py-v[1])-pose.look*[0,.6,.8,.8,.5,.3,0,0,0][k]
 }
 // 曲線を等間隔に分けて、急な頬には横距離、顎には縦距離を使う。
 const path=[]
 for(let i=0;i<16;i++){
   const b=knots[i],c=knots[i+1],a=knots[i-1]||[2*b[0]-c[0],2*b[1]-c[1]],d=knots[i+2]||[2*c[0]-b[0],2*c[1]-b[1]]
   for(let j=0;j<8;j++){
     const t=j/8,q=1-t
     const value=k=>(q**3*a[k]+(4-6*t*t+3*t**3)*b[k]+(4-6*q*q+3*q**3)*c[k]+t**3*d[k])/6
     path.push([value(0),value(1)])
   }
 }
 path.push(knots[16])
 const cheek=new Float32Array(322),normal=new Float32Array(322),join=new Float32Array(322)
 for(let i=0;i<51;i++){
   const j=side<0?i:128-i
   const [a,b]=path[j],[c,d]=path[j-side]
   for(let y=Math.max(0,Math.ceil(b));y<d&&y<322;y++){
     const t=(y-b)/(d-b)
     cheek[y]=a+(c-a)*t
     normal[y]=(d-b)/Math.hypot(c-a,d-b)
     join[y]=farMix*sm((y-path[side<0?0:128][1]-1)/16)*sm((pose.chinY-y-18)/16)
   }
 }
 const border=new Float32Array(432),scale=new Float32Array(432),ink=new Float32Array(432),gain=new Float32Array(432)
 const first=knots[0][0],last=knots[16][0]
 const Y=x=>{
   let k=0
   while(k<127&&path[k+1][0]<x)k++
   const l=path[k],r=path[k+1]
   return l[1]+(r[1]-l[1])*Math.min(1,Math.max(0,(x-l[0])/Math.max(.1,r[0]-l[0])))
 }
 const lo=Math.ceil(first),hi=Math.floor(last)
 // 上を向くと顎先の下を通って喉まで続く面が見える。外周は耳側ほど長い弧になる。
 const lift=Math.max(0,pitch),extent=new Float32Array(432),throat=new Float32Array(432)
 const throatX=213+(pose.chinX-213)*.69
 for(let x=lo;x<=hi;x++){
   let y=0
   for(let j=-5;j<=5;j++)y+=Y(x+j)*(6-Math.abs(j))
   border[x]=y/36
   scale[x]=1/Math.hypot(1,(Y(x+3)-Y(x-3))/6)
   gain[x]=sm(Math.min(x-first,last-x)/(12-6*lift))*sm((border[x]-230+16*lift)/20)
   const behind=sm((-(x-pose.chinX)*turn-4)/43)
   ink[x]=(.83-.52*behind)*(1-.30*Math.max(0,pitch))
   if(lift>0){
     const dx=x-throatX
     const radius=79-(dx<0?-1:1)*turn*22-5*turn*turn
     const cap=pose.chinY+4.8+2.4*turn*turn-50*(dx/radius)**2
     const extra=Math.min(18,Math.max(0,cap-border[x]))*(1-.59*pose.look)
     const far=sm(1-(x-pose.chinX)*turn/25)
     extent[x]=lift*extra*sm(extra/5)*sm(Math.min(x-first,last-x)/11)*far
     throat[x]=sm((49-Math.abs(x-212))/25)
   }
 }
 if(lift>0){
   // 顎先とその奥の面が入れ替わる区間だけ、凹みを外接線で埋める。
   const arc=[],outer=new Float32Array(432)
   for(let x=lo;x<=hi;x++){
     outer[x]=border[x]+extent[x]
     while(arc.length>1){
       const i=arc[arc.length-2],j=arc[arc.length-1]
       if((outer[j]-outer[i])*(x-j)>(outer[x]-outer[j])*(j-i))break
       arc.pop()
     }
     arc.push(x)
   }
   const envelope=outer.slice()
   for(let k=1;k<arc.length;k++){
     const a=arc[k-1],b=arc[k]
     for(let x=a+1;x<b;x++)envelope[x]=outer[a]+(outer[b]-outer[a])*(x-a)/(b-a)
   }
   for(let x=lo+5;x<=hi-5;x++){
     let y=0
     for(let j=-5;j<=5;j++)y+=envelope[x+j]*(6-Math.abs(j))
     const w=lift*gain[x]*sm((border[x]-235)/20)
     extent[x]+=w*(Math.max(0,y/36-border[x])-extent[x])
     // 見上げた左向きの顎下が水平に延びないよう、先から喉へ緩い傾斜を戻す。
     if(pose.look){
       const t=x-pose.chinX
       const tip=sm(1-Math.abs(t+5)/15)
       const plane=sm(1-Math.abs(t+29)/27)
       extent[x]=Math.max(0,extent[x]+pose.look*(1.95*tip-1.6*plane))
     }
   }
 }
 function jawEdge(x,y,color){
   if(x<lo||x>hi||!gain[x])return
   const h=extent[x],dy=border[x]-y,d=(dy+h)*scale[x]
   // 顎線が元の輪郭から離れるほど内側まで肌を補い、旧輪郭を二重に残さない。
   const extra=farMix*sm((side*(x-pose.chinX)-3)/10)*8
   if(h>0&&dy<7+extra){
     const visible=sm(h/3.5)
     const a=255*sm((d+.85)/1.7),f=gain[x]*sm((5+2*visible+extra-dy)/(2.9+.4*visible))
     const under=sm((2.6-dy)/(h+3.5)),neck=throat[x]
     const line=ink[x]*(1-visible*lift*(.10+.50*neck))*Math.exp(-((d-.65+.09*visible)**2)/1.17)
     const tone=sm(h/5)*(.28+.72*lift)*under
     const shade=(1-.25*visible)*sm((-(x-pose.chinX)*turn-3)/55)
     const red=240-10*shade-tone*(27+14*neck)-154*line
     const green=219-18*shade-tone*(42+15*neck)-178*line
     const blue=211-17*shade-tone*(39+11*neck)-161*line
     color[0]+=f*(red*a-color[0])
     color[1]+=f*(green*a-color[1])
     color[2]+=f*(blue*a-color[2])
     color[3]+=f*(a-color[3])
     return
   }
   if(d>5+extra)return
   const w=gain[x],aa=sm((d+.85)/1.7)
   if(!aa){
     for(let h=0;h<4;h++)color[h]*=1-w
     return
   }
   const edge=ink[x]*Math.exp(-((d-.65)**2)/1.17)
   const shade=sm((-(x-pose.chinX)*turn-3)/55)
   const weight=w*sm((5+extra-d)/(2.9+.25*extra))
   const red=240-10*shade-154*edge,green=219-18*shade-178*edge,blue=211-17*shade-161*edge
   color[0]+=weight*(red*aa*255-color[0])
   color[1]+=weight*(green*aa*255-color[1])
   color[2]+=weight*(blue*aa*255-color[2])
   color[3]+=weight*(aa*255-color[3])
 }
 // 鼻先の小さな反射の下に見える面。見上げるほど短い縦線から横に広い影へ移る。
 const [nx,ny]=pose.nose
 function nose(x,y,c){
   if(lift<=0||!c[3]||Math.abs(x-nx)>13||Math.abs(y-ny)>12)return
   const dx=x-nx+turn*1.1,dy=y-ny
   const gain=lift*sm((11-Math.abs(dx))/6)*sm((10-Math.abs(dy))/5)
   const old=sm((231-c[0]/c[3])/46)*sm((dy+3)/3)
   const tip=dy-1.9+dx*turn*.23+.046*dx*dx
   const tone=Math.exp(-.057*dx*dx-.53*tip*tip)
   const glow=Math.exp(-.045*dx*dx-.089*(dy+2.8)**2)
   const width=1.8+.4*Math.abs(turn)
   const accent=Math.exp(-((dx+turn*width)**2)/4.7-((tip-.68)**2)/.58)
   const amount=.81*old*gain,ink=gain*(29*tone+54*accent)
   c[0]+=(247*c[3]-c[0])*amount+c[3]*(5*glow*gain-.77*ink)
   c[1]+=(221*c[3]-c[1])*amount+c[3]*(11*glow*gain-ink)
   c[2]+=(211*c[3]-c[2])*amount+c[3]*(9*glow*gain-.99*ink)
 }
 function finish(x,y,color){
   if(y>215)jawEdge(x,y,color)
   const weight=join[y]
   if(!weight)return
   const d=side*(cheek[y]-x)*normal[y]
   if(d>10)return
   const blend=weight*sm((10-d)/5)
   const a=255*sm((d+.86)/1.72)
   const line=(.65-.16*lift)*Math.exp(-((d-.66)**2)/1.22)
   const warmth=sm((pose.chinY-y-30)/34)
   color[0]+=blend*((240+3*warmth-138*line)*a-color[0])
   color[1]+=blend*((219-5*warmth-154*line)*a-color[1])
   color[2]+=blend*((211-4*warmth-142*line)*a-color[2])
   color[3]+=blend*(a-color[3])
 }
 return {finish,turn,border,knots,extent,nose}
}
