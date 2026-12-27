// 蝶タイ原稿を共通の布地座標とする。左右の袖ぐり、ラペル、中心線を対応させる。
// 行は 基準Y, 新Y, 袖ぐり左/右, 新袖ぐり左/右, ラペル左/右, 新ラペル左/右, シャツの半幅。
const cut25=[
 [445,445,427,610,427,610,464,573,464,573,44],
 [490,490,380,650,380,650,436,605,436,605,73],
 [550,550,267,758,272,753,410,630,410,629,84],
 [584,586,280,747,283,746,380,653,381,652,79],
 [615,616,292,736,293,734,355,675,356,674,75],
 [666,666,305,721,307,720,383,652,381,651,66],
 [710,708,317,708,316,715,409,627,408,627,63],
 [745,739,326,698,316,715,431,607,431,607,57],
 [778,766,335,690,323,706,454,587,453,586,45],
 [810,800,340,685,333,695,475,568,475,566,20],
 [850,840,346,678,350,676,502,544,502,544,0],
 [890,884,356,670,362,666,514,530,514,531,0],
 [925,924,364,664,370,657,491,554,491,554,0],
 [975,974,358,667,363,662,490,554,490,554,0],
 [1040,1038,339,687,335,690,465,568,465,568,0],
 [1100,1095,318,707,313,714,442,593,442,593,0],
 [1210,1206,293,731,289,736,455,584,455,584,0]]
function tailor25(canvas,image,base,size,height){
 const art=canvas.getContext('2d'),scale=size/1024,sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
 art.clearRect(0,0,size,height)
 art.drawImage(image,0,0,size,height)
 const tex=art.getImageData(0,0,size,height).data
 // 首元の衣装は独立した切り替え。胴体の陰影だけは連続的に変える。
 const tie=base.slice(),darts=new Int16Array(base.length)
 for(let y=Math.floor(449*scale);y<1200*scale;y++){
   const Y=(y+.5)/scale
   let n=1
   while(n<cut25.length-1&&cut25[n][0]<Y)n++
   const a=cut25[n-1],b=cut25[n],t=(Y-a[0])/(b[0]-a[0])
   const [,z,l,r,L,R,p,q,P,Q,shirt]=a.map((el,j)=>el+t*(b[j]-el))
   const gain=sm((Y-449)/20)*(1-sm((Y-970)/186))
   for(let x=Math.ceil(l*scale);x<r*scale;x++){
     const X=(x+.5)/scale,i=(y*size+x)*4
     if(base[i+3]<252)continue
     // 袖と輪郭は同じ絵を使い続ける。切替領域をネクタイ、シャツ、襟の内側に限定。
     const w=gain*sm((Math.min(X-l,r-X)-1.5)/10)*sm((Y-451)/18+(104-Math.abs(X-520))/21)
     if(w<.0001)continue
     const center=522,warp=(u,v,U,V)=>U+(V-U)*(X-u)/(v-u)
     const U=X<p?warp(l,p,L,P):X<center?warp(p,center,P,center):X<q?warp(center,q,center,Q):warp(q,r,Q,R)
     const V=Y+(z-Y)*sm((Math.min(X-l,r-X))/125)
     const u=U*scale-.5,v=V*scale-.5,ix=u|0,iy=v|0,dx=u-ix,dy=v-iy
     const k=4*(iy*size+ix)
     if(tex[k+3]<250||tex[k+7]<250||tex[k+3+4*size]<250||tex[k+7+4*size]<250)continue
     const neckwear=sm((shirt+10-Math.abs(X-520))/11)*sm((804-Y)/24)
     // パイピングと星、ベスト、ボタンは共通の線画。左右の身頃のダーツと陰影を移す。
     const panel=sm((Math.max(p-X,X-q)-7)/10)*sm((Y-614)/68)*(1-sm((Y-827)/89))
     const pocket=X>560?sm((Y-678)/16):1
     for(let c=0;c<3;c++){
       const j=k+c,h=j+4*size
       const value=(tex[j]*(1-dx)+tex[j+4]*dx)*(1-dy)+(tex[h]*(1-dx)+tex[h+4]*dx)*dy
       const delta=w*(value-base[i+c])
       tie[i+c]+=neckwear*delta
       darts[i+c]=Math.round(panel*pocket*(1-neckwear)*delta)
     }
   }
 }
 return {tie,darts}
}
