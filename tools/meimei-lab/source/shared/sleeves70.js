// 襟から下の原画3枚を同じ座標で参照する。各行は正面の高さ、横原画の高さ、
// 正面・本人の右・本人の左の順に左端、左袖の縫い目、右袖の縫い目、右端。
// 側面の折り目は袖だけで使う。ポケットやボタンの絵は単一のまま。
const sleeveRows68=[
 [496,422,231,264,756,791,182,211,636,667,904,934,1350,1381],
 [554,472,239,266,758,783,188,211,636,657,901,932,1348,1372],
 [582,499,239,278,747,786,187,211,613,667,901,960,1355,1369],
 [620,530,225,292,734,799,178,217,591,673,892,982,1357,1380],
 [675,576,217,307,717,806,168,224,572,678,885,996,1354,1388],
 [725,619,213,320,702,806,166,231,562,676,890,1006,1346,1388],
 [768,658,216,332,692,811,165,242,559,679,885,1011,1340,1384],
 [811,692,215,340,686,811,164,249,557,680,882,1012,1335,1381],
 [855,732,212,342,681,805,165,250,555,673,885,1005,1328,1379],
 [886,760,210,340,685,805,159,253,560,672,887,1002,1326,1386],
 [925,793,210,334,689,816,154,260,565,676,884,1002,1324,1393],
 [983,841,206,334,689,817,156,255,566,681,880,1003,1329,1391],
 [1038,895,196,327,691,825,144,233,573,689,876,991,1340,1404],
 [1090,939,189,315,705,836,142,220,580,692,877,986,1353,1406],
 [1185,1022,184,285,733,841,135,205,599,698,877,978,1364,1412]]
function sleeves70(sides,src,size,height){
 const canvas=document.createElement('canvas')
 canvas.width=1536;canvas.height=1024
 const art=canvas.getContext('2d',{willReadFrequently:true})
 art.drawImage(sides,0,0,1536,1024)
 const data=art.getImageData(0,0,1536,1024).data
 const sm=x=>x<=0?0:x>=1?1:x*x*(3-2*x),scale=size/1024
 const mapped=[1,2].map(k=>{
   const out=src.slice()
   for(let y=Math.floor(530*scale);y<Math.min(height,1160*scale);y++){
     const Y=y/scale
     let j=1
     while(j<sleeveRows68.length-1&&sleeveRows68[j][0]<Y)j++
     const a=sleeveRows68[j-1],b=sleeveRows68[j],t=(Y-a[0])/(b[0]-a[0])
     const row=a.map((n,h)=>n+(b[h]-n)*t)
     const sy=row[1],v=sy|0,dy=sy-v
     for(let side=0;side<2;side++){
       const index=side?4:2,start=row[index],end=row[index+1],su=row[index+k*4],eu=row[index+1+k*4]
       const near=k===1?side:!side
       for(let x=Math.floor(start*scale);x<end*scale;x++){
         const n=(x+y*size)*4
         if(src[n+3]<200)continue
         const X=x/scale,f=(X-start)/(end-start),u0=su+(eu-su)*f
         const u=u0|0,dx=u0-u,i=4*(u+1536*v)
         const mask=sm((side?f:1-f)*8)*sm((side?1-f:f)*13)*sm((Y-535)/74)*sm((1158-Y)/83)
         const strength=mask*(near?.93:.81)
         if(!strength||data[i+3]<245)continue
         for(let h=0;h<3;h++){
           const A=i+h,B=A+6144
           const color=(data[A]*(1-dx)+data[A+4]*dx)*(1-dy)+(data[B]*(1-dx)+data[B+4]*dx)*dy
           out[n+h]+=strength*(color*src[n+3]/255-src[n+h])
         }
       }
     }
   }
   return out
 })
 canvas.width=canvas.height=0
 return mapped
}
