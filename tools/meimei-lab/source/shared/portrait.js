// 水平方向5原稿の逆写像。表情を描いた原稿を、出力座標から2枚同時に参照する。
// 衣装付きのときは首の付け根から下を独立した胴体に接続する。
function field55(data){
  const W=432,H=438,S=4,C=109,R=111,N=C*R,steps=8
  const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(h,x))
  const ease=t=>t*t*(3-2*t)
  const mix=(x,y,t)=>x+(y-x)*t
  const keys=data.views,points=keys.map(v=>{
    const m=v.mouth
    return [...v.crown,...v.hair,...v.fringe,...v.face,...v.collar,...v.chin,...v.nose,
      m[0],m[1],m[0]-m[2]/2,m[1],m[0]+m[2]/2,m[1],
      ...v.eyes.flatMap(([l,r,x,y,rad],k)=>[l,y-5,r,y-5,x,y,x,y+12,x,y-12,...v.brows[k]]),
      2,26,430,26,5,187,426,187,12,304,421,304,98,323,328,323,153,339,278,339]
  })
  const fields=new Map()
  function field(index,s){
    // 角度に沿った対応点の移動量を逆距離加重で補間。遠い毛束の変化が目を引っ張るのを避ける。
    const key=index*10+s
    if(fields.has(key))return fields.get(key)
    const cols=new Float32Array(N*2),a=points[index],b=points[index+1]
    const n=a.length,xx=new Float32Array(n),dd=new Float32Array(n)
    for(let k=0;k<n;k++){xx[k]=mix(a[k],b[k],s/steps);dd[k]=b[k]-a[k]}
    for(let row=0;row<R;row++){
      const y=row*S
      if(y>331)break
      for(let col=0;col<C;col++){
        const x=col*S
        let w=0,dx=0,dy=0
        for(let j=0;j<n;j+=2){
          const qx=x-xx[j],qy=y-xx[j+1],d=qx*qx+qy*qy+34,wt=1/(d*d)
          w+=wt;dx+=wt*dd[j];dy+=wt*dd[j+1]
        }
        const f=ease(clamp((331-y)/42))/w,u=2*(row*C+col)
        cols[u]=dx*f;cols[u+1]=dy*f
      }
    }
    fields.set(key,cols)
    return cols
  }
  return field
}
if(typeof module!=='undefined'&&module.exports)module.exports=field55
function portrait55(data,images,suit,sides,oldImages=null,formal=null){
  const W=432,H=438,S=4,C=109,R=111,N=C*R,steps=8
  const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(h,x))
  const ease=t=>t*t*(3-2*t)
  const mix=(x,y,t)=>x+(y-x)*t
  const keys=data.views,eyeRig=suit?eyes70(keys):null
  const fields=new Map(),fallback=field55(data)
  const flow=suit?hairFlow55.map(b=>{
    const src=atob(b),d=new Int16Array(Uint8Array.from(src,c=>c.charCodeAt(0)).buffer)
    return Float32Array.from(d,n=>n/32)
  }):null
  function field(idx,s){
    if(!flow)return fallback(idx,s)
    const k=idx*10+s
    if(fields.has(k))return fields.get(k)
    const mid=flow[idx],d=mid.slice(),delta=(.5-s/steps)/S
    // 中間格子を目的角度まで移流して、各画素の参照位置を逆算する。
    for(let i=0;i<80;i++)for(let j=1;j<C-1;j++){
      const p=(i*C+j)*2
      let x=mid[p],y=mid[p+1]
      for(let t=0;t<5;t++){
        const u=clamp(j+x*delta,0,C-1.00001),v=clamp(i+y*delta,0,R-1.00001)
        const m=2*((v|0)*C+(u|0)),n=m+2*C,f=u%1,g=v%1
        x=mix(mix(mid[m],mid[m+2],f),mix(mid[n],mid[n+2],f),g)
        y=mix(mix(mid[m+1],mid[m+3],f),mix(mid[n+1],mid[n+3],f),g)
      }
      d[p]=x;d[p+1]=y
    }
    surface56(idx,s/steps,d)
    fields.set(k,d)
    return d
  }
  const layer=document.createElement('canvas');layer.width=W;layer.height=H
  const g=layer.getContext('2d'),img=g.createImageData(W,H),out=img.data
  const uv=new Float32Array(N*4),pa=new Float32Array(4),pb=new Float32Array(4)
  const neutral={blink:0,open:0,smile:0,gaze:0,brow:0,cheek:0,lidSmile:0,vowel:''}
  // 首は顔の局所座標に固定。頭の対応点と一緒に引きずられる首の端だけを下地に置換する。
  const jawLines=contour56.map(line=>Float32Array.from({length:W},(_,x)=>{
    for(let k=2;k<line.length;k+=2)if(x>=line[k-2]&&x<=line[k])return mix(line[k-1],line[k+1],(x-line[k-2])/(line[k]-line[k-2]))
    return 0
  }))
  function paintSource(images,previous){
    const parts=keys.map((v,i)=>expression55({...v,siramoMask:!!suit,makeBlink:eyeRig?.makeBlink,viewIndex:i},images[i]))
    const face=parts.map(part=>part(neutral))
    const baseNeck=face.map((buf,idx)=>{
      // 首の上端を各原稿の顎の奥まで延長。髪・耳の色は皮膚の影に使わない。
      const d=buf.slice(),turn=(idx-2)*.5
      for(let y=225;y<302;y++)for(let x=0;x<W;x++){
        const k=(x+y*W)*4,X=x-212
        const edge=39.2-Math.abs(X-.55*turn),shade=.47+.53*ease(clamp((edge+.2)/2.3))
        const z=ease(clamp((y-296)/6))
        const shadow=ease(clamp((y-262-X*turn*.69)/46))
        const light=clamp(.25+.19*X/40+.56*shadow-.25*turn+.06*Math.abs(turn))
        const R=157+76*light,G=106+100*light,B=107+92*light
        const alpha=clamp(edge+.7)*ease(clamp((y-228)/13))
        // 襟に近い肌の明度を上側へ補間し、見上げたときも影の切れ目を出さない。
        const at=(clamp(x,178,247)+W*302)*4,w=ease(clamp((y-265)/37))
        for(let h=0;h<3;h++){
          const value=(buf[at-4+h]+2*buf[at+h]+buf[at+4+h])*.25
          const fill=mix(h===0?R:h===1?G:B,value,w)
          d[k+h]=mix(fill*shade,buf[k+h],z)
        }
        d[k+3]=mix(255*alpha,buf[k+3],z)
      }
      // 左向き原画に残る顎の影を縦に引き延ばさず、襟の近くで斜めの半影に置き換える。
      if(idx===4)for(let y=264;y<311;y++)for(let x=211;x<251;x++){
        const j=4*(y*W+x)
        const w=ease(clamp((x-211)/18))*ease(clamp((y-264)/20))*ease(clamp((251-x)/5))*ease(clamp((d[j]-d[j+2]-12)/13))
        const amount=ease(clamp((y-264-(x-211)*.30)/37))
        d[j]=mix(d[j],162+60*amount,w)
        d[j+1]=mix(d[j+1],111+84*amount,w)
        d[j+2]=mix(d[j+2],112+78*amount,w)
      }
      return d
    })
    return {parts,baseNeck,locks:suit?hair70(face,keys,pixel,previous):null}
  }
  // S19の原画は比較を選んだ時に一度だけ準備。姿勢と毛束の物理状態は共用する。
  const normal=paintSource(images,false)
  let previous=null,{parts,baseNeck,locks}=normal
  const na=new Float32Array(4),nb=new Float32Array(4)
  function matt(idx,x,y,d){
    if(y<235)return
    if(locks&&y>=302){d[0]=d[1]=d[2]=d[3]=0;return}
    const line=mix(jawLines[idx][x|0],jawLines[idx][(x|0)+1],x%1),edge=line?y-line:y-245
    const zone=clamp((y-243)*.11)
    let hide=clamp((y-291)/4)
    if(x>=158&&x<=261&&zone>0){
      const hair=clamp((d[2]-d[0])/(Math.max(1,d[3])*28))
      hide=Math.max(hide,zone*(1-hair))
    }
    hide*=ease(clamp((edge-.45)*.64))
    if(hide)for(let h=0;h<4;h++)d[h]*=1-hide
  }
  function pixel(buf,x,y,r){
    if(x<0||y<0||x>=W-1){r[0]=r[1]=r[2]=r[3]=0;return}
    if(y>H-1.01)y=H-1.01
    const i=x|0,j=y|0,u=x-i,v=y-j,b=4*(j*W+i),c=b+4*W
    const z=(1-u)*(1-v)*buf[b+3],q=u*(1-v)*buf[b+7],k=(1-u)*v*buf[c+3],l=u*v*buf[c+7]
    r[3]=z+q+k+l
    r[0]=buf[b]*z+buf[b+4]*q+buf[c]*k+buf[c+4]*l
    r[1]=buf[b+1]*z+buf[b+5]*q+buf[c+1]*k+buf[c+5]*l
    r[2]=buf[b+2]*z+buf[b+6]*q+buf[c+2]*k+buf[c+6]*l
  }
  // 襟を上げても顎が見切れないよう、首の下地と顔の描画終端を分離。
  const shorten=8.5
  function render(a,b,t,index,extend,breath,outline,eyes,form){
    const L=keys[index],R=keys[index+1]
    const centers=form?[0,1].map(i=>{
      const mark=k=>[mix(k.eyes[i][2],k.nose[0],.018),k.eyes[i][3]+25,1/Math.max(14,.57*(k.eyes[i][1]-k.eyes[i][0]))]
      return [mark(L),mark(R)]
    }):null
    if(locks){a=locks.skin(index,a,eyes);if(t)b=locks.skin(index+1,b,eyes)}
    for(let y=0;y<(extend?322:H);y++){
      const row=(y>>2)*C*4,v=(y&3)*.25,z=1-v
      const one=1-t,Y=y+breath
      const neckY=extend?Y+shorten*ease(clamp((Y-249)/45)):Y
      const fine=extend?.085*ease(clamp((y-254)/43)):0
      if(locks)locks.scan(y)
      let i=y*W*4,ax=uv[row]*z+uv[row+C*4]*v,ay=uv[row+1]*z+uv[row+C*4+1]*v
      let bx=uv[row+2]*z+uv[row+C*4+2]*v,by=uv[row+3]*z+uv[row+C*4+3]*v
      for(let col=1;col<C;col++){
        const j=row+col*4,k=j+C*4
        const a1=uv[j]*z+uv[k]*v,a2=uv[j+1]*z+uv[k+1]*v,b1=uv[j+2]*z+uv[k+2]*v,b2=uv[j+3]*z+uv[k+3]*v
        const dx=(a1-ax)*.25,dy=(a2-ay)*.25,ex=(b1-bx)*.25,ey=(b2-by)*.25
        for(let x=0;x<4;x++){
          const px=(col-1)*4+x,fix=suit&&y>208&&(locks||y<322)
          if(locks&&y<302&&(y<55||px<63||px>355)){
            pa[0]=pa[1]=pa[2]=pa[3]=0
          }else{
          pixel(a,ax,ay,pa)
          const nx=px+(px-212)*fine
          if(fix)matt(index,ax,ay,pa)
          if(t>0){
            pixel(b,bx,by,pb)
            if(fix)matt(index+1,bx,by,pb)
            for(let h=0;h<4;h++)pa[h]=pa[h]*one+pb[h]*t
          }
          // 頬と唇の色は肌のUVに固定。髪と目を重ねる前に塗る。
          if(form&&Y>169&&Y<286&&pa[3]>215&&pa[0]>pa[2]){
            const warmth=ease(clamp(((pa[0]-pa[2])/pa[3]-4)/18))
            let tint=0
            for(let j=0;j<2;j++){
              const k=centers[j]
              const x=mix((ax-k[0][0])*k[0][2],(bx-k[1][0])*k[1][2],t)
              const y=mix(ay-k[0][1],by-k[1][1],t)/20
              tint+=ease(clamp(1-.78*x*x-.72*y*y))
            }
            const rosy=.63*form*tint*warmth*clamp((pa[0]/pa[3]-160)/55)
            const lip=warmth*form*ease(clamp(1-(mix(ax-L.mouth[0],bx-R.mouth[0],t)/26)**2-(mix(ay-L.mouth[1],by-R.mouth[1],t)/8)**2))
            pa[0]+=(rosy*.42+lip*.24)*(255*pa[3]-pa[0])
            pa[1]-=pa[3]*(rosy*28+5*lip)
            pa[2]+=pa[3]*(-rosy*5+lip*7)
          }
          if(outline&&Y>179&&Y<248)outline.nose(px,y,pa)
          if(outline&&Y>193&&Y<316)outline.finish(px,y,pa)
          if(locks&&y>140&&y<284)locks.clip(px,pa)
          if(fix&&(!extend||neckY<311)&&Y>227&&pa[3]<254.95&&(Y>=295||px>88&&px<340)){
            // 見上げた時に、耳の下の毛先が首の塗り足しに隠れて直角に切れないようにする。
            const taper=locks?ease(clamp((-outline.turn-.38)/.55))*ease(clamp((px-222)/16))*ease(clamp((248+.58*(px-241)-.035*Math.max(236-px,0)**2-Y)/9)):0
            const z=(1-pa[3]/255)*(1-taper)*(1-locks.earCover(px))*(extend?ease(clamp((311-neckY)/1.3)):1)
            pixel(baseNeck[index],nx,neckY,na)
            pixel(baseNeck[index+1],nx,neckY,nb)
            for(let h=0;h<4;h++)pa[h]+=z*(na[h]*one+nb[h]*t)
          }
          }
          if(locks){
            locks.under(px,y,pa)
            if(eyes&&y>=125&&y<240&&px>=79&&px<347){
              eyeRig.apply(eyes,px,y,ax,ay,bx,by,pa)
            }
            locks.over(px,y,pa)
          }
          const alpha=pa[3]
          if(alpha>0){out[i]=pa[0]/alpha;out[i+1]=pa[1]/alpha;out[i+2]=pa[2]/alpha}
          else out[i]=out[i+1]=out[i+2]=0
          if(form&&alpha>22&&y<305){
            // 原画の少し明るい青。髪の暗部と瞳のハイライトを保つ。
            const blue=clamp((out[i+2]-out[i]-24)/54)*clamp((out[i+1]-26)/66)*form
            out[i]+=9*blue;out[i+1]+=16*blue;out[i+2]+=17*blue
          }
          out[i+3]=alpha;i+=4
          ax+=dx;ay+=dy;bx+=ex;by+=ey
        }
        ax=a1;ay=a2;bx=b1;by=b2
      }
    }
    g.putImageData(img,0,0)
  }
  const torso=suit?suit70(suit,sides,formal):null
  const chains=locks?new globalThis.StrandDynamics.StrandMotion(globalThis.StrandProfiles.siramo):null
  const fieldHair=chains?bindLocks70(chains):null
  let disposed=false,py,pp,lag=0,fall=0,vx=0,vy=0
  function draw(canvas,pose={}){
    if(disposed)return
    if(oldImages){
      const source=pose.originalHair?(previous??=paintSource(oldImages,true)):normal
      parts=source.parts;baseNeck=source.baseNeck;locks=source.locks
    }
    const p={...neutral,t:0,dt:0,yaw:0,pitch:0,sway:1,zoom:.55,...pose}
    const form=p.form=suit&&!p.bust?clamp(p.form||0):0
    const jumping=!!(suit&&!p.bust&&p.dip!==undefined)
    if(jumping){
      p.pitch=clamp(p.pitch+p.nod,-15,15)
      p.blink=Math.max(p.blink,p.squint)
      p.smile+=p.joy*(1-p.smile)
      p.lidSmile+=p.joy*.36*(1-p.lidSmile)
    }
    const yaw=clamp(p.yaw,-45,45),pitch=clamp(p.pitch/15,-1,1)
    const a=(yaw+45)/22.5,index=Math.min(3,Math.floor(a)),u=a-index
    const s=Math.min(steps-1,Math.floor(u*steps)),f=u*steps-s
    const x0=field(index,s),x1=field(index,s+1),dt=clamp(p.dt,0,.06)
    if(py!==undefined&&dt&&p.sway&&p.dt<.3){
      vx+=clamp((yaw-py)*2.2,-110,110)
      vy+=clamp((pitch-pp)*49,-64,64)
      for(let i=0;i<4;i++){
        vx-=(155*lag+15*vx)*dt/4;lag+=vx*dt/4
        vy-=(168*fall+16*vy)*dt/4;fall+=vy*dt/4
      }
    }else{vx=vy=lag=fall=0}
    py=yaw;pp=pitch
    const hair=clamp(lag,-9,9)*p.sway,tip=clamp(fall,-6,6)*p.sway
    const breath=1.7*p.sway*Math.sin(p.t*1.63)
    const A=keys[index],B=keys[index+1],chin=mix(A.chin[0],B.chin[0],u)
    const turn=yaw/45,extend=suit&&!p.bust
    const before=flow&&index?field(index-1,steps):null,after=flow&&index<3?field(index+1,0):null
    const du0=.44*u*(1-u)*(1-u),du1=-.44*u*u*(1-u)
    const headPose=locks?head70(A,B,u,turn,pitch,p.open,breath,keys,index):null
    for(let row=0;row<R;row++){
      const y=row*S,head=ease(clamp((313-y)/20)),headCenter=ease(clamp((y-6)/191))
      const lower=ease(clamp((y-240)/55)),under=ease(clamp((317-y)/28))
      const dy=(3+14*headCenter-5*lower)*head*pitch
      const chest=breath*ease(clamp((445-y)/90))
      for(let col=0;col<C;col++){
        const x=col*S,i=row*C+col
        const side=ease(clamp((Math.abs(x-210)-67)/77)),lock=side*head*ease(clamp((y-68)/177))
        const jaw=clamp(1-Math.abs(x-chin)/83)*lower*under
        const fringe=ease(clamp((188-y)/60))*(1-side)*ease(clamp((y-18)/128))
        const point=headPose&&headPose.point(x,y)
        const px=point?point.x:x-2*turn*head+hair*(lock+.13*fringe)+pitch*turn*head*(y-181)*.025
        const sy=point?point.y:y+dy*(1-.25*side)+chest-tip*(lock+.12*fringe)-p.open*4*jaw
        const qx=clamp(px/4,0,C-1.0001),qy=clamp(sy/4,0,R-1.0001),qj=2*((qx|0)+C*(qy|0))
        const xx=qx%1,yy=qy%1
        function interp(buf,k){
          const nn=qj+k,mm=nn+2*C
          return mix(mix(buf[nn],buf[nn+2],xx),mix(buf[mm],buf[mm+2],xx),yy)
        }
        const fx=mix(interp(x0,0),interp(x1,0),f),fy=mix(interp(x0,1),interp(x1,1),f)
        const j=i*4
        // 共有する原稿の左右で速度をそろえる。
        let ox=0,oy=0
        if(before){
          const k=2*(clamp(Math.round((sy-u*fy)/4),0,R-1)*C+clamp(Math.round((px-u*fx)/4),0,C-1))
          ox+=(fx-before[k])*du0;oy+=(fy-before[k+1])*du0
        }
        if(after){
          const k=2*(clamp(Math.round((sy+(1-u)*fy)/4),0,R-1)*C+clamp(Math.round((px+(1-u)*fx)/4),0,C-1))
          ox+=(fx-after[k])*du1;oy+=(fy-after[k+1])*du1
        }
        uv[j]=px-u*fx+ox;uv[j+1]=sy-u*fy+oy
        uv[j+2]=px+(1-u)*fx+ox;uv[j+3]=sy+(1-u)*fy+oy
      }
    }
    if(locks){
      const dynamic=p.strandPhysics!==false&&!p.wind
      if(p.sway)chains.advance(yaw,pitch*15+(jumping?p.lift*.65:0),p.dt,p.hairSoft,p.hairDamp)
      else chains.reset(yaw,pitch*15)
      if(dynamic&&chains.active)fieldHair.update(p.sway)
      locks.pose(yaw,pitch,dynamic?0:hair,dynamic?0:tip,breath,headPose,dynamic&&chains.active?fieldHair:null,dynamic,dynamic,dynamic&&p.earFollow!==false,!!p.oldNod)
    }
    const outline=locks?jaw70(index,u,headPose,turn,pitch):null
    p.splitEyes=!!eyeRig&&!p.sourceEyes&&!p.bust
    const eyeFrame=p.splitEyes?eyeRig.project(uv,index,u,p):null
    const paintPose=p.splitEyes?{...p,gaze:0}:p
    render(parts[index](paintPose),u?parts[index+1](paintPose):null,ease(u),index,extend,breath,outline,eyeFrame,form)
    const c=canvas.getContext('2d')
    if(canvas.width!==480)canvas.width=480
    if(canvas.height!==640)canvas.height=640
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,480,640)
    const amount=clamp((p.zoom-.55)/.45)
    const scale=extend?(p.zoom<.55?.63+.206*ease(p.zoom/.55):.836+.808*ease(amount)):(p.zoom<.55?1.13+.319*ease(p.zoom/.55):1.449+.91*ease(amount))
    // 上向きでは頭頂側の余白が少ないため、踏み切り前に重心を少し下げる。
    const jumpY=jumping?p.dip-p.lift+Math.max(0,p.pitch/15)*p.lift*.49:0
    const center=p.fixedFrame?216:216+turn*41*ease(amount),top=extend?12-24*ease(amount)+jumpY:Math.max(641-H*scale,5-129*ease(amount))
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high'
    if(extend){
      const ratio=scale/1.45,at=top+(311-shorten-breath)*scale
      const strength=Number.isFinite(p.bodyFollow)?clamp(p.bodyFollow):.8
      const chestGain=Number.isFinite(p.chestGain)?clamp(p.chestGain,0,1.5):1
      const joint=torso.pose(turn,pitch,strength,p.sway,breath,p.dt,form,jumping?p.bounce:0,jumpY,chestGain)
      const X=240-(center-212)*scale
      torso.paint(c,X,at-1.5,ratio,joint,baseNeck[index],baseNeck[index+1],ease(u),form,!!p.tie)
      const h=316-breath
      c.drawImage(layer,0,0,W,h,240-center*scale+joint[0]*ratio,top+joint[1]*ratio,W*scale,h*scale)
    }else{
      if(torso)torso.reset()
      c.drawImage(layer,240-center*scale,top,W*scale,H*scale)
    }
  }
  return {name:data.name,info:(suit?'シラモ S26。女性化100％で胸の揺れに対応。ジャンプや振り向きで確認できます。前髪・横髪・後ろ髪を11本のガイドで制御。「原画の目を使う」で見比べられます。':'5方向のバストアップ原稿。')+'表情、髪の揺れ、口形、首の上下に対応。',maxYaw:45,maxPitch:15,
    savedForm:data.style25,saveForm:settings=>new Blob([JSON.stringify({...data,style25:settings})],{type:'application/json'}),
    hasHairComparison:!!oldImages,hasSuit:!!suit,hasStrands:!!chains,strandTips:()=>chains.tips([3,1,10]),chestActive:()=>!!torso?.swing.active,strandsActive:()=>!!chains?.active,parts:keys.reduce((s,v)=>s+v.parts,0),blob:new Blob([JSON.stringify(data)],{type:'application/json'}),
    draw,dispose(){disposed=true;eyeRig?.dispose();torso?.dispose();fields.clear();normal.parts.length=0;previous=null;oldImages=null;layer.width=layer.height=0}}
}
if(typeof window!=='undefined')globalThis.Portrait55={
  async open(file){
    const data=await Profile55.read(file,portraitDefault55)
    const images=await Promise.all(data.views.map(v=>Profile55.image(v.png)))
    const body=data.costume==='s01-blue'?await new Promise((resolve,reject)=>{
      const img=new Image()
      img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('衣装を開けません。'))
      img.src='data:image/png;base64,'+suitPNG55
    }):null
    const sides=body?await new Promise((resolve,reject)=>{
      const img=new Image()
      img.onload=()=>resolve(img)
      img.onerror=()=>reject(new Error('左右の衣装を開けません。'))
      img.src='data:image/png;base64,'+sides70
    }):null
    const oldImages=!file&&body?await Promise.all(hairOriginal19.map(v=>Profile55.image(v))):null
    const formal=body?await new Promise((resolve,reject)=>{
      const img=new Image()
      img.onload=()=>resolve(img)
      img.onerror=()=>reject(new Error('ネクタイの衣装を開けません。'))
      img.src='data:image/png;base64,'+formalPNG25
    }):null
    return portrait55(data,images,body,sides,oldImages,formal)
  }
}
