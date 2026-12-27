// 2D guide chains, in rest-art pixels. There is no renderer or DOM dependency.
// A portrait owns its own state. Angles in degrees, time in seconds, positive pitch up.
;(function(){
'use strict'
const clamp=(a,l,h)=>Math.max(l,Math.min(h,a))
const unit=x=>clamp(Number.isFinite(x)?x:.5,0,1)
const H=1/120
class StrandMotion {
  constructor(profile){
    this.guides=profile.map(([id,zone,hz,drag,pan,lift,side,limit,coords])=>{
      if(coords.length<6||coords.length%2||!(hz>0&&drag>0&&limit>0))throw Error('Invalid guide '+id)
      const points=[]
      for(let j=0;j<coords.length;j+=2){
        const ax=coords[j],ay=coords[j+1],p=points.at(-1)
        const len=p?Math.hypot(ax-p.ax,ay-p.ay):0
        if(p&&len<1)throw Error('Coincident guide points '+id)
        points.push({ax,ay,len,x:ax,y:ay,vx:0,vy:0,ox:ax,oy:ay,t:j/(coords.length-2),mass:j?1:0})
      }
      return {id,zone,hz,drag,pan,lift,side,limit,points}
    })
    this.links=[]
    // Weak springs between corresponding free sections. The section near the root
    // is coupled more strongly than the tip, so individual locks can still fan out.
    for(let i=1;i<this.guides.length;i++){
      const a=this.guides[i-1],b=this.guides[i]
      if(a.zone!==b.zone)continue
      for(const f of [.45,.75,1]){
        const u=a.points[Math.round((a.points.length-1)*f)],v=b.points[Math.round((b.points.length-1)*f)]
        this.links.push({u,v,k:(1.12-f*.65)*41})
      }
    }
    this.ready=false
    this.active=false
  }
  tips(indices){return indices.map(i=>{const p=this.guides[i].points.at(-1);return p.x-p.ax})}
  reset(yaw=0,pitch=0){
    for(const strand of this.guides)for(const p of strand.points){
      p.x=p.ox=p.ax;p.y=p.oy=p.ay;p.vx=p.vy=0
    }
    this.yaw=yaw;this.pitch=pitch
    this.u=this.v=this.time=0
    this.sx=yaw;this.sy=pitch;this.active=false;this.ready=true
    return this
  }
  advance(yaw,pitch,dt,soft=.54,damp=.48){
    if(!Number.isFinite(yaw+pitch+dt))return this.reset()
    if(!this.ready||dt<=0||dt>=.24)return this.reset(yaw,pitch)
    const x=this.yaw,y=this.pitch
    this.yaw=yaw;this.pitch=pitch
    // Fixed substeps, with piecewise linear interpolation of the incoming pose.
    // Even at >120 Hz, do not apply the same input twice.
    let elapsed=H-this.time
    const s=unit(soft),d=unit(damp)
    while(elapsed<=dt+1e-10){
      const f=Math.min(1,elapsed/dt)
      const a=x+(yaw-x)*f,b=y+(pitch-y)*f
      const u=this.u,v=this.v
      this.u+=.39*(clamp((a-this.sx)/H,-360,360)-u)
      this.v+=.39*(clamp((b-this.sy)/H,-235,235)-v)
      this.sx=a;this.sy=b
      if(this.active||Math.abs(this.u)+Math.abs(this.v)+Math.abs(u)+Math.abs(v)>1e-7){
        this.solve(this.u-u,this.v-v,s,d)
      }
      elapsed+=H
    }
    this.time=Math.max(0,dt+H-elapsed)
    return this
  }
  solve(du,dv,s,d){
    // Rest shape is the artist's equilibrium under gravity. Use the moving scalp's
    // frame: inertia from acceleration, air resistance from velocity.
    const wGain=1.37-.68*s,dGain=.6+.84*d
    for(const {u,v,k} of this.links){
      const x=H*(k*((v.x-v.ax)-(u.x-u.ax))+1.9*(v.vx-u.vx))
      const y=H*(k*((v.y-v.ay)-(u.y-u.ay))+1.9*(v.vy-u.vy))
      u.vx+=x;v.vx-=x;u.vy+=y;v.vy-=y
    }
    for(const g of this.guides){
      const pts=g.points
      const rate=2*Math.PI*g.hz*wGain,decay=Math.exp(-H*g.drag*dGain)
      const pan=g.pan*(du*.54+this.u*H*10.2)+g.side*(dv*.44+this.v*H*8.6)
      const nod=g.lift*(dv*.58+this.v*H*10.8)
      for(let i=1;i<pts.length;i++){
        const p=pts[i],gain=p.t*(.68+.32*p.t)
        const k=rate*rate*(1+.5*(1-p.t))
        p.ox=p.x;p.oy=p.y
        p.vx=decay*(p.vx-H*k*(p.x-p.ax)-gain*pan)
        p.vy=decay*(p.vy-H*k*(p.y-p.ay)+gain*nod)
        p.x+=H*p.vx;p.y+=H*p.vy
      }
    }
    let peak=0
    for(const g of this.guides){
      const pts=g.points,n=pts.length
      // Position based dynamics. Keep the rest curvature via second differences
      // and the length of each link via distance constraints. Index 0 is fixed.
      const bend=.024-.015*s
      for(let it=0;it<5;it++){
        for(let j=1;j<n-1;j++){
          const a=pts[j-1],b=pts[j],c=pts[j+1],r=bend/(5+a.mass)
          const dx=((a.x-a.ax)-2*(b.x-b.ax)+(c.x-c.ax))*r
          const dy=((a.y-a.ay)-2*(b.y-b.ay)+(c.y-c.ay))*r
          a.x-=dx*a.mass;a.y-=dy*a.mass;b.x+=2*dx;b.y+=2*dy;c.x-=dx;c.y-=dy
        }
        for(let j=1;j<n;j++){
          const i=it&1?n-j:j,a=pts[i-1],b=pts[i],x=b.x-a.x,y=b.y-a.y
          const f=(1-b.len/Math.max(1e-6,Math.sqrt(x*x+y*y)))/(1+a.mass)
          a.x+=x*f*a.mass;a.y+=y*f*a.mass;b.x-=x*f;b.y-=y*f
        }
      }
      // Limit large jumps from the tracking input. Restore exact arc length
      // root-to-tip, with a small per-segment bend limit to prevent inversion.
      for(let j=1;j<n;j++){
        const a=pts[j-1],b=pts[j],mx=b.x-b.ax,my=b.y-b.ay
        const r=Math.min(1,(g.limit*b.t)/Math.max(.00001,Math.sqrt(mx*mx+my*my)))
        const ex=b.ax-a.ax,ey=b.ay-a.ay
        const rx=b.ax+mx*r-a.x,ry=b.ay+my*r-a.y
        const z=clamp((ex*ry-ey*rx)/(b.len*Math.max(.001,Math.sqrt(rx*rx+ry*ry))),-.26,.26)
        const c=Math.sqrt(1-z*z)
        b.x=a.x+ex*c-ey*z;b.y=a.y+ey*c+ex*z
        b.vx=(b.x-b.ox)/H;b.vy=(b.y-b.oy)/H
        peak=Math.max(peak,Math.abs(b.x-b.ax),Math.abs(b.y-b.ay),.048*Math.abs(b.vx),.048*Math.abs(b.vy))
      }
    }
    this.active=peak>.004||Math.abs(this.u)+Math.abs(this.v)>.03
    if(!this.active)for(const g of this.guides)for(const p of g.points){p.x=p.ax;p.y=p.ay;p.vx=p.vy=0}
  }
}
const api={StrandMotion,step:H}
if(typeof module!=='undefined'&&module.exports)module.exports=api
else globalThis.StrandDynamics=api
})()
