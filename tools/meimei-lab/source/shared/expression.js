// マスクを切る場所は個々の原画で指定する。瞳を動かしてもまぶたと前髪の位置は固定。
function expression55(v,source){
  const clamp=(x,l=0,h=1)=>Math.max(l,Math.min(h,x))
  const W=432,H=438
  function make(w=W,h=H){
    const c=document.createElement('canvas');c.width=w;c.height=h
    return c.getContext('2d',{willReadFrequently:true})
  }
  const original=make(),base=make(),g=make()
  original.drawImage(source,0,0)
  const still=original.getImageData(0,0,W,H).data
  base.drawImage(source,0,0)
  const eyeLayers=[]
  function path(ctx,poly){
    ctx.beginPath()
    for(let i=0;i<poly.length;i+=2)ctx.lineTo(poly[i],poly[i+1])
    ctx.closePath()
  }
  // 目尻と下まつ毛の際まで含める。前髪に隠れる箇所では毛先の境界をたどる。
  const covers={
    R45:[[96,182,102,177,108,176,112,179,116,186,116,195,121,202,116,208,110,212,101,211,99,203,96,192],
         [148,193,154,176,163,168,180,166,197,170,200,176,201,172,208,177,215,181,212,189,200,202,176,209,157,205]],
    R225:[[101,185,107,176,119,174,120,181,124,175,136,177,140,182,141,190,145,198,138,210,126,214,111,210,103,201],
          [179,192,185,177,195,169,210,167,224,168,228,171,231,177,232,172,247,185,244,196,231,207,212,211,192,209]],
    F:[[138,191,146,183,153,177,161,175,170,175,171,180,174,175,183,177,194,186,192,197,190,201,179,213,157,215,145,209,140,202],
       [232,197,237,182,250,174,267,172,277,174,280,180,281,176,288,183,295,189,290,200,277,211,269,214,247,214,237,209]],
    L225:[[161,190,171,181,181,171,193,166,202,166,205,172,208,166,217,168,228,181,225,192,218,206,198,211,180,208,168,203,164,197],
          [257,191,262,175,278,166,291,163,300,166,307,173,309,182,306,196,300,203,289,208,271,207,261,203]],
    L45:[[195,183,205,175,216,167,230,165,233,169,237,164,249,163,262,169,266,177,263,191,254,205,241,208,220,207,204,201,198,195],
         [292,191,298,173,307,166,316,164,322,163,326,169,327,179,323,195,319,204,300,206]]
  }
  function skinAt(x,y){
    const i=(y*W+x)*4
    return still[i]>182&&still[i+1]>119&&still[i]-still[i+1]>9&&still[i]-still[i+2]>17&&still[i+3]>245
  }
  // 眉を挟んで上下に肌が続く列だけ、元絵の濃淡を縦に移す。髪の列は変えない。
  function eyebrow(a,b,d,e,f,h){
    const skinLine=(x,y)=>{const i=4*(y*W+x);return still[i]>130&&still[i]>still[i+1]&&still[i]>still[i+2]}
    const cols=[]
    for(let u=Math.ceil(a);u<=f;u++){
      const row=Math.round(u<d?b+(e-b)*(u-a)/(d-a||1):e+(h-e)*(u-d)/(f-d||1))
      let lo=row-2,hi=row+2
      while(lo>=row-6&&!skinLine(u,lo))lo--
      while(hi<=row+6&&!skinLine(u,hi))hi++
      if(lo<row-6||hi>row+6)continue
      while(lo>row-12&&skinLine(u,lo-1))lo--
      while(hi<row+12&&skinLine(u,hi+1))hi++
      if(hi-lo<10)continue
      cols.push([u,lo,hi,row])
    }
    if(!cols.length)return ()=>{}
    const left=cols[0][0],top=Math.min(...cols.map(c=>c[1])),w=cols.at(-1)[0]-left+1
    const used=new Set(cols.map(c=>c[0]))
    const high=Math.max(...cols.map(c=>c[2]))-top+1
    for(const c of cols){
      let reach=1
      while(reach<8&&used.has(c[0]-reach)&&used.has(c[0]+reach))reach++
      const t=(reach-1)/7
      c.push(t*t*(3-2*t))
    }
    return delta=>{
      if(!delta)return
      const img=base.getImageData(left,top,w,high)
      for(const [u,lo,hi,row,weight] of cols){
        const move=clamp(delta,-3.1,3.1)*weight
        const mid=row+move
        for(let y=lo;y<=hi;y++){
          const pos=clamp(y-move*clamp(Math.min((y-lo)/Math.max(.2,mid-lo),(hi-y)/Math.max(.2,hi-mid))*1.28),lo,hi)
          const i=(Math.floor(pos)*W+u)*4,j=((y-top)*w+u-left)*4,z=pos%1
          for(let c=0;c<3;c++)img.data[j+c]=still[i+c]*(1-z)+still[i+4*W+c]*z
        }
      }
      g.putImageData(img,left,top)
    }
  }
  for(let k=0;k<2;k++){
    const [l,r,x,y,rad,outline]=v.eyes[k]
    const moveBrow=eyebrow(...v.brows[k])
    const cover=v.siramoMask?covers[v.id]?.[k]:null
    const points=cover&&Math.abs(cover[0]-l)<=4&&Math.abs(Math.max(...cover.filter((_,i)=>i%2))-y-17)<7?cover:outline
    const eye=make()
    path(eye,points);eye.clip();eye.drawImage(source,0,0)
    // 上瞼と頬の肌を周囲から拾って混ぜ、皮膚の陰影を保ったまま閉じる。
    const xmin=Math.floor(Math.min(...points.filter((_,i)=>!(i%2)))),xmax=Math.ceil(Math.max(...points.filter((_,i)=>!(i%2))))
    const ymin=Math.floor(Math.min(...points.filter((_,i)=>i%2))),ymax=Math.ceil(Math.max(...points.filter((_,i)=>i%2)))
    const patch=make(xmax-xmin,ymax-ymin),im=patch.createImageData(xmax-xmin,ymax-ymin)
    const samples=[]
    for(let u=xmin;u<xmax;u+=2)for(let t=ymin-3;t<ymax+5;t++){
      if(t<ymin+2||t>=ymax-2){
        const i=4*(t*W+u)
        if(skinAt(u,t)&&still[i+1]>165)samples.push([u,t,i])
      }
    }
    for(let t=ymin;t<ymax;t++)for(let u=xmin;u<xmax;u++){
      let red=241,green=215,blue=206,weight=1
      for(const [a,b,i] of samples){
        const z=125/(35+(a-u)**2+1.6*(b-t)**2)
        red+=still[i]*z;green+=still[i+1]*z;blue+=still[i+2]*z;weight+=z
      }
      const j=4*((t-ymin)*(xmax-xmin)+u-xmin)
      im.data[j]=red/weight;im.data[j+1]=green/weight;im.data[j+2]=blue/weight;im.data[j+3]=255
    }
    patch.putImageData(im,0,0)
    base.save();path(base,points);base.clip();base.drawImage(patch.canvas,xmin,ymin);base.restore()
    const blinkArt=v.makeBlink?.(v.viewIndex,k,eye,xmin,ymin,xmax,ymax)
    eyeLayers.push((p)=>{
      const smile=clamp(p.smile+.25*p.lidSmile)
      const blink=clamp(p.blink)
      const bw=clamp((r-l)/50,.36,1)
      const oy=y-1-2*smile
      if(!p.splitEyes)moveBrow(-(p.brow*4.7+smile*1.3)*bw)
      const crease=clamp(1.2*blink-.2)
      const open=(1-blink)*(1-.14*smile)
      g.save()
      path(g,points);g.clip()
      const separate=p.splitEyes&&blinkArt
      if(separate)blinkArt(g,blink,smile,open)
      else if(open>.04){
        const shift=clamp(p.gaze,-1,1)*4.4*bw
        const edge0=Math.floor(Math.min(l-2,...points.filter((_,i)=>!(i%2))))
        const edge1=Math.ceil(Math.max(r+2,...points.filter((_,i)=>!(i%2))))
        g.save()
        g.translate(0,oy+blink*(5-5*smile));g.scale(1,open);g.translate(0,1-y)
        g.globalAlpha=clamp((open-.04)/.18)
        if(Math.abs(shift)<.04)g.drawImage(eye.canvas,edge0,y-36,edge1-edge0,66,edge0,y-36,edge1-edge0,66)
        else{
          // 視線は虹彩の高さだけ動かす。目尻に近付くほど移動量を落とす。
          const ll=clamp(x-rad,edge0+1,edge1-3),rr=clamp(x+rad,ll+1,edge1-1)
          const move=clamp(shift,-.56*(ll-edge0),.56*(edge1-rr))
          const axis=[edge0,ll,rr,edge1],to=[edge0,ll+move,rr+move,edge1]
          g.drawImage(eye.canvas,edge0,y-34,edge1-edge0,24,edge0,y-34,edge1-edge0,24)
          for(let i=0;i<3;i++)g.drawImage(eye.canvas,axis[i],y-10,axis[i+1]-axis[i],38,to[i],y-10,to[i+1]-to[i]+.22,38)
        }
        g.restore()
      }
      if(!separate&&crease>0){
        // 向かって左の瞼を基準に、目頭側を細く、目尻に二段の睫毛を残す。
        const width=r-l,far=Math.min(1,width/44)
        const corner=y+2-1.5*smile, arch=2+5.5*smile
        g.save();g.translate(k?r:l,corner);g.scale((k?-1:1)*width/54,.62+.28*far)
        g.globalAlpha=clamp(crease*1.5)
        const color=g.createLinearGradient(0,-9,0,3)
        color.addColorStop(0,'#211927');color.addColorStop(1,'#43232b')
        g.fillStyle=color
        g.beginPath();g.moveTo(54,1)
        g.bezierCurveTo(43,-arch-3,23,-arch-5,9,-3)
        g.lineTo(-2,-5);g.quadraticCurveTo(0,-2,5,-1)
        g.lineTo(0,-1);g.quadraticCurveTo(2,3,8,3)
        g.lineTo(5,5);g.lineTo(15,1)
        g.bezierCurveTo(25,-arch+2,43,-arch+3,54,1)
        g.fill()
        g.strokeStyle='#37212b';g.lineWidth=1.02;g.lineCap='round'
        g.beginPath();g.moveTo(16,-arch+1);g.quadraticCurveTo(10,-arch,8,-arch-2)
        g.moveTo(22,-arch);g.lineTo(18,-arch-3);g.stroke()
        g.strokeStyle='rgba(126,60,47,.47)';g.lineWidth=1
        g.beginPath();g.moveTo(10,-arch-5);g.quadraticCurveTo(27,-arch-13,44,-arch-3);g.stroke()
        g.fillStyle='rgba(255,217,188,.65)';g.beginPath();g.ellipse(21,-arch+1,1.6,.7,-.22,0,Math.PI*2);g.fill()
        g.restore()
      }
      g.restore()
      const blush=.23*smile+.09*clamp(p.cheek)
      if(blush>.001){
        g.save();g.translate(x+.11*(v.nose[0]-x),y+24);g.scale(1,.57)
        const c=g.createRadialGradient(0,0,0,0,0,Math.max(6,bw*21))
        c.addColorStop(0,'rgba(255,123,118,'+blush+')');c.addColorStop(1,'rgba(255,140,115,0)')
        g.fillStyle=c;g.fillRect(-23,-24,46,48);g.restore()
      }
    })
  }
  const [mx,my,mw,rot]=v.mouth
  const m=make()
  m.drawImage(source,mx-mw*.5-3,my-8,mw+6,16,mx-mw*.5-3,my-8,mw+6,16)
  // 閉じた口の上下から肌の色を連続させる。笑顔でも口の周囲に長方形を残さない。
  const start=Math.floor(mx-mw*.5-3),width=Math.ceil(mw+6),upper=Math.floor(my)-8
  const patch=base.getImageData(start,upper,width,16)
  for(let x=0;x<width;x++){
    const ratio=clamp(Math.min(x,width-1-x)/2)
    for(let y=1;y<15;y++){
      const w=ratio*clamp(Math.min(y,15-y)/3),z=y/15
      for(let ch=0;ch<3;ch++){
        const i=4*x+ch,j=i+y*width*4
        const skin=patch.data[i]*(1-z)+patch.data[i+60*width]*z
        patch.data[j]=patch.data[j]*(1-w)+skin*w
      }
    }
  }
  base.putImageData(patch,start,upper)
  // 幅・開き・すぼめ・上唇の持ち上がる割合・上の歯・舌の見える量。
  // カメラの混合母音も同じ断面で扱う。閉口するときは横幅を原画に戻す。
  const styles={
    a:[.96,1,0,.39,.91,.65], i:[1.08,.62,0,.38,1.27,.26],
    u:[.45,.73,.94,.47,.28,.30], e:[1.025,.84,.06,.405,1.05,.50],
    o:[.56,1.02,1,.45,.46,.50]
  }
  const smooth=(x,l,h)=>{const z=clamp((x-l)/(h-l));return z*z*(3-2*z)}
  function lip(p){
    const o=clamp(p.open),s=clamp(p.smile),gain=smooth(o*14+s*3,0,1)
    if(gain<1){
      g.globalAlpha=1-gain
      g.drawImage(m.canvas,Math.floor(mx-mw*.5-5),my-10,mw+11,20,Math.floor(mx-mw*.5-5),my-10,mw+11,20)
      g.globalAlpha=1
    }
    if(!gain)return
    const weights=[0,0,0,0,0,0]
    let sum=0
    for(const k in styles){
      const amt=typeof p.vowel==='string'?+(p.vowel===k):clamp(p.vowel?.[k]||0)
      sum+=amt
      for(let j=0;j<6;j++)weights[j]+=amt*styles[k][j]
    }
    const ease=smooth(o,0,.26)
    const [wide,height,round,lift,teeth,tongue]=[1,.975,0,.402,.88,.61].map((n,j)=>
      n+(weights[j]/Math.max(1,sum)-n*Math.min(1,sum))*ease)
    const r=mw*.5*wide*(1+.145*s*(1-.79*round)-.045*o)
    const gap=23.2*o*height*(1-.07*s)
    const turn=clamp(v.yaw/45,-1,1)
    const pull=(1.65+2.3*s)*(1-.93*round)*(1-(.80-.43*s)*smooth(o,0,.48))*(1-.21*s*smooth(o,.05,.30))
    const upperShare=lift+.058*(1-smooth(o,.10,.68))-.038*s
    const shade=smooth(gap,0,6)
    const upper=[],lower=[],white=[],root=[]
    // 口角は横へ、上唇は鼻側へ持ち上がる。中央をわずかに下げて左右の山を残す。
    // 顔が横を向くほど、人中と歯列の中央が鼻先側に回り込む。
    for(let j=0;j<=48;j++){
      const u=j/24-1, q=u*u, span=1-q, x=r*(u+.17*turn*span)
      const base=.58-.4*s-pull*q+(.9-1.95*s)*o*q
      const bow=1+(1-.6*round)*(.063*Math.exp(-(((Math.abs(u)-.3)/.22)**2))-.023*Math.exp(-q*39))
      const high=base-gap*upperShare*span**(.79-.27*round)*bow
      const low=base+gap*(1-upperShare)*span**(.71-.20*round)*(1+.1*q)
      upper.push([x,high])
      lower.push([x,low])
      const exposed=teeth*(1.75+1.8*o+.6*s)+.12*Math.exp(-q*38)
      const tip=.58-.4*s-gap*upperShare+exposed+.052*gap*q
      const edge=high+clamp(tip-high,0,(low-high)*(.50+.12*(1-round)))*smooth(1-Math.abs(u),.24,.46)
      white.push([x,edge])
      const center=u+.055*turn
      root.push([x,low-gap*tongue*Math.max(0,1-1.41*center*center)**.75])
    }
    function line(points,back=false){
      for(let j=0;j<points.length;j++){
        const [x,y]=points[back?points.length-1-j:j]
        g.lineTo(x,y)
      }
    }
    function ribbon(a,b){
      g.beginPath();line(a);line(b,true);g.closePath()
    }
    function ramp(lo,hi,...colors){
      const gradient=g.createLinearGradient(0,lo,0,Math.max(lo+.01,hi))
      colors.forEach((c,i)=>gradient.addColorStop(i/(colors.length-1),c))
      return gradient
    }
    g.save();g.translate(mx+turn*round*o*1.3,my);g.rotate(rot);g.globalAlpha=gain
    g.lineCap='round';g.lineJoin='round'
    const top=upper[24][1],bottom=lower[24][1]
    // 吐息で開き始めたときにも、唇の縁が上下別々に読めるごく薄い陰。
    if(shade>0){
      g.globalAlpha=gain*shade
      g.fillStyle=ramp(top-2,top+1,'rgba(211,117,108,0)','rgba(194,92,97,.25)')
      ribbon(upper,upper.map(([x,y],i)=>[x,y-1.85*(1-(i/24-1)**2)]));g.fill()
      const drop=g.createRadialGradient(0,bottom+.3,.1,0,bottom+.3,r*.64)
      drop.addColorStop(0,'rgba(187,80,81,.24)');drop.addColorStop(1,'rgba(194,98,95,0)')
      g.save();g.translate(0,bottom);g.scale(1,.26);g.translate(0,-bottom)
      g.fillStyle=drop;g.fillRect(-r,bottom-r,r*2,2*r);g.restore()
      g.globalAlpha=gain
    }
    if(gap>.03){
      ribbon(upper,lower)
      g.fillStyle=ramp(top,bottom,'#481c2a','#a6485c','#d4777c');g.fill()
      g.save();g.clip()
      g.globalAlpha=gain*smooth(gap,1,5)
      ribbon(root,lower)
      g.fillStyle=ramp(root[24][1],bottom,'#b95067','#dc7781','#e49794');g.fill()
      g.fillStyle='rgba(255,195,181,.28)'
      g.beginPath();g.ellipse(r*(.17+turn*.08),bottom-gap*tongue*.36,r*.30,gap*.058,-.07,0,Math.PI*2);g.fill()
      const side=g.createLinearGradient(-r,0,r,0)
      side.addColorStop(0,'rgba(43,7,20,.78)');side.addColorStop(.25,'rgba(43,7,20,0)')
      side.addColorStop(.75,'rgba(43,7,20,0)');side.addColorStop(1,'rgba(43,7,20,.78)')
      g.fillStyle=side;g.fillRect(-r,top-4,r*2,gap+8)
      g.globalAlpha=gain*smooth(gap,.7,4.4)
      ribbon(upper,white)
      g.fillStyle=ramp(top-.2,white[24][1],'#be8c89','#eed3ca','#fffaf2');g.fill()
      g.restore()
      ribbon(upper,lower)
      g.lineWidth=.92
      g.strokeStyle=ramp(top,bottom,'#62313b','#97504f','#c67d72');g.stroke()
      if(shade>.02){
        g.globalAlpha=gain*shade*.58
        g.strokeStyle='#fff6ed';g.lineWidth=.82
        g.beginPath();g.moveTo(-r*.12,bottom+.39);g.quadraticCurveTo(-r*.02,bottom+.65,r*.10,bottom+.55);g.stroke()
        g.globalAlpha=gain
      }
    }
    const ink=g.createLinearGradient(-r,0,r,0)
    for(const [at,col] of [[0,'#311d27'],[.16,'#603035'],[.52,gap>1?'#8d504c':'#bc7364'],[.84,'#643739'],[1,'#301c25']])ink.addColorStop(at,col)
    g.beginPath();line(upper)
    g.strokeStyle=ink;g.lineWidth=1.23-.45*shade;g.stroke()
    for(const dir of [-1,1]){
      const idx=dir>0?48:0
      g.beginPath();g.moveTo(...upper[idx-3*dir]);g.lineTo(...upper[idx]);g.lineTo(...lower[idx-dir])
      g.lineWidth=1.18-.26*round;g.stroke()
    }
    g.restore()
  }
  let last='',data
  return p=>{
    if(!p.blink&&!p.open&&!p.smile&&!p.gaze&&!p.brow&&!p.cheek&&!p.lidSmile)return still
    const hash=[!!p.splitEyes,p.blink,p.open,p.smile,p.gaze,p.brow,p.cheek,p.lidSmile,JSON.stringify(p.vowel)].join(',')
    if(last===hash)return data
    last=hash
    g.clearRect(0,0,W,H);g.drawImage(base.canvas,0,0)
    for(const eye of eyeLayers)eye(p)
    lip(p)
    data=g.getImageData(0,0,W,H).data
    return data
  }
}
