// S26　左右45度から切り出す耳・後ろ髪と、全角度共通の前髪。髪の原稿は角度で交換しない。
// 断面ごとに5方向の目標座標。額へ落ちる房では奥側の間隔を詰め、後ろ髪は逆に送る。
function hair70(views,keys,pixel,previous=false){
 const W=432,H=438
 const clamp=(x,l=0,h=1)=>Math.min(h,Math.max(l,x)),mix=(a,b,t)=>a+(b-a)*t
 const sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
 const slope=(l,r)=>l*r>0?2*l*r/(l+r):0
 function curve(a,b,c,d,t){
   const delta=c-b,m=slope(b-a,delta),n=slope(delta,d-c)
   return b+t*(delta+(1-t)*((1-t)*(m-delta)-t*(n-delta)))
 }
 function yawKey(arr,phase){
   const k=Math.min(3,Math.floor(phase))
   return curve(arr[k-1]??2*arr[0]-arr[1],arr[k],arr[k+1],arr[k+2]??2*arr[4]-arr[3],phase-k)
 }
 // 左縁、こめかみ、目尻、細い房、中央の房、分け目、目尻、こめかみ、右縁
 const paths=[
 [0,[33,88,115,145,171,201,228,280,351],[39,92,122,151,181,210,236,289,356],[48,101,133,165,195,225,250,300,367],[53,108,142,176,205,235,260,308,373],[58,114,149,183,214,243,267,314,377]],
 [46,[45,96,118,140,158,177,205,269,367],[47,100,124,147,168,193,220,274,367],[50,111,140,167,192,223,245,280,365],[49,118,152,181,207,236,257,288,365],[47,116,158,191,223,251,270,295,369]],
 [80,[46,79,102,123,150,174,224,298,365],[47,89,110,131,163,198,245,302,362],[50,110,142,173,205,242,270,302,360],[45,111,158,197,232,262,287,309,361],[42,114,173,218,254,282,305,326,367]],
 [105,[44,70,87,107,136,171,229,301,364],[45,76,98,120,157,195,250,308,363],[51,106,141,176,213,248,284,315,359],[46,105,162,203,240,274,301,324,360],[42,112,176,231,270,297,320,339,366]],
 [139,[39,65,87,101,127,165,224,286,360],[43,74,97,115,143,194,246,302,358],[50,102,139,174,207,249,285,320,357],[45,119,166,204,238,274,303,326,361],[42,132,192,231,265,303,323,341,362]],
 [190,[33,63,97,106,117,150,216,265,361],[42,74,103,119,144,176,247,290,359],[52,107,139,171,195,228,294,323,357],[42,128,162,199,221,251,307,331,359],[40,157,196,232,261,285,320,341,365]],
 [215,[33,65,99,107,115,154,208,258,361],[42,78,108,122,143,181,243,288,359],[52,111,141,171,194,229,286,322,357],[42,134,167,200,222,255,301,329,359],[40,161,201,233,262,292,315,340,365]],
 [245,[34,69,103,114,128,149,192,238,355],[41,89,117,130,145,172,222,266,359],[52,129,156,177,199,226,272,309,357],[41,150,183,210,230,251,294,316,358],[40,181,214,238,256,274,313,333,365]],
 [269,[37,81,107,119,131,148,177,217,354],[41,96,124,139,153,169,207,247,359],[52,153,172,189,205,224,263,291,357],[41,176,201,216,231,252,287,309,358],[40,198,226,242,259,273,306,326,365]]
 ]
 // y単位の補間。各列は連続曲線。先端に近いほど中心の制御点と角速度が異なる。
 const byY=(rows,y,out)=>{
   let k=0
   while(k<rows.length-2&&y>rows[k+1][0])k++
   const a=rows[k-1],b=rows[k],c=rows[k+1],d=rows[k+2],span=c[0]-b[0],t=clamp((y-b[0])/span)
   for(let j=1;j<b.length;j++){
     const delta=c[j]-b[j]
     const m=a?slope((b[j]-a[j])*span/(b[0]-a[0]),delta):delta
     const n=d?slope(delta,(d[j]-c[j])*span/(d[0]-c[0])):delta
     out[j-1]=b[j]+t*(delta+(1-t)*((1-t)*(m-delta)-t*(n-delta)))
   }
   return out
 }
 const at=(rows,y)=>byY(rows,y,[])
 const reference=paths.map(r=>[r[0],...r[3]])
 const xBase=new Float32Array(9),xLive=new Float32Array(9)
 // 原稿から顔・耳を抜く。髪と瞳は同じ青なので顔の開口部と生え際を明示する。
 const outerEdges=[[0,0,430],[83,51,364],[100,69,347],[110,76,338],[124,83,329],[142,96,320],[165,105,319],[191,109,320],[207,111.5,318],[222,117.5,313],[235,125,307],[244,133,300],[251,142,293],[256,151,282],[258.2,161,275],[262,180,264]]
 const matte=document.createElement('canvas');matte.width=W;matte.height=H
 const pen=matte.getContext('2d')
 pen.beginPath()
 pen.moveTo(171,260.2)
 const q=(a,b,c,d)=>pen.quadraticCurveTo(a,b,c,d),l=(a,b)=>pen.lineTo(a,b)
 q(158,257,147,231);q(156,241,165,244);q(149,234,144,217)
 l(150,221);q(141,211,138,187)
 q(163,170,180,137);q(178,157,169.5,178.3);q(178,173,189,141)
 q(191,165,196.3,178.8);l(192,189);l(200,180);l(192.5,198)
 l(202,185);q(198,194,188.2,202.5);l(201,199);l(192.3,209)
 q(215,201,222.5,191);l(213,204);q(248,171,252,124)
 q(269,155,273.5,157);l(278.3,178);l(278,163)
 q(284,175,294.5,189);q(288,211,279,219);l(286,216)
 q(280,222,272,222);l(286,221);q(280,238,271,245)
 l(284,238);q(277,249,269,248);l(278,250);q(269,263,261,261)
 l(264,280);l(170,280);pen.closePath();pen.fill()
 const aperture=pen.getImageData(0,0,W,H).data
 const shell=views[2].slice()
 for(let y=0;y<H;y++){
   const [l,r]=at(outerEdges,y)
   for(let x=0;x<W;x++){
     const j=(y*W+x)*4
     if(y>261||x<l-14||x>r+14){shell[j+3]=0;continue}
     const feather=1.85+sm((186-y)/50)*5.5
     let coverage=sm((x-l+feather*.5)/feather)*sm((r-x+feather*.5)/feather)
     if(y>112){
       const blue=sm((shell[j+2]-shell[j]+9)/27)
       coverage*=(1-aperture[j+3]/255)*blue
       if(shell[j]<142&&shell[j+2]>shell[j]&&coverage>.05&&coverage<.96){
         shell[j+2]=Math.min(191,shell[j+2]+6)
       }
     }
     shell[j+3]*=coverage
   }
 }
 // 元の横髪の下を埋めるための肌。顔の可動部だけを合成時に参照する。
 const limits=[
 [[92,113,203],[130,94,229],[180,90,238],[219,100,239],[242,104,238],[265,118,222],[288,134,188],[298,144,165]],
 [[92,130,243],[130,108,257],[180,100,274],[219,112,271],[241,117,260],[265,132,237],[288,155,199],[299,166,178]],
 [[92,152,265],[130,127,289],[180,126,302],[219,133,301],[241,144,290],[265,160,273],[288,190,240],[302,210,222]],
 [[92,182,285],[130,154,301],[180,143,313],[219,150,302],[241,163,298],[265,182,280],[288,228,260],[298,250,253]],
 [[92,200,302],[130,185,318],[182,173,326],[218,177,320],[243,181,315],[265,205,300],[288,262,285],[297,273,279]]
 ]
 // 前髪の向こうで眉を途切れさせない。5方向の原画の曲率と濃さに合わせ、
 // 独立した眉を顔に描いてから共通の毛束を重ねる。座標は原稿上のピクセル。
 const eyebrowArcs=[
  [[90,162,99,159,113,162],[151,155,173,150.8,201,153]],
  [[98,162,119,159,139,163],[187,156,205,152.4,236,155]],
  [[138,163,164,158.3,194,162],[238,161,259,157.6,287,162]],
  [[170,155,200,150.6,225,155],[266,153,280,148.7,304,151]],
  [[203,152,237,146.4,260,152],[300,153,311,148.3,325,149]]
 ]
 function browLine(row,x){
   const [l,a,m,b,r,c]=row
   const t=(x-l)/(r-l),w=(m-l)/(r-l)
   return mix(a,c,t)+(b-mix(a,c,w))*t*(1-t)/(w*(1-w))
 }
 function brows(k,out,pose){
   for(const [side,row] of eyebrowArcs[k].entries()){
     const [l,a,m,b,r]=row,w=r-l
     for(let x=l;x<=r;x++){
       const t=side?(x-l)/w:(r-x)/w
       const taper=sm(t/.115)*sm((1-t)/.32)
       const cy=browLine(row,x)-pose.brow*(4.4-2.1*t)-pose.smile*(1.7-1.3*t)
       const radius=(1+.7*Math.sin(Math.PI*(.14+t*.88)))*(.79+.21*sm(w/42))
       for(let y=Math.floor(cy-3);y<=cy+3;y++){
         const p=(y*W+x)*4
         const f=(y-cy)/radius
         const z=taper*sm((1.42-Math.abs(f))*.92)
         const v=f*6+12*t+5*Math.abs(f)
         out[p]=mix(out[p],55+v,z)
         out[p+1]=mix(out[p+1],68+v,z)
         out[p+2]=mix(out[p+2],110+v,z)
       }
     }
   }
 }
 const masks=views.map((image,k)=>{
   const opacity=new Float32Array(W*H),fill=new Float32Array(W*H)
   for(let y=85;y<303;y++){
     const [l,r]=at(limits[k],y)
     for(let x=Math.floor(l)-12;x<=r+12;x++){
       const j=y*W+x,i=j*4
       const red=image[i],green=image[i+1],blue=image[i+2]
       const distance=Math.min(x-l,r-x)
       let isHair=sm((blue-red+14)/26)
       // 瞳・まつ毛の保護範囲を上下で変え、目尻の外に元の青い前髪を残さない。
       const eye=keys[k].eyes.some(([a,b,c,d,w])=>{
         if(x<a-1||x>b+1||y<d-23||y>d+16)return false
         if(k===0&&c===109)return x>=95+(y-190)*.32&&x<=Math.min(116,113+(y-184)*.24)&&y>=179+Math.abs(x-105)*.4
         if(k===1&&c===126&&x>138&&y<192)return false
         if(k===4&&c===309&&x>322-sm((y-179)/17)*5)return false
         if(y>d+1&&blue-red>8&&Math.abs(c-x)>w+4&&(x<a+7||x>b-7))return false
         if(blue-red>25&&Math.abs(c-x)>w+9&&y<d-10)return false
         if(y<d-7&&blue-red>28&&blue>103)return false
         return true
       })
       const brow=keys[k].brows.some(([a,b,c,d,e,f])=>x>=a&&x<=e&&y>=Math.min(b,d,f)-4&&y<=Math.max(b,d,f)+3)
       if(brow&&image[i-5*4*W]>165&&image[i+5*4*W]>165||eye)isHair=0
       else if(y<221&&blue-red>0&&red<130)isHair=1
       if(y>208&&distance<12&&blue-red>-10)isHair=1
       const reveal=sm((y-85)/22)
       const border=sm((distance+1)/2)
       opacity[j]=reveal*(isHair*border+(1-isHair)*sm((distance+4)/4))
       if(isHair&&y>246){
         const a=contour56[k]
         let inside=0
         for(let i=0;i<32;i+=2)if(x>=a[i]&&x<a[i+2]){
           const h=mix(a[i+1],a[i+3],(x-a[i])/(a[i+2]-a[i]))
           inside=sm((h-y+1)/2)
           break
         }
         opacity[j]=mix(opacity[j]*sm((268-y)/22),1,inside)
       }
       if(y>204&&((k===0&&x<112)||(k===4&&x>304))){
         const w=sm((y-204)/11)
         const d=k===0?x-(99+(y-208)*.15):318-(y-211)*.125-x
         opacity[j]*=mix(1,sm((d+.65)/1.5),w)
       }
       if(y>228&&((k<2&&x>173+k*20)||(k>2&&x<210+(k-3)*23))){
         const line=contour56[k]
         for(let h=0;h<line.length-2;h+=2){
           if(line[h]>x||line[h+2]<=x)continue
           const yJaw=mix(line[h+1],line[h+3],(x-line[h])/(line[h+2]-line[h]))
           const side=k<2?x-(173+k*20):210+(k-3)*23-x
           const repair=sm(side/14)*sm((y-228)/12)
           const edge=sm((yJaw+.8-y)/1.7)
           opacity[j]=mix(opacity[j],edge,repair)
           isHair=Math.max(isHair,repair*sm((y-yJaw+15)/11))
           if(edge>0&&x>l-5&&x<r+5&&red<160&&y>237)isHair=Math.max(isHair,repair)
           break
         }
       }
       fill[j]=isHair
     }
   }
   // 古い毛先の影や細い縁も肌に戻す。まつ毛と眉の移動範囲は保護する。
   const erase=fill.slice()
   const [fringeX,fringeY]=[[111,208],[138,210],[192,209],[221,204],[259,202]][k]
   for(let y=126;y<264;y++)for(let x=77;x<=333;x++){
     const j=y*W+x,i=j*4
     if(!opacity[j]||fill[j]>.99)continue
     // 目頭側の前髪の影も、動く前髪と同時に移動できるように下地から外す。
     const dx=x-fringeX,dy=y-fringeY+.58*dx
     if(dx>=1&&dx<39&&dy<8&&dy>-11&&x<keys[k].eyes[1][0]-3&&
        x>keys[k].eyes[0][2]+keys[k].eyes[0][4]*.77&&y>=keys[k].eyes[0][3]-3){
       erase[j]=Math.max(erase[j],sm((242-image[i])/28))
     }
     if(keys[k].eyes.some(([l,r,c,d,w])=>x>=l&&x<=r&&y>=d-20&&y<=d+14))continue
     if(keys[k].brows.some(([a,b,c,d,e,f])=>x>=a&&x<=e&&y>=Math.min(b,d,f)-5&&y<=Math.max(b,d,f)+4))continue
     const t=Math.max(fill[j-2],fill[j+2],fill[j-2*W],fill[j+2*W],fill[j+W+1],fill[j-W-1],fill[j-W+1],fill[j+W-1])
     const nearEdge=y>211&&(k<2?x<keys[k].nose[0]-5:k>2?x>keys[k].nose[0]+4:false)
     if(!nearEdge)erase[j]=Math.max(fill[j],t*sm((227-image[i])/42))
   }
   // 額の旧前髪の縁が細い線になって残るので、眉とまつ毛を避けて陰影を延長する。
   for(let y=104;y<179;y++)for(let x=81;x<338;x++){
     const j=y*W+x,i=j*4
     if(!opacity[j]||erase[j]>=.995)continue
     const b=keys[k].brows.some(([l,a,m,b,r,c])=>x>=l-1&&x<=r+1&&y>=Math.min(a,b,c)-5&&y<=Math.max(a,b,c)+5&&image[i-W*20]>160&&image[i+W*20]>160)
     if(b)continue
     const side=x<(keys[k].eyes[0][2]+keys[k].eyes[1][2])*.5?0:1
     const [l,r,c,d,w]=keys[k].eyes[side]
     const upper=d-24+4*sm((Math.abs(x-c)-w)/14)
     const room=sm((upper+4-y)/7)
     if(room<=0)continue
     const near=Math.max(fill[j-2],fill[j+2],fill[j-W*3],fill[j+W*3],fill[j-3],fill[j+3])
     const edge=sm((231-image[i])/35)
     erase[j]=Math.max(erase[j],room*near*edge)
   }
   // 原稿の横髪の影を、頭を振って髪が離れた位置に残さない。
   for(let y=204;y<273;y++)for(let x=84;x<330;x++){
     const j=y*W+x,i=j*4
     if(!opacity[j]||erase[j]>.99)continue
     const eye=keys[k].eyes
     const a=x<(eye[0][2]+eye[1][2])*.5?0:1
     const [l,r,c,d,w]=eye[a]
     const outer=sm(((x-c)*(a?1:-1)+18)/20)
     if(!outer)continue
     const adjacent=Math.max(fill[j-3],fill[j+3],fill[j-5],fill[j+5],fill[j-4*W],fill[j+4*W])
     const area=sm((y-d-15)/9)*sm((270-y)/22)*outer
     const edge=sm((246-image[i])/38)
     erase[j]=Math.max(erase[j],area*adjacent*edge)
   }
   // ほほに重なっていた房の内側は、透過前の色をそのまま残さない。
   if(k!==2){
     const direction=k<2?1:-1
     for(let y=201;y<=278;y++)for(let x=90;x<333;x++){
       const j=y*W+x
       const [mx,my,mw]=keys[k].mouth
       const c=keys[k].nose[0]
       const guard=sm((direction*(x-mx)-mw*.59+.011*(y-my)**2)/29)
       const shade=guard*sm((direction*(x-c)-38)/19)*sm((y-205)/23)*sm((281-y)/17)
       erase[j]=Math.max(erase[j],shade)
     }
   }
   // 耳前の房の下に残る原画の毛先。上まつ毛の外角から下まぶたに沿って肌に戻す。
   if(k<2){
     const base=k?222:188
     for(let y=186;y<239;y++)for(let x=base-9;x<base+57;x++){
       const p=y*W+x
       const d=x-base
       const mask=sm((d+6)/12)*sm((y-Math.max(188,202+3*k-.55*d))/3.5)
       erase[p]=Math.max(erase[p],mask)
     }
   }
   // 目尻の上の肌に元の前髪の断片を残さない。まつ毛は動かす範囲の外。
   if(k===0){
     for(let y=146;y<=194;y++)for(let x=188;x<=222;x++){
       const j=y*W+x
       const upper=sm((x-191)/5)*sm((174.6+.49*(x-198)-y)/3)*sm((y-147)/6)
       erase[j]=Math.max(erase[j],upper,sm((x-211)/3)*sm((y-180)/4))
     }
   }
   // 専用の瞼を使うときに原画のまつ毛、眉、青い前髪の暗い輪郭を残さない。
   const clean=erase.slice()
   for(const [l,r,c,d] of keys[k].eyes){
     for(let y=d-51;y<=d+39;y++)for(let x=l-12;x<=r+12;x++){
       const j=y*W+x,p=j*4
       if(!opacity[j])continue
       const area=sm((x-l+12)/6)*sm((r+12-x)/6)*sm((d+39-y)/11)*sm((y-d+51)/6)
       const blink=sm((d+18-y)/5)*sm((x-l+3)/3)*sm((r+3-x)/3)
       const mark=Math.max(sm((224-image[p])/44),sm((image[p+2]-image[p]+22)/18))
       clean[j]=Math.max(clean[j],area*mark*(1-blink)*sm((y-d+23)/7))
     }
   }
   const moving=new Float32Array(W*H)
   for(const [n,row] of eyebrowArcs[k].entries()){
     const [l,r,c,d]=keys[k].eyes[n]
     for(let x=Math.max(0,l-6);x<=r+8;x++)for(let y=d-55;y<=d+17;y++){
       const j=y*W+x,p=4*j
       if(!opacity[j])continue
       const dy=y-browLine(row,x)
       const near=sm((10-Math.abs(dy))/3)*sm((d-y-20)/5)
       const fleck=sm((222-image[p])/30)
       clean[j]=Math.max(clean[j],near*fleck)
       // 目頭、目尻の外に残る細い旧前髪を肌になじませる。
       const u=n?x-r:l-x
       const v=n?l-x:x-r
       const edge=Math.max(sm((u+2.8*sm((y-d+6)/6))/2.1),sm((v+1.12)/2))
       clean[j]=Math.max(clean[j],edge*sm((y-d+28)/6)*fleck)
       moving[j]=sm((x-l+1)/4)*sm((r-x+1)/4)*sm((y-d+23)/5)*sm((d+12-y)/7)
     }
   }
   // 前髪の裏で離れた毛先の画素だけを塗り足す。瞼の縁の傾きから保護範囲を取る。
   for(let y=137;y<217;y++)for(let x=85;x<333;x++){
     const j=y*W+x,p=j*4
     if(!opacity[j])continue
     const blue=image[p+2]-image[p]
     let wipe=0
     if(k===1){
       if(x<154){
         const edge=171.2+.017*(x-122)**2
         wipe=Math.max(sm((edge-y)/4),sm((176.8-y)/2)*sm((5-Math.abs(x-120))/2),
           sm((x-139.5)/2.6)*sm((201-y)/5)*sm((193+.48*(x-143)-y)/3))
       }else if(x>223)wipe=sm((170.5+.69*(x-229)-y)/3)
     }
     if(k===0&&x>170)wipe=sm((x-189)/5)*sm((177+.58*(x-197)-y)/2.7)
     if(k===0&&x<126)wipe=sm((179.5+.35*(x-109)-y)/4)*sm((x-100)/5)
     if(k===2&&x>157&&x<192)wipe=sm((174+.01*(x-171)**2-y)/3)
     if(k>=3&&x<264)wipe=sm((keys[k].eyes[0][3]-22+.013*(x-keys[k].eyes[0][2])**2-y)/3)
     const mark=Math.max(k===1&&x>140&&x<151?.95:0,sm((229-image[p])/42),sm((blue+11)/21))
     clean[j]=Math.max(clean[j],wipe*mark)
     moving[j]*=1-wipe
   }
   return {opacity,fill:erase,clean,moving}
 })
 const skinCache=views.map(()=>({src:null,dst:new Uint8ClampedArray(W*H*4)}))
 function skin(k,src,split){
   const entry=skinCache[k]
   if(entry.src===src&&entry.split===!!split)return entry.dst
   entry.split=!!split
   const {opacity,moving}=masks[k],fill=split?masks[k].clean:masks[k].fill,out=entry.dst
   out.set(src)
   for(let j=0;j<303*W;j++){
     const p=4*j,a=opacity[j]
       let z=fill[j]
       if(split&&z&&src[p]<125&&src[p+2]-src[p]<22&&j>=W*164&&j<W*207&&src[p+1]<92&&src[p+2]<105){
         const lift=sm((split.blink+.25*split.smile)/.18)
         z*=1-lift*moving[j]
       }
     out[p+3]*=a
     if(z>0&&a>0){
       const shade=sm(((j/W|0)-130)/86)
       const contour=sm(((j/W|0)-239)/14)*(.84+.16*a)
       out[p]=mix(src[p],227+15*shade-11*contour,z)
       out[p+1]=mix(src[p+1],193+22*shade-18*contour,z)
       out[p+2]=mix(src[p+2],184+23*shade-15*contour,z)
     }
   }
   if(split)brows(k,out,split)
   entry.src=src
   return out
 }
 // 前髪を半透明の縁まで含めて事前に3倍に再標本化。
 // サブピクセル移動のたびに正面だけ細線が強調されないようにする。
 const stride=W*3,depth=272
 function detail(){
   const buf=new Float32Array(stride*depth*4),out=new Uint8ClampedArray(stride*depth*3*4)
   function pass(src,dst,step,count,lines,s1,s2){
     for(let j=0;j<lines;j++){
       let a=j*s1,b=j*s2
       for(let k=0;k<count;k++,a+=step,b+=step*3){
         const left=k?a-step:a,right=k<count-1?a+step:a,far=k<count-2?a+step*2:right
         for(let h=0;h<4;h++){
           const A=src[left+h],B=src[a+h],C=src[right+h],D=src[far+h]
           dst[b+h]=.956*B+.022*(A+C)
           dst[b+step+h]=(-2*A+21*B+9*C-D)/27
           dst[b+step*2+h]=(-A+9*B+21*C-2*D)/27
         }
       }
     }
   }
   for(let j=0;j<depth*W*4;j+=4)for(let h=0;h<3;h++)shell[j+h]*=shell[j+3]/255
   pass(shell,buf,4,W,depth,W*4,stride*4)
   pass(buf,out,4*stride,depth,stride,4,4)
   return out
 }
 const detailMap=detail()
 const rearL=views[4].slice(),rearR=views[0].slice()
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const k=(y*W+x)*4
   const top=sm((y-83)/13),end=sm((294-y)/12)
   const l=sm((186-x)/6)*top*end
   const r=sm((x-238)/6)*top*end
   rearL[k+3]*=l*(y>246&&x>161?sm((rearL[k+2]-rearL[k]+8)/28):1)
   rearR[k+3]*=r*(1-sm((y-238)/10)*sm((268-x)/11)*(1-sm((rearR[k+2]-rearR[k]+8)/28)))
   // 耳の下の影。頬と首を別々に移動したときに現れるすき間を覆う。
   if(y>=218&&y<275&&x>222&&x<274){
     const shade=sm((x-222)/11)*sm((274-x)/9)*sm((y-218)/6)*sm((275-y)/19)
     const a=rearR[k+3]/255,b=shade*(1-a)
     if(b>0){
       for(let h=0;h<3;h++)rearR[k+h]=(a*rearR[k+h]+[31,41,78][h]*b)/(a+b)
       rearR[k+3]=(a+b)*255
     }
   }
 }
 // 左右の後ろ髪は左右45度の原稿だけを使用。正面の外はねは重ねない。
 // 画面左の房の内側に残った透過領域を、房の輪郭と隣の青で補う。
 const wisp=[[165,52,60],[170,59,63],[176,57,64],[187,54,66],[195,54,68],[203,56,66],[209,60,64],[213,60,62]]
 // 旧版の輪の付け根だけに必要な補正。整理した輪郭には足さない。
 if(previous)for(let y=167;y<214;y++){
   const [l,r]=at(wisp,y),phase=sm((y-167)/12)*sm((214-y)/10)
   for(let x=50;x<r+4;x++){
     const k=4*(y*W+x),inside=sm((x-l+.6)/1.55)
     const q=phase*sm((r+4-x)/4)
     const src=4*(y*W+Math.round(r+4))
     const a=rearL[k+3]
     const f=q*sm((241-a)/112)
     for(let h=0;h<3;h++)rearL[k+h]=mix(rearL[k+h],rearL[src+h]+[14,21,36][h]*(1-sm((x-l)/8)),f)
     rearL[k+3]=mix(a,255*inside,q)
   }
 }
 // 透明の余白には薄い色を残さず、元の輪郭の1px前後はアンチエイリアスを維持。
 for(const buf of [rearL,rearR]){
   for(let y=109;y<289;y++)for(let x=30;x<393;x++){
     const n=4*(y*W+x)+3
     const a=buf[n]/255
     if(a>0&&a<1)buf[n]=255*mix(a,sm((a-.08)/.81),.78)
   }
 }
 const bg=new Float32Array(4)
 let state
 // 上部の輪郭を前髪の先と独立させる。下・水平・上の順。各行は本人の右、正面、左。
 // 最初の3点は頭頂・分け目・光沢での経度方向の移動量。単位は原稿のpx。
 // 続く10点は頭上の輪郭の持ち上げ量。横位置68から32px間隔、両端固定。
 // 最後の2点は顔が向く側の房に残す幅。正面で左右ともゼロ。
 const dome=new Float32Array(W)
 const lift=new Float32Array(W),front=new Float32Array(W)
 const nine=[
 [[-32,-39,-52,0,5,6,2,1,9,14,16,11,0,6,0],[0,0,0,0,3,3,1,0.2,0.4,1,3,3,0,0,0],[34,38,49,0,11,10,11,8,1,1.2,5.5,4,0,0,8.5]],
 [[-26,-34,-45,0,2,3,0,0,4,8,9,6,0,3,0],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],[25,31,43,0,6,6,6,4,0,0.8,2,2,0,0,4]],
 [[-10,-17,-30,0,0,2,1,1,1,2,3,2,0,1,0],[0,0,0,0,1,1,0,0.7,1.2,0.7,0,0,0,0,0],[9,18,30,0,2,2,2,1,1.6,0.6,1,0,0,0,1]]
 ]
 function cubic3(a,b,c,t){
   return t<0?curve(2*a-b,a,b,c,t+1):curve(a,b,c,2*c-b,t)
 }
 function crownPose(turn,pitch,spin){
   const rows=nine.map(([a,b,c])=>b.map((v,i)=>cubic3(a[i],v,c[i],i<3?spin:turn)))
   const k=rows[1].map((v,i)=>cubic3(rows[0][i],v,rows[2][i],pitch))
   const samples=k.slice(3,13).map((d,i)=>[68+32*i,d])
   const out=[]
   for(let x=68;x<=356;x++){
     const w=sm(-pitch)*sm(Math.abs(turn)*1.14)
     dome[x]=w*(turn>=0?5.85*sm(1-Math.abs(x-212)/63):3.9*sm(1-Math.abs(x-181)/57))
     lift[x]=byY(samples,x,out)[0]
     const r=Math.abs(x-212)
     front[x]=(x<212?k[13]:-k[14])*sm((r-33)/55)*sm((144-r)/37)
   }
   return [[16,k[0]],[46,k[1]],[94,k[2]]]
 }
  // 水平時の原画座標を2px刻みで記録。画像を描き直したり、物理の時間を進めたりしない。
 // 上下に動かしている間は同じ左右角の表を使う。
 const atlas=new Float32Array(217*166*2)
 let storedYaw=NaN,restX,restY
 function neutral(yaw){
   if(storedYaw===yaw)return
   const z=2+yaw/22.5,k=Math.min(3,Math.floor(z))
   const h=head70(keys[k],keys[k+1],z-k,yaw/45,0,0,0,keys,k)
   pose(yaw,0,0,0,0,h,null,true,true,false)
   restX=state.ax;restY=state.ay
   for(let j=0;j<166;j++){
     scan(j*2)
     const offset=j*4
     baseRows[offset]=innerL;baseRows[offset+1]=activeL;baseRows[offset+2]=innerR;baseRows[offset+3]=activeR
     for(let i=0;i<217;i++){
       const k=(j*217+i)*2
       atlas[k]=line[Math.min(431,i*2)]
       atlas[k+1]=vert[Math.min(431,i*2)]
     }
   }
   storedYaw=yaw
 }
 function turnCrown(y){
   const {ax,ay,breath,pitch,capWeight}=state
   // 耳上の根元までに回転を解く。生え際より下はS19の短い束に任せる。
   const angle=0.145*pitch*sm((177-y-breath)/64)
   // 頭頂の細い跳ね毛を画面上端に触れさせない。
   const margin=3*sm(pitch)*sm((35-y-breath)/28)
   const co=Math.cos(angle),si=Math.sin(angle),dy=y-ay
   for(let x=85;x<387;x++){
     const dx=x-ax
     const u=(restX+dx*co+dy*si)*.5
     const v=(restY+dy*co-dx*si-margin)*.5
     const a=u|0,b=clamp(v|0,0,106),k=(217*b+a)*2,l=k+434,s=u-a,t=v-b
     const rx=mix(mix(atlas[k],atlas[k+2],s),mix(atlas[l],atlas[l+2],s),t)
     const ry=mix(mix(atlas[k+1],atlas[k+3],s),mix(atlas[l+1],atlas[l+3],s),t)
     const w=capWeight*sm((x-85)/99)*sm((387-x)/86)*sm((174-y-breath)/39)
     line[x]=mix(line[x],rx,w)
     vert[x]=mix(vert[x],ry,w)
   }
 }
 // 同じ左右角の水平姿勢を基準に、画面で見える毛束の長さを保つ。
 // 前髪と後ろ髪は頭の回転量に応じて奥行き別の角度を使い、原画から一度だけ色を引く。
 const baseRows=new Float32Array(166*4)
 const restU=new Float32Array(W),restV=new Float32Array(W)
 function nodRow(y){
   const {breath,pitch,turn,nod,angle,fallY,field}=state
   const dy=y+breath-174-fallY
   const backDY=y+breath-184-state.backY
   const co=Math.cos(angle),si=Math.sin(angle)
   const pad=sm(pitch)*sm((75-y-breath)/64)*(3.9+5.3*(1-Math.abs(turn))-2*sm(-turn))
   for(let x=0;x<W;x++){
     const dx=x-212
     let rx=212+co*dx+si*dy,ry=174+co*dy-si*dx-pad
     restU[x]=212+state.backC*dx+state.backS*backDY
     restV[x]=184+state.backC*backDY-state.backS*dx
     // 奥側はこめかみを支点に自重で戻す。毛先を直接上下にずらさない。
     const farSide=state.sign*(rx-212)
     if(farSide>44&&ry>172){
       const a=sm((farSide-44)/49)*sm((ry-172)/65)
       const u=rx-state.farX,v=ry-162
       rx+=a*(state.relC*u+state.relS*v)
       ry+=a*(state.relC*v-state.relS*u)
     }
     // 手前のもみあげは耳の前に固定し、上端から光沢へ回転を逃がす。
     if(turn<0&&rx>150){
       const h=sm((ry-150)/53)
       const a=state.fixed*sm((rx-restX+state.pinWidth+(74-state.pinWidth)*h)/(23+4*h))
       if(a){
         const c=state.pinC,s=state.pinS
         const u=x-state.ax,v=y-state.ay
         rx=mix(rx,restX+c*u+s*v,a*sm((ry-112)/63))
         ry=mix(ry,restY+c*v-s*u,a*sm((ry-16)/51))
       }
     }
     if(y>295)continue
     const u=clamp(rx*.5,0,215.99),v=ry*.5
     const i=u|0,j=clamp(v|0,0,163),k=(j*217+i)*2,l=k+434,s=u-i,t=v-j
     let a=mix(mix(atlas[k],atlas[k+2],s),mix(atlas[l],atlas[l+2],s),t)
     let b=mix(mix(atlas[k+1],atlas[k+3],s),mix(atlas[l+1],atlas[l+3],s),t)
     if(field&&b>68){
       const d=field.sample(field.front,a,b)
       const keep=state.fixed*sm((b-91)/83)*sm((300-b)/36)*sm((a-230)/36)*sm((405-a)/90)
       a+=(1-keep)*d[0];b+=(1-keep)*d[1]
     }
     if(nod===1){line[x]=a;vert[x]=b}
     else{line[x]=mix(line[x],a,nod);vert[x]=mix(vert[x],b,nod)}
   }
 }
 let rearU,rearV,trimX,trimY
 function readRear(x,left,dynamic){
   const u=left?(x<131+innerL?36+(x-activeL)*b0:131+(x-131-innerL)*1.05)
               :(x>290+innerR?365+(x-activeR)*b1:290+(x-290-innerR)*1.07)
   const ear=left&&dynamic?state.earLift*sm((u-70)/46)*sm((by-129)/51)*sm((282-by)/44):0
   const v=left?by:crownBack(x)
   trimX=u;trimY=v
   rearU=u-5.4*ear;rearV=v+8.3*ear
   if(state.nod){
     const rx=restU[x],ry=restV[x],k=clamp(Math.floor(ry*.5),0,164),f=ry*.5-k
     const a=4*k+(left?0:2)
     const inner=mix(baseRows[a],baseRows[a+4],f),outer=mix(baseRows[a+1],baseRows[a+5],f)
     const sx=left?(rx<131+inner?36+(rx-outer)*95/(131+inner-outer):131+(rx-131-inner)*1.05)
                  :(rx>290+inner?365+(rx-outer)*75/(outer-290-inner):290+(rx-290-inner)*1.07)
     const sy=left?ry:ry+5.65*state.capWeight*sm((rx-240)/65)*sm((126-ry)/55)
     trimX=mix(u,sx,state.nod);trimY=mix(v,sy,state.nod)
     rearU=mix(rearU,sx,state.nod);rearV=mix(rearV,sy,state.nod)
   }
   if(dynamic&&state.field){
     const d=state.field.sample(left?state.field.left:state.field.right,rearU,rearV)
     rearU+=d[0];rearV+=d[1]
   }
 }
 function pose(yaw,pitch,lag,fall,breath,head,field=null,follow=false,stable=false,crown=false,oldNod=false){
   const capWeight=crown&&stable?sm((-yaw-9)/33):0
   const nod=crown&&stable&&!previous&&!oldNod?sm((Math.abs(yaw)-1)/17)*sm(Math.abs(pitch)*16):0
   if(capWeight||nod)neutral(yaw)
   const phase=(yaw+45)/22.5,turn=yaw/45
   const rows=paths.map(r=>[r[0],...r[1].map((_,j)=>yawKey(r.slice(1).map(a=>a[j]),phase))])
   const tilt=Math.max(0,pitch)
   const shiftL=yawKey([-11,-21,-27,-12,6],phase)+tilt*yawKey([21,22,9,1,1],phase)
   const rimR=yawKey([2,19,31,18,11],phase)
   const shiftR=rimR-tilt*yawKey([0,1,9,22,21],phase)
   // 耳の回転軸に対して前髪は手前、後頭部は後ろへ。分け目からもみあげまでを連動する。
   const drop=(6.35-2.35*pitch)*pitch
   const bend=head.sn*head.yawSin,up=Math.max(0,pitch)
   const spin=yawKey([-1,-.70,0,.54,1],phase)
   // 顔の原画で変わる中点の差を、前髪には滑らかな角度曲線として渡す。
   const offset=yawKey([19.25,15.9375,0,-.0625,-8],phase)
   for(const row of rows){
     const q=sm((row[0]-18)/145)
     for(let i=0;i<9;i++){
       const w=[0,.73,1,1,1,1,1,.7,0][i]
       row[i+1]+=q*w*offset
     }
   }
   // 斜めの房の弧長が伸びた分、縦に送り返す。分け目、左右の巻き毛で効かせ方を変える。
   const sweep=yawKey([5.4,4.6,0,-2.7,-4.5],phase)+up*yawKey([4.7,.75,-2.1,-2.9,-1.65],phase)
   const sideL=yawKey([-4.8,-3.6,0,1.2,-4.2],phase)+up*yawKey([1.05,0,.3,1.1,1.7],phase)
   const sideR=yawKey([7,6,0,-5.5,-6.6],phase)+up*yawKey([4.1,2.1,.5,0,-.55],phase)
   state={capWeight,field,dome,cap:crownPose(turn,pitch,spin),yaw,pitch,lag,fall,breath,rows,shiftL,shiftR,turn,drop,spin,sweep,sideL,sideR,bend,up}
   // 耳前の毛先は頬の投影から離し、こめかみを支点に下へ垂らす。
   const side=sm((-turn-.1)/.83)
   const arc=side*(.017+.18*sm((pitch+.28)/1.28))
   state.earLift=sm((turn-.23)/.72)*sm(pitch)
   state.lockMix=sm((-turn-.145)/.57);state.arc=arc;state.turnSin=Math.sin(arc);state.turnCos=Math.cos(arc)-1
   // 本人の右向きに限定。角度と毛束の物理変位を独立に扱う。
   state.nearEar=follow?sm((-yaw-1)/23):0
   state.tipBlend=follow?sm((-yaw-1)/9):0
   if(follow&&yaw<0)state.lockMix=sm((-yaw-1)/36)
   // 右向きで見える耳前の短い束。耳の奥行きに沿った頭部の移動と、
   // 生え際を軸とする回転だけを使う。周囲の長い毛の慣性は混ぜない。
   state.fixed=stable?sm((38-yaw)/30):0
   if(state.fixed){
     state.tipBlend=sm((34-yaw)/29)
     state.lockMix=sm((34-yaw)/34)
     const near=sm(-turn),far=sm(turn),front=sm((yaw+29)/26)
     const rim=rimR-31
     const parallax=yawKey([-23,-13,0,28,39],phase)
     // 耳が見える側は耳の根元と同じ高さの動き。正面付近は両こめかみの高さに合わせる。
     state.ax=303+rim+parallax+pitch*(-1.5*front-2.5*far)
     state.ay=174-2*near+2*far-breath+pitch*(3.8-6.25*front-2*far)
     // 上向きで最大1.38度、重みでわずかに下へ。回転なので根元からの距離は一定。
     const theta=.017*near-.093*far-.024*sm(pitch)
     state.cs=Math.cos(theta);state.sn=Math.sin(theta)
   }
   // S17の比較表示で使用する慣性。
   let rotation=0
   if(state.nearEar&&field&&!state.fixed){
     const tip=field.sample(field.front,270,253)
     rotation=clamp(tip[0]*0.66/87,-0.048,0.048)
   }
   state.earSin=Math.sin(rotation);state.earCos=Math.cos(rotation)-1
   // 跳ね毛の根元は頭に固定し、先端にだけ前髪の慣性を伝える。
   state.flick=0
   if(field&&!previous){
     const d=field.sample(field.front,194,197)
     state.flick=.031*Math.tanh((d[0]+.7*d[1])*.32)
   }
   state.nod=nod
   state.angle=-turn*pitch*(.113+.017*pitch)
   state.fallY=-pitch*(11.5-7.6*sm(Math.abs(turn))-2.4*sm(-turn))
   state.counter=-.024*sm(pitch)
   state.sign=turn<0?-1:1
   state.farX=212+state.sign*(84+17*Math.abs(turn))
   state.relC=Math.cos(-.69*state.angle)-1;state.relS=Math.sin(-.69*state.angle)
   const back=-turn*pitch*.062
   state.backC=Math.cos(back);state.backS=Math.sin(back)
   state.pinWidth=56+9*sm((turn+1)*2)
   state.pinC=Math.cos(state.counter);state.pinS=Math.sin(state.counter)
   state.backY=pitch*(1.9-1.15*sm(Math.abs(turn)))
   if(nod<1)solveScalp(head,turn)
 }
 let b0,b1,by,activeL,activeR,innerL,innerR,src={},dst={},edgeR,edgeL,hideR,hideL
 const line=new Float32Array(W),vert=new Float32Array(W)
 // S19 顔と同じ頭部座標で分け目・光沢・生え際・こめかみ・房の先を投影する。
 // 原稿u,v / 奥行 / 水平送り / 横の詰まり / 上下の傾き / 回転に対する横移動率 / 補正半径 / 強さ
 const scalp=[
    [223,43, 68,.59,.17,-.15,.54,111,101,.92],
    [216,98, 64,.86,.14,1.5,.70,124,113,.90],
    [252,124,74,.94,.14,2.7,.83,113,109,.95],
    [139,158,55,.75,.11,3.2,.82,105,113,.81],
    [297,158,57,.68,.14,2.8,.82,100,107,.82],
    [195,205,65,1.09,.02,5,.78,103,118,.76],
    [275,87,47,.58,.17,.6,.70, 85,97,.44]
 ]
 // 補正場は元絵のUV格子に一度だけ作る。色の再サンプリングは最後の1回だけ。
 const step=5,strideUV=87,uvRows=57
 const warp=new Float32Array(strideUV*uvRows*2)
 const gate=new Float32Array(strideUV*uvRows)
 for(let j=0;j<uvRows;j++)for(let i=0;i<strideUV;i++){
    const a=Math.abs(i*step-211),v=j*step
    const roof=9+.0045*a*a+5.0e-8*a**4
    gate[j*strideUV+i]=sm((v-roof)/31)*sm((137-a)/42)*sm((285-v)/66)
 }
 function solveScalp(head,turn){
   const pins=[]
   const {lag,fall}=state
   state.lag=state.fall=0
   for(const [u,v,z,pan,wrap,slope,drift,rx,ry,w] of scalp){
     const x0=u+pan*(head.cx-212.5)-wrap*(u-212)*turn*turn
     const y0=v+slope*turn+(v>=205?1.7*head.sn*turn:0)
     const [px,y]=head.project(x0,y0,z)
     const x=x0+(px-x0)*drift,i=Math.floor(x)
     // 基準角の描画をサブピクセル位置で逆引き。慣性はこの後に加える。
     scanBase(y)
     const a=mix(line[i],line[i+1],x-i),b=mix(vert[i],vert[i+1],x-i)
     pins.push({a,b,rx,ry,dx:w*(u-a),dy:w*(v-b)})
   }
   state.lag=lag;state.fall=fall
   function basis(p,u,v){
     const a=(u-p.a)/p.rx,b=(v-p.b)/p.ry
     const f=Math.max(0,1-a*a-b*b)
     return f*f*f
   }
   // 支持域が重なった場所で変位を二重に足さないように係数を同時に解く。
   const n=pins.length
   const mat=pins.map((a,i)=>[...pins.map((p,j)=>basis(p,a.a,a.b)+(i===j?.025:0)),a.dx,a.dy])
   for(let i=0;i<n;i++){
     const row=mat[i],div=row[i]
     for(let k=i;k<n+2;k++)row[k]/=div
     for(let j=0;j<n;j++)if(j!==i){
       const f=mat[j][i]
       for(let k=i;k<n+2;k++)mat[j][k]-=f*row[k]
     }
   }
   warp.fill(0)
   // 横を向いた時はこめかみ側の光沢も手前の球面に乗せる。
   // 頭頂の外周、耳、前髪の先の座標は従来どおり。
   const nod=state.pitch*sm(Math.abs(turn)*1.19)
   for(let j=0;j<uvRows;j++)for(let i=0;i<strideUV;i++){
     const pos=j*strideUV+i,g=gate[pos]
     if(!g)continue
     let du=0,dv=0
     for(let k=0;k<n;k++){
       const r=basis(pins[k],i*step,j*step)
       du+=mat[k][n]*r;dv+=mat[k][n+1]*r
     }
     const u=i*step,v=j*step
     const depth=sm((v-19)/56)*sm((194-v)/92)
     dv+=nod*depth*(1.6+3.55*sm((Math.abs(u-213)-33)/47))
     warp[2*pos]=g*du;warp[2*pos+1]=g*dv
   }
 }
 function scan(y){
   scanBase(y)
   if(y>295){if(state.nod)nodRow(y);return}
   if(state.nod<1)scanDeformed(y)
   if(state.nod)nodRow(y)
   if(y<55&&state.flick)flickTip()
 }
 function scanDeformed(y){
   for(let i=22;i<399;i++){
     const a=line[i]/step,b=vert[i]/step
     if(a<=13||a>=71||b<2||b>=56)continue
     const x=a|0,z=b|0,d=(z*strideUV+x)*2,e=d+strideUV*2,f=a-x,h=b-z
     line[i]+=mix(mix(warp[d],warp[d+2],f),mix(warp[e],warp[e+2],f),h)
     vert[i]+=mix(mix(warp[d+1],warp[d+3],f),mix(warp[e+1],warp[e+3],f),h)
   }
   if(state.arc&&y>132){
     for(let i=122;i<376;i++){
       const u=line[i],v=vert[i]
       if(u<218||v<155)continue
       const k=sm((u-218)/68)*sm((415-u)/69)*sm((v-155)/46)
       const x=u-313,h=v-167
       line[i]+=k*(state.turnCos*x-state.turnSin*h)*(1-.54*sm((u-290)/39))
       vert[i]+=k*(state.turnSin*x+state.turnCos*h-state.arc*24*sm(h/78))
     }
   }
   // Apply after the anchored skull and curl corrections, before color lookup.
   // もみあげの中腹から毛先までをこめかみ支点の短い振り子にする。
   const field=state.field
   if(field&&y>=41){
     for(let i=22;i<399;i++){
       const u=line[i],v=vert[i],d=field.sample(field.front,u,v)
       const a=state.nearEar*sm((u-230)/35)*sm((361-u)/43)*sm((v-132)/51)*sm((294-v)/28)
       // Inverse rotation about the temple, in rest-art coordinates.
       const dx=(v-171)*state.earSin+(u-306)*state.earCos
       const dy=(306-u)*state.earSin+(v-171)*state.earCos
       line[i]+=mix(d[0],dx,a);vert[i]+=mix(d[1],dy,a)
     }
   }
   // 根元から毛先は同じ剛体変換。外周で頭頂と後ろ髪への補間だけ残す。
   if(state.fixed&&y>=94){
     const {ax,ay,cs,sn,fixed}=state
     const lo=Math.max(120,Math.floor(ax-97)),hi=425
     for(let i=lo;i<=hi;i++){
       const u=303+cs*(i-ax)+sn*(y-ay)
       const v=174-sn*(i-ax)+cs*(y-ay)
       const w=fixed*sm((v-91)/83)*sm((300-v)/36)*sm((u-230)/36)*sm((405-line[i])/90)
       line[i]+=w*(u-line[i])
       vert[i]+=w*(v-vert[i])
     }
   }
   if(state.capWeight&&y+state.breath<174)turnCrown(y)
 }
 function flickTip(){
     for(let i=86;i<314;i++){
       const u=line[i],v=vert[i],dx=u-222,dy=v-22
       if(u>225||u<142||v>22)continue
       const k=state.flick*sm((u-142)/27)*sm((222-u)/19)*sm((20-v)/8)
       line[i]+=k*dy;vert[i]-=k*dx
     }
 }
 function scanBase(y){
   const {turn,pitch,lag,fall,breath,rows,shiftL,shiftR,drop,bend,up}=state
   const rigid=y+breath+drop+up*(3.4*sm((y-5)/21)+2.0*sm((y-33)/57))
   const free=sm((rigid-155)/107),q=sm((rigid-101)/86)
   const yy=rigid+(1.3*pitch-.5*turn*turn)*q-.2*fall*free
   const nearL=sm(turn*1.34),nearR=sm(-turn*1.34),sideView=nearL+nearR
   const rise=mix(10.5*sm((186-y)/71),16.4*sm((199-y)/81),sideView)
   by=y+breath+rise*pitch-3.8*pitch-3.2*pitch*sm((y-199)/78)-.42*fall*sm((rigid-219)/64)
   const gather=sm((154-by)/76)
   const ends=sm((by-214)/65)
   const back=bend*(by-200)*.45*sm((by-106)/74)
   const drift=-lag*free*.82
   // 耳と後頭部を同じ列に結ぶ。外周のカールは頭頂の流れに沿って耳上からほどく。
   const joining=(14-2.5*pitch)*sm((128-by)/45)
   const joinL=joining*(1-.78*nearL),joinR=joining*(1-.78*nearR)
   const pivot=sm((183-by)/87)
   const tipBack=pivot*bend*(by-200)*.43
   // 閉じた細い房を除いた奥のこめかみ。前髪の端に接する区間でだけ後ろ髪を外に出す。
   const joinArc=previous?0:sm((by-92)/33)*sm((184-by)/47)
   const outerL=-5.8*joinArc*sm(-turn)+joining+nearL*(7+4*pitch)*sm((119-by)/35)+(1-turn)*8+drift+4*gather+back-12*gather*sm(-turn)
   const outerR=7.5*joinArc*sm(turn)-joining-nearR*(3+1*pitch)*sm((119-by)/35)-(1+turn)*8+drift-4*gather+back+15*gather*sm(turn)
   innerL=joinL+nearL*(tipBack-21*pivot)+shiftL*(1-ends*.18)+13*gather+back+drift*ends
   innerR=-5.7*state.earLift*sm((by-189)/47)*sm((281-by)/27)-joinR+nearR*(tipBack+19*pivot)*sm((by-41)/65)+shiftR*(1-ends*.18)-12*gather+back+drift*ends
   b0=95/(95+innerL-outerL)
   b1=75/(75+outerR-innerR)
   activeL=36+outerL;activeR=365+outerR
   byY(reference,yy,xBase);byY(rows,yy,xLive)
   const sideY=rigid+.45*q*pitch-.52*fall*free-1.6*pitch*sm((rigid-75)/115)
   for(let i=0;i<9;i++){
     const edge=sm((Math.abs(i-4)-1)/2.5)
     const weight=.31+.52*edge+.10*Math.sin(2.1*i)
     xLive[i]+=2*turn-lag*weight*free+.75*pitch*turn*q+bend*(yy-204)*(.94-.26*edge)
   }
   // 奥のもみあげが頬の上で折れずに、細く内側へ戻るようにする。
   const farTip=sm((yy-199)/61)
   const tuckL=sm((-turn-.16)/.84)*farTip,tuckR=sm((turn-.16)/.84)*farTip
   xLive[1]+=15.5*tuckL;xLive[2]+=1.8*tuckL
   xLive[6]-=4.5*tuckR;xLive[7]-=5.4*tuckR
   const b=xBase,c=xLive
   c[2]-=2.4*sm((-turn-.46)/.54)*sm((yy-134)/52)*sm((245-yy)/36)
   // 耳上の丸みからもみあげまで一筆の曲線でつなぐ。
   const round=sm(-turn*1.9)*sm((yy-89)/48)*sm((183-yy)/46)
   c[6]-=5.8*round;c[7]-=8.7*round
   edgeR=c[7]-10;edgeL=c[1]+9
   const edgeArea=sm((yy-155)/32)*sm((268-yy)/16)
   hideR=sm(-turn*3)*edgeArea
   hideL=sm(turn*3)*edgeArea
   if(state.nod===1&&y<=295)return
   const h=sm((yy-18)/118),rad=114+34*h
   const prev=state.spin*((state.spin<0?35:32)+h*15)+bend*(yy-204)*.68
   const delta=yy<136?mix(at(state.cap,yy)[0],prev,sm((yy-85)/51)):prev
   const fullness=sm((yy-12)/33)*sm((135-yy)/73)
   const inv=delta/(rad*rad)
   const root=sm((yy-35)/144)*state.sweep,trail=sm((yy-94)/144)
   const sL=(state.sideL-up*1.75)*trail,sR=(state.sideR+pitch*(2.95-1.1*turn))*trail
   let start=0
   const slopes=src
   for(let j=0;j<8;j++)slopes[j]=(b[j+1]-b[j])/(c[j+1]-c[j])
   for(let j=0;j<9;j++)dst[j]=j===0?slopes[0]:j===8?slopes[7]:slope(slopes[j-1],slopes[j])
   for(let j=0;j<8;j++){
     const len=c[j+1]-c[j],d=b[j+1]-b[j],m=dst[j]*len,n=dst[j+1]*len
     for(;start<(j===7?W:c[j+1]);start++){
       const t=(start-c[j])/len
       let coord=t<0?b[j]+t*m:t>1?b[j+1]+(t-1)*n:b[j]+t*(d+(1-t)*((1-t)*(m-d)-t*(n-d)))
       // 頭頂を球面に沿って一体で送り、毛束ごとの移動へ滑らかに接続。
       if(yy<160){
         const r=start-211
         const projection=Math.abs(r)>=rad?start:211+(r-delta)/(1-r*inv)
         const upper=mix(projection,start,.53*sm((Math.abs(r)-10)/101))
         coord=mix(upper,coord,sm((yy-70)/90))+front[start]*fullness
       }
       line[start]=coord
       const side=Math.max(sm((Math.abs(coord-212)-48)/65),sm((yy-204)/42))
       // 沿った弧の内側だけで補正を消し、髪の流れが目や耳まで伸びるのを防ぐ。
       const xx=(start-212)*(start-212)
       const outer=sm((91-yy+Math.min(58,xx*(.0026+.000000105*xx)))/79)
       const dome=state.dome[start]*sm((80-yy)/54)
       const taper=4.7*tuckL*sm((coord-139)/25)*sm((187-coord)/20)
       vert[start]=dome-taper+lift[start]*outer+mix(yy+root,sideY+mix(sL,sR,sm((coord-164)/96)),side)+.010*(coord-212)*turn*q
     }
   }
 }
 function clip(x,r){
   const a=1-hideR*sm((x-edgeR+3)/6)-hideL*sm((edgeL-x+3)/6)
   if(a<1)for(let j=0;j<4;j++)r[j]*=a
 }
 // 首を耳の手前に描かない。耳たぶの奥側が不透明な範囲だけで首の下地を引く。
 function earCover(x){
   if(x>199||by>(state.nod?274:254)||state.turn<.18)return 0
   if(state.nod){
     readRear(x,true,true)
     return sm((state.turn-.18)/.57)*sm((181-rearU)/5)*sm((249-rearV-.031*(rearU-173)**2)/4.5)
   }
   const u=131+(x-131-innerL)*1.05
   const v=by+8.3*state.earLift
   return sm((state.turn-.18)/.57)*sm((181-u)/5)*sm((249-v-.031*(u-173)**2)/4.5)
 }
 // 頭頂から後頭部へ流れる輪郭。下向きでは隠れていた上端を前髪の下まで送り、
 // 耳や外側の浮き毛の下半分に届く前に元の位置へ戻す。
 function crownBack(x){
   if(!state.capWeight||by>130||x<240)return by
   const lift=5.65-10.7*state.pitch+2.8*state.pitch*state.pitch
   return by+state.capWeight*lift*sm((x-240)/65)*sm((126-by)/55)
 }
 function under(x,y,r){
   if((state.nod?(y<40||y>318):(by<=69||by>=294))||r[3]>=254.99)return
   const left=x<211
   readRear(x,left,true)
   pixel(left?rearL:rearR,rearU,rearV,bg)
   const u=trimX,v=trimY
   if(left&&v<115&&state.turn>0){
     const trim=sm(state.turn*2)*sm((115-v)/19)*sm((107-u-2.1*(v-83))/7)
     for(let i=0;i<4;i++)bg[i]*=1-trim
   }else if(!left&&v<125&&state.turn<0){
     const trim=sm(-state.turn*2)*sm((125-v)/22)*sm((u-290-1.98*(v-83))/7)
     for(let i=0;i<4;i++)bg[i]*=1-trim
   }
   const f=1-r[3]/255
   for(let i=0;i<4;i++)r[i]+=bg[i]*f
   // 耳の後ろの暗い毛。頭が傾くと見えてくる耳たぶの裏から首の上端までつなぐ。
   if(r[3]<254.99&&x>130&&x<286&&by>194&&by<284){
     const d=x<211?x-163:255-x
     const end=275-.023*(d+1)*(d+1)-.47*d-state.nod*sm(state.pitch)*sm((x<211?-state.turn:state.turn)*1.8)*18
     const n=state.earLift*sm((by-221)/32)
     const shadow=sm((d+31-19*n)/12)*sm((35-d)/14)*sm((by-194)/17)*sm((end-8*n-by)/7)
     const a=shadow*(255-r[3])
     r[0]+=a*30;r[1]+=a*42;r[2]+=a*78;r[3]+=a
   }
 }
 // 光沢の縁からこめかみに沿って下がる線。正面原画の座標。
 const temples=[[25,201,239],[48,169,263],[74,148,283],[94,132,293],[118,120,299],[136,114,299.5],[157,112,306],[178,109,318]]
 const divide=new Float32Array(2*180)
 for(let v=0;v<180;v++)divide.set(at(temples,v),2*v)
 // もみあげへ続く前髪の外縁を正面原稿上で追う。光沢の直下から
 // 耳上まで一続きの幅を残し、横髪だけをその奥から見せる。
 const rightArc=[
   [37,253],[52,269],[66,281],[80,291.8],[94,297.6],[106,301.4],
   [119,304.8],[131,309.4],[141,313.4],[150,315],[160,315],[172,317],[178,318]
 ]
 const arc=new Float32Array(180)
 for(let b=0;b<180;b++)arc[b]=at(rightArc,b)[0]
 function overlap(x,y,r){
   if((!state.nod&&(by<36||by>=183))||r[3]<12)return
   const a=line[x],b=vert[x],left=x<211
   const t=sm((left?state.turn:-state.turn)*1.5)
   if(!t||b<37||b>177)return
   const p=b|0,j=2*p+(left?0:1)
   const d=(a-mix(divide[j],divide[j+2],b-p))*(left?-1:1)
   const region=left||previous?0:sm((b-44)/29)*sm((176-b)/23)
   const edge=region?mix(d,a-mix(arc[p],arc[p+1],b-p),region):d
   const feather=mix(3.6+14.8*sm((131-b)/72),4.4,region)
   const w=t*sm((edge+(.12+.30*region)*feather)/feather)*sm((b-39)/49)*sm((176-b)/32)
   if(!w&&(!region||edge<=-10))return
   readRear(x,left,false)
   pixel(views[left?4:0],rearU,rearV,bg)
   if(bg[3]<=175)return
   const opaque=sm((bg[3]-175)/78)
   const amount=w*opaque
   const contact=sm((b-66)/49)*sm((164-b)/30)*sm((12-d)/9)
   const k=r[3]/bg[3]*(1-.165*contact*(1-region))
   for(let h=0;h<3;h++)r[h]+=amount*(bg[h]*k-r[h])
   if(!region||edge>=10||edge<=-10)return
   // 重なる位置に細い青い影。光沢側と耳側の両端で線を細く消す。
   const strength=opaque*t*region*sm((b-48)/45)
   const soft=sm((edge+10)/8)*sm((10-edge)/8)
   const taper=sm(1-Math.abs(edge-.24)/2.1)
   const shine=1+strength*.063*sm(1-Math.abs(edge+2.5)/2.7)
   const shade=strength*(.229*taper+.051*soft)
   r[0]*=shine-1.28*shade
   r[1]*=shine-shade
   r[2]*=shine-.51*shade
 }
 // 右を向いた時に耳前に現れる房。原画の目尻と耳、襟を含めず、内側の細い隙間は残す。
 const lock=views[0].slice(),sample=new Float32Array(4)
 const bounds=[[155,215,261],[178,216,262],[189,214,264],[199,203,262],[211,188,261],
   [224,187,256],[238,186,251],[249,185,246],[263,185,239],[272,185,232],[284,185,218]]
 for(let y=153;y<286;y++){
    const [lo,hi]=at(bounds,y)
    for(let x=165;x<285;x++){
       const j=(y*W+x)*4
       const blue=sm((lock[j+2]-lock[j]+4)/26)*mix(1,sm((lock[j+2]-lock[j]-17)/42),sm((x-229)/14)*sm((y-185)/20))
       const opaque=sm((x-lo+1.5)/2)*sm((hi-x+1)/3)
       lock[j+3]*=blue*opaque*sm((283-y)/3)
    }
 }
 // 房の不透明度を元の絵上で均し、影だけをサブピクセルで移動する。
 const penumbra=new Float32Array(W*H)
 for(let y=164;y<287;y++)for(let x=168;x<280;x++){
   let a=0
   for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
     a+=lock[4*((y+j)*W+x+i)+3]*(5-Math.abs(j))*(5-Math.abs(i))
   }
   penumbra[y*W+x]=a/(625*255)
 }
 // 元の前髪と同じ曲面上で毛先を引く。縦と横の比率はこの房の原稿に合わせる。
 // 目尻・束の内縁と外縁、三つの毛先の対応。両原画を同じ場所に寄せてから色を混ぜる。
 const seamMap=[
   [174,0,0,0],[181,1,0,0],[188,7.6,1,.4],[194,7.8,1,1.2],[204,8,2,3.7],
   [212,8.8,2.8,5.5],[219,8.5,3.3,6.6],[224,6.5,3.6,4.5],[234,7,3.4,3.5],
   [242,6.6,3.5,3.1],[250,6,2.6,3],[257,5.4,2.3,3.7],[264,2.8,0,1],[269,0,0,0]]
 const seamSamples=new Float32Array(271*3)
 for(let j=174;j<=270;j++)seamSamples.set(at(seamMap,j),3*j)
 function fringe(s,t,weight,r){
    if(!weight||s<246||s>345||t<174||t>269)return 0
    const v=213+(t-214)/.753
    const u=190+(s-266+.075*(v-215))/.707
    // 影を投影したい肌から原稿上で毛の方向に少し戻る。毛先ほど離れて柔らかくなる。
    if(u>=167&&u<270&&v>189&&v<290&&r[3]>230&&r[0]>155*r[3]&&r[0]-r[2]>13*r[3]){
      const air=sm((v-203)/56)
      const x=u+2+4*air,y=v-4-3.5*air
      const n=(y|0)*W+(x|0),fx=x%1,fy=y%1
      const occ=mix(mix(penumbra[n],penumbra[n+1],fx),mix(penumbra[n+W],penumbra[n+W+1],fx),fy)
      const k=occ*weight*sm((v-189)/29)*sm((u-167)/11)*sm((270-u)/11)*sm((290-v)/7)
      r[0]*=1-.080*k;r[1]*=1-.160*k;r[2]*=1-.133*k
    }
    if(u<168||u>=283||v<154||v>=284)return 0
    pixel(lock,u,v,sample)
    return weight*sm((t-174)/28)*sm((s-249)/10)*sm((345-s)/14)
 }
 // R45 の耳前にある房の奥側。生え際を耳の移動に固定して、毛先は頬側に沿わせる。
 const fold=[[164,224,267],[194,220,267],[216,217,260],[226,216,255],[234,216,251],[240,219,245],[246,220,237],[251,219,229],[256,215,220],[259,212,212]]
 const undercut=new Float32Array(2*262)
 for(let y=164;y<=260;y++)undercut.set(at(fold,y),y*2)
 function root(x,r){
   if(x<172||x>318||by<165||by>=259||!state.lockMix)return
   const carry=state.nearEar*0.62*sm((by-177)/60)
   const slideX=carry*state.earSin*(by-171)
   const slideY=carry*state.earSin*(263+innerR-x)
   const p=by+sm((by-223)/35)*(4.5+8.5*state.pitch)+slideY
   if(p>=259)return
   const j=p|0,a=2*j
   const lo=mix(undercut[a],undercut[a+2],p-j),hi=mix(undercut[a+1],undercut[a+3],p-j)
   const step=sm((by-217)/42)
   // 中間角度では生え際を共通の横髪の後ろに収め、目尻から毛先まで連続して現す。
   const emerging=1-sm((state.lockMix-.46)/.53)
   const tuck=mix(emerging*(12.6+3.8*sm((226-by)/24)),2.4*(1-sm((-state.yaw-12)/29)),state.nearEar)-slideX
   const u=290+(x-290-innerR-tuck)*1.07+step*(1.7+state.pitch+state.lag*.25)
   if(u<lo||u>hi)return
   pixel(views[0],u,p,bg)
   const blue=sm(((bg[2]-bg[0])/255+4)/25)
   const cover=mix(sm((state.lockMix-.5)/.48),sm((-state.yaw-12)/27),state.nearEar)
   const f=cover*blue*sm((u-lo)/(2.4+5*sm((247-by)/18)))*sm((hi-u)/2.2)*sm((by-165)/32)*sm((259-by)/5)
   if(f>0)for(let h=0;h<4;h++)r[h]+=f*(bg[h]-r[h]*bg[3]/255)
 }
 function over(x,y,r){
   // 前面と二重に動いていた短い下層はS17の表示でのみ重ねる。
   if(!state.fixed)root(x,r)
   let sx=line[x],sy=vert[x],dx=0,dy=0
   const wLock=state.lockMix
   if(wLock&&sx>239&&sx<339&&sy>174&&sy<269){
     const a=3*(sy|0),e=sy%1,p=seamSamples
     const wing=sm((sx-255)/12)*sm((334-sx)/21)
     const inner=sm((sx-284+.38*(sy-207))/29)
     dx=wing*mix(mix(p[a],p[a+3],e),mix(p[a+1],p[a+4],e),inner)
     dy=wing*mix(p[a+2],p[a+5],e)
   }
   // 最も長い毛先を正面と右45°で対応させる。先に位置をそろえ、先端の線を二重にしない。
   const endWeight=state.tipBlend*sm((sy-240)/20)*sm((sx-238)/23)*sm((305-sx)/25)
   const compress=3.55*endWeight
   dx=mix(dx,-6.9,endWeight)
   dy=mix(dy,-.8,endWeight)
   sx=3*(sx+dx*wLock);sy=3*(sy+dy*wLock)
   if(sy>=807||sy<0||sx<0||sx>=stride-1||x<12||x>401)return
   const i=sx|0,j=sy|0,b=4*(j*stride+i),c=b+stride*4,buf=detailMap
   // 色面と別に近傍の不透明度を引き、動いている毛の下にだけ薄い影を落とす。
   if(y>101&&y<229&&j>12&&r[3]>223&&r[0]>160&&r[0]-r[2]>7){
     const a=b+3
     const occ=(buf[a-stride*4*4]+buf[a-stride*8*4+12]+buf[a-stride*12*4-8])/765
     const s=occ*sm((r[0]-r[2]-7)/16)*sm((r[0]-160)/42)*(1-state.lockMix*sm((line[x]-243)/25)*sm((vert[x]-178)/35))
     r[0]*=1-.067*s;r[1]*=1-.115*s;r[2]*=1-.095*s
   }
   const replace=fringe(line[x]-dx*(1-wLock),vert[x]-dy*(1-wLock)+compress,wLock,r)
   if(!replace&&!(buf[b+3]|buf[b+7]|buf[c+3]|buf[c+7]))return
   const u=sx-i,v=sy-j,z=(1-u)*(1-v),q=u*(1-v),k=(1-u)*v,l=u*v
   const a=z*buf[b+3]+q*buf[b+7]+k*buf[c+3]+l*buf[c+7]
   const opacity=mix(a,sample[3],replace)
   // 同じ縁が二重に透けないよう、重なりの遷移中のみ不透明度の勾配を強める。
   let alpha=mix(opacity,255*sm((opacity-33)/190),3.45*replace*(1-replace))
   if(endWeight&&replace>0&&replace<1){
     // Preserve the thin outline where two subpixel edges meet.
     const joint=1-(1-a/255)*(1-sample[3]/255)
     alpha+=1.44*replace*(1-replace)*endWeight*Math.max(0,255*joint-alpha)
   }
   const ratio=opacity>0?alpha/opacity:1
   const w=1-alpha/255
   for(let h=0;h<3;h++){
     const old=255*(z*buf[b+h]+q*buf[b+4+h]+k*buf[c+h]+l*buf[c+4+h])
     r[h]=mix(old,sample[h],replace)*ratio+r[h]*w
   }
   r[3]=alpha+r[3]*w
   overlap(x,y,r)
 }
 return {pose,scan,under,over,skin,clip,earCover}
}
