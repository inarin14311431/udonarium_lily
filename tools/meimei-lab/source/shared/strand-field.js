// Skin weights in the artwork's rest frame. No face pixels enter this field.
// Precompute the nearest segment on each strand, then use the deformed
// positions to build an inverse displacement lattice once per frame.
function bindLocks70(sim){
  const cols=89,rows=62,step=5
  const sat=v=>Math.max(0,Math.min(1,v))
  const ease=x=>{x=sat(x);return x*x*(3-2*x)}
  const build=zone=>{
    const chains=sim.guides.filter(g=>g.zone===zone),nodes=[]
    const buf=new Float32Array(cols*rows*2)
    for(let y=65;y<=300;y+=step)for(let x=10;x<=425;x+=step){
      const front=zone==='front',left=zone==='backL'
      if(!front&&(left?x>202:x<214))continue
      let gate
      if(front){
        const outer=ease((Math.abs(x-214)-48)/75)
        gate=ease((y-74-38*outer)/66)*ease((293-y)/40)*ease((x-30)/54)*ease((389-x)/46)
        gate*=1-ease((y-211)/32)*ease((53-Math.abs(x-211))/33)
      }else{
        // Keep the area around the ear and the base of the neck pinned.
        const edge=left?124-x:x-300
        const side=ease((edge+1)/52)
        const neck=ease((y-216)/57)*ease((edge+77)/49)
        gate=Math.max(side,neck)*ease((y-120)/68)*ease((300-y)/32)
        gate*=ease((x-5)/44)*ease((430-x)/45)*ease((left?200-x:x-215)/32)
      }
      if(!gate)continue
      const weights=[]
      let total=0
      for(const {points:p} of chains){
        let j=1
        while(j<p.length-1&&p[j].ay<y)j++
        const a=p[j-1],b=p[j],t=sat((y-a.ay)/(b.ay-a.ay))
        const u=a.ax+(b.ax-a.ax)*t,v=a.ay+(b.ay-a.ay)*t
        const dx=x-u,dy=y-v
        const weight=Math.exp(-(dx*dx+.92*dy*dy)/(front?1380:1820))
        if(weight<.0001)continue
        weights.push([a,weight*(1-t)],[b,weight*t]);total+=weight
      }
      if(!total)continue
      const gain=gate/Math.pow(.28**3+total**3,1/3)
      for(const item of weights)item[1]*=gain
      nodes.push({i:2*(y/step*cols+x/step),weights})
    }
    return {buf,nodes}
  }
  const front=build('front'),left=build('backL'),right=build('backR')
  function update(gain){
    for(const field of [front,left,right]){
      for(const node of field.nodes){
        let x=0,y=0
        for(let j=0;j<node.weights.length;j++){
          const pair=node.weights[j],p=pair[0],w=pair[1]
          x+=w*(p.ax-p.x);y+=w*(p.ay-p.y)
        }
        field.buf[node.i]=gain*x
        field.buf[node.i+1]=gain*y
      }
    }
  }
  const offset=new Float32Array(2)
  function sample(buf,u,v){
    if(u<5||v<60||u>430||v>300){offset[0]=offset[1]=0;return offset}
    const x=u/step,y=v/step,k=x|0,j=y|0,s=x-k,t=y-j
    const a=(k+j*cols)*2,b=a+cols*2
    const l=(1-s)*(1-t),r=s*(1-t),m=(1-s)*t,n=s*t
    offset[0]=l*buf[a]+r*buf[a+2]+m*buf[b]+n*buf[b+2]
    offset[1]=l*buf[a+1]+r*buf[a+3]+m*buf[b+1]+n*buf[b+3]
    return offset
  }
  return {update,sample,front:front.buf,left:left.buf,right:right.buf}
}
