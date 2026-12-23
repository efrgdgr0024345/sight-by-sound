export const motionBuild=35
// Track textured patches across a short baseline. Local expansion is
// the fractional change in spacing between neighbouring tracks.
export const W = 160, H = 120
// One Lucas–Kanade refinement step recovers subpixel motion that the
// integer patch search loses when an object is small or growing slowly.
function refine(a,b,i,offset) {
  let xx=0,xy=0,yy=0,xt=0,yt=0
  for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++){
    const p=i+j*W+k,q=p+offset
    const gx=(a[p+1]-a[p-1]+b[q+1]-b[q-1])/4
    const gy=(a[p+W]-a[p-W]+b[q+W]-b[q-W])/4
    const t=a[p]-b[q]
    // So a sharp boundary does not drown out softer texture.
    const w=1/(1+(gx*gx+gy*gy)/900)
    xx+=w*gx*gx;xy+=w*gx*gy;yy+=w*gy*gy;xt+=w*gx*t;yt+=w*gy*t
  }
  // Skip flat and one-dimensional patches with ambiguous displacement.
  const det=xx*yy-xy*xy
  if(det<=.01*(xx+yy)**2)return null
  const u=(yy*xt-xy*yt)/det,v=(xx*yt-xy*xt)/det
  return u*u+v*v<=1?[u,v]:[0,0]
}

export function tracks(a,b) {
  const points = []
  for(let y=12;y<H-11;y+=6) for(let x=12;x<W-11;x+=6) {
    const i=y*W+x
    let contrast=0
    for(let j=-3;j<=3;j++) for(let k=-3;k<=3;k++)
      contrast+=Math.abs(a[i+j*W+k]-a[i])
    if(contrast<480) continue
    let best=Infinity, second=Infinity, dx,dy
    for(let v=-8;v<=8;v++) for(let u=-8;u<=8;u++) {
      let error=0
      const offset=v*W+u
      for(let j=-3;j<=3 && error<second;j++) {
        for(let p=i+j*W-3;p<=i+j*W+3;p++) error+=Math.abs(a[p]-b[p+offset])
      }
      if(error<best) {
        second=best; best=error; dx=u; dy=v
      } else if(error<second) second=error
    }
    if(best<900 && best<second*.92) {
      const refined=refine(a,b,i,dy*W+dx)
      if(refined)points.push({x,y,dx:dx+refined[0],dy:dy+refined[1]})
    }
  }
  return points
}

export function expansion(points, seconds) {
  const rates=[[],[],[]]
  for(const p of points) {
    let sum=0, weight=0, count=0
    for(const q of points) {
      const x=q.x-p.x, y=q.y-p.y, d=x*x+y*y
      if(d<36 || d>625) continue
      const u=q.dx-p.dx, v=q.dy-p.dy
      if(u*u+v*v>36) continue
      const distance=Math.sqrt(d)
      sum+=(x*u+y*v)/distance
      weight+=distance
      count++
    }
    if(count>=4) rates[Math.floor(p.x*3/W)].push(sum/weight/seconds)
  }
  // A wide object can straddle a boundary. Give more weight to the
  // zone carrying most of the expanding surface than to a narrow edge.
  const support=rates.map(r=>r.filter(value=>value>.14).length)
  const largest=Math.max(1,...support)
  return rates.map((r,zone)=>{
    // Require a cluster of expanding patches, not just one outlier.
    r.sort((a,b)=>b-a)
    const rate=r[Math.max(4,Math.floor(r.length*.24))] || 0
    const strength=Math.max(0,Math.min(1,(rate-.14)/.85))
    return strength*support[zone]/largest
  })
}

// Tap onset intervals in ms. A centred mono source is attenuated by
// sqrt(1/2) per ear by StereoPannerNode. Keep each ear below 0.31.
export function cue(level,side=0) {
  const intensity=Math.max(0,Math.min(1,level))
  const front=side===1
  const interval=front ? 580-420*intensity : 850-630*intensity
  const perEar=front ? .08+.23*intensity : .065+.215*intensity
  return {interval,gain:front?perEar*Math.SQRT2:perEar,perEar}
}

// A large central pattern can span all three zones. Small differences in
// patch counts should not switch an equally strong centre signal to one ear.
export function directionFor(levels) {
  const peak=Math.max(...levels)
  if(peak<=.08)return -1
  if(levels[1]>=peak*.85 || (levels[1]>=.35 && levels[1]>=peak*.7 && peak<.8))return 1
  return levels.indexOf(peak)
}

// Connect neighbouring high-contrast boundaries, including silhouettes
// with no texture inside. Coordinates refer to the displayed camera view.
export function contours(frame,smooth=false){
  const mask=new Uint8Array(frame.length), queue=new Int32Array(frame.length)
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
    const i=y*W+x
    const contrast=Math.abs(frame[i+1]-frame[i-1])+Math.abs(frame[i+W]-frame[i-W])
    if(smooth ? contrast<6 : contrast>64)mask[i]=1
  }
  const boxes=[]
  for(let i=W;i<frame.length-W;i++){
    if(!mask[i])continue
    let n=1,left=W,right=0,top=H,bottom=0
    mask[i]=0;queue[0]=i
    for(let j=0;j<n;j++){
      const p=queue[j],x=p%W,y=Math.floor(p/W)
      left=Math.min(left,x);right=Math.max(right,x)
      top=Math.min(top,y);bottom=Math.max(bottom,y)
      for(let row=p-W;row<=p+W;row+=W)for(let k=row-1;k<=row+1;k++){
        if(mask[k]){mask[k]=0;queue[n++]=k}
      }
    }
    const w=right-left+1,h=bottom-top+1
    if(w>=12 && h>=12 && (smooth ? n>w*h*.6 && w*h<W*H*.85 : n>=w+h && n<w*h*.65))
      boxes.push({x:(left+right)/2,y:(top+bottom)/2,w,h})
  }
  return boxes.sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,24)
}

export function edgeGrowth(before,after,seconds){
  const levels=[0,0,0], used=new Set()
  for(const b of after){
    let match, best=Infinity
    for(const a of before){
      if(used.has(a))continue
      const move=Math.hypot(a.x-b.x,a.y-b.y)
      const dw=b.w/a.w-1,dh=b.h/a.h-1
      if(move>9 || Math.max(Math.abs(dw),Math.abs(dh))>.4)continue
      const score=move+Math.abs(a.w-b.w)+Math.abs(a.h-b.h)
      if(score<best){match=a;best=score}
    }
    if(!match)continue
    used.add(match)
    b.moving=boxMoved(b,match)
    b.id=match.id
    b.dx=b.x-match.x
    b.dy=b.y-match.y
    const dx=b.w/match.w-1,dy=b.h/match.h-1
    if(dx>=0 && dy>=0)b.previousGrowth=match.growthAge
    if(dx<=0 || dy<=0 || Math.abs(dx-dy)>.13)continue
    const zone=Math.floor(b.x*3/W)
    const rate=(dx+dy)/(2*seconds)
    b.rate=rate
    levels[zone]=Math.max(levels[zone],Math.min(1,(rate-.14)/.85))
  }
  return levels
}

// Run inference in a dedicated worker. No video frames are sent to a server.
if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  const modelURL='https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx'
  let ort, model
  self.onmessage=async({data})=>{
    try{
      if(data==='init'){
        ort=await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs')
        ort.env.wasm.numThreads=1
        const response=await fetch(modelURL)
        if(!response.ok)throw Error('Model unavailable')
        const bytes=await response.arrayBuffer()
        const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
        const hash=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')
        if(hash!=='fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d')throw Error('Model checksum mismatch')
        model=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']})
        self.postMessage('ready')
        return
      }
      const start=performance.now(),width=224,height=168,n=width*height
      const input=new Float32Array(n*3)
      const mean=[.485,.456,.406],std=[.229,.224,.225]
      for(let i=0;i<n;i++){
        const y=Math.floor(Math.floor(i/width)*H/height)
        const x=Math.floor((i%width)*W/width)
        const p=4*(y*W+x)
        for(let c=0;c<3;c++)input[c*n+i]=(data[p+c]/255-mean[c])/std[c]
      }
      const outputs=await model.run({pixel_values:new ort.Tensor('float32',input,[1,3,height,width])})
      const depth=outputs[model.outputNames[0]].data
      const values=new Float32Array(W*H)
      for(let i=0;i<values.length;i++){
        values[i]=depth[Math.floor(Math.floor(i/W)*height/H)*width+Math.floor(i%W*width/W)]
      }
      self.postMessage({values,ms:Math.round(performance.now()-start)},[values.buffer])
    }catch(error){console.error(error);self.postMessage('error')}
  }
}

// Screen-wide checks need distributed matches. Avoid treating a small
// target crossing a zone boundary as global camera motion.
function sceneFilter(a,b,points){
  let brighter=0,darker=0
  for(let i=0;i<a.length;i++){
    if(b[i]-a[i]>3)brighter++
    if(a[i]-b[i]>3)darker++
  }
  if(Math.max(brighter,darker)>a.length*.45 && Math.min(brighter,darker)<a.length*.04)
    return 'Lighting shift'
  if(points.length<32)return ''
  const zones=[0,0,0]
  for(const p of points)zones[Math.floor(p.x*3/W)]++
  if(Math.min(...zones)<5)return ''
  // With a 45° downward pitch the forward vanishing point is above
  // the frame. Look for distributed motion away from that point.
  const floor=points.filter(p=>p.dy>.5 &&
    Math.abs(p.dx-(p.x-W/2)*p.dy/(p.y-H/2+100))<.8)
  if(floor.length>points.length*.35 && floor.filter(p=>p.x<W/3).length>=5 &&
     floor.filter(p=>p.x>2*W/3).length>=5)return 'Floor-like motion'
  const median=values=>values.sort((x,y)=>x-y)[Math.floor(values.length/2)]
  const dx=median(points.map(p=>p.dx)),dy=median(points.map(p=>p.dy))
  let aligned=0,inward=0,outer=0
  for(const p of points){
    const u=p.dx-dx,v=p.dy-dy,x=p.x-W/2,y=p.y-H/2
    if(u*u+v*v<.49)aligned++
    const d=x*x+y*y
    if(d<400)continue
    outer++
    if(x*u+y*v<-.012*d)inward++
  }
  if(outer>=20 && inward>outer*.65)return 'Scene receding'
  if(aligned>points.length*.75 && Math.hypot(dx,dy)>.15)return 'Shared camera movement'
  return ''
}

export function createDetector(){
  let previous=[], prior=[0,0,0], nextId=1, lastFloor=false, floorHold=0
  return (a,b,points,boxes,seconds)=>{
    let filter=seconds>.4?'Frame gap':sceneFilter(a,b,points)
    // Keep a floor estimate across short gaps in the feature matches.
    if(filter==='Floor-like motion')floorHold=2
    else if(floorHold>0){
      floorHold--
      if(!filter && points.length>=32)filter='Floor-like motion'
    }
    const floor=filter==='Floor-like motion'
    // A textured floor can merge outlines into one large component.
    // Look for connected smooth interiors on the moving floor or
    // when low contrast leaves neither edges nor textured features.
    if(floor || (!boxes.length && points.length<5))
      boxes.splice(0,boxes.length,...contours(b,true))
    if(lastFloor!==floor){previous=[];prior=[0,0,0]}
    lastFloor=floor
    const edges=edgeGrowth(previous,boxes,seconds)
    for(const box of boxes)box.id??=nextId++
    previous=boxes
    const flow=floor?[0,0,0]:expansion(points,seconds)
    const raw=flow.map((v,i)=>filter && !floor?0:Math.max(v,edges[i]))
    // A small outline may only grow by one pixel every few frames.
    // Count repeated growth on the same ID, clearing on retreat.
    const repeated=[false,false,false]
    for(const box of boxes){
      const before=box.previousGrowth
      if(box.rate>.14 && before!=null && before<3)repeated[Math.floor(box.x*3/W)]=true
      box.growthAge=filter && !floor?4:box.rate>.14?0:(before??3)+1
    }
    const levels=raw.map((v,i)=>v>.08 && (prior[i]>.08 || repeated[i])?
      (prior[i]>.08?v*.7+prior[i]*.3:v):0)
    prior=raw
    const zone=directionFor(levels)
    const level=levels[zone]||0
    let reason=filter || (Math.max(...raw)>.08?'Confirming growth':
      points.length<5 && !boxes.length?'Too little detail':'No consistent approach')
    if(zone>=0){
      const box=boxes.filter(b=>Math.floor(b.x*3/W)===zone && b.rate>0)
        .sort((a,b)=>b.rate-a.rate)[0]
      reason=box && edges[zone]>=flow[zone]?
        'Outline #'+box.id+' expanding '+Math.round(box.rate*100)+'%/s':'Expanding feature spacing'
    }
    return {zone,level,reason}
  }
}

// Match detections in display coordinates, independent of result ordering.
function overlap(a,b){
  const extent=(d,u,v)=>Math.max(0,Math.min(u,v,(u+v)/2-Math.abs(d)))
  const area=extent(a.x-b.x,a.w,b.w)*extent(a.y-b.y,a.h,b.h)
  return area/(a.w*a.h+b.w*b.h-area)
}

// A category is only a suggestion. Keep raw boxes available to warnings
// even when a name fails the repeat, overlap or independent model checks.
export function supportedLabel(box,checks){
  if(!(box.repeats>=2) || box.score<.52)return false
  if(!checks)return box.score>=.7 && box.repeats>=3
  return checks.some(other=>other.kind===box.kind && other.score>=.5 && overlap(box,other)>.45)
}

export function createBoxTracker(){
  let previous=[],nextId=1
  return (boxes,now)=>{
    const pairs=[]
    for(const box of boxes){
      for(const old of previous){
        if(box.kind!==old.kind || now-old.time>500 || now<=old.time)continue
        const score=overlap(box,old)
        if(score>.4)pairs.push({box,old,score})
      }
    }
    const matches=new Map(),used=new Set()
    for(const {box,old} of pairs.sort((a,b)=>b.score-a.score)){
      if(matches.has(box)||used.has(old))continue
      matches.set(box,old)
      used.add(old)
    }
    const levels=[0,0,0]
    for(const box of boxes){
      const old=matches.get(box)
      box.id=old?.id??nextId++
      box.time=now
      box.repeats=box.score>=.52?(old?.repeats??0)+1:0
      box.rate=0
      const sample={w:box.w,h:box.h,time:now}
      box.history=[sample]
      if(!old)continue
      box.moving=boxMoved(box,old)
      // Use linear scale so doubling area does not count as doubling size.
      const scale=(a,b)=>Math.sqrt(a.w*a.h/(b.w*b.h))
      const change=scale(box,old)
      if(change<.97 || change>1.38)continue
      box.history=old.history.filter(s=>now-s.time<=900).slice(-3).concat(sample)
      if(box.history.length<3 || change<1.012)continue
      const first=box.history[0]
      if(scale(old,box.history.at(-3))<1.015 || scale(old,first)<1.025 || box.w<first.w*1.03 || box.h<first.h*1.03)continue
      const growth=scale(box,first)-1
      const rate=growth*1000/(now-first.time)
      if(growth<.07 || rate<.14)continue
      box.rate=rate
      const zone=Math.max(0,Math.min(2,Math.floor(box.x*3/W)))
      levels[zone]=Math.max(levels[zone],Math.min(1,rate))
    }
    previous=boxes
    const zone=directionFor(levels)
    const reason=zone>=0?'Box expanding '+Math.round(levels[zone]*100)+'%/s'+(levels[zone]===1?'+':''):
      boxes.length?'No sustained box growth':'No objects detected'
    return {zone,level:levels[zone]||0,reason}
  }
}

// Movement here is relative to the image. Ignore small detector jitter.
function boxMoved(box,old){
  return Math.hypot(box.x-old.x,box.y-old.y)>1.5 ||
    Math.abs(box.w/old.w-1)>.04 || Math.abs(box.h/old.h-1)>.04
}

export function boxState(box,target){
  if(target>=0 && box.rate>=.14 && Math.floor(box.x*3/W)===target)return 'approach'
  if(box.moving==null)return 'new'
  return box.moving || box.rate>0 ? 'moving' : 'still'
}

// Map an image quadrilateral onto a measured rectangular floor patch.
// The four image points correspond to the plan's TL, TR, BR and BL corners.
// Only valid while the camera pose stays fixed and the point lies on the floor.
export function floorProjection(corners){
  if(corners.length!==4)return null
  const cross=corners.map(([x,y],i)=>{
    const [u,v]=corners[(i+1)%4],[a,b]=corners[(i+2)%4]
    return (u-x)*(b-y)-(v-y)*(a-x)
  })
  if(!cross.every(n=>n>.002))return null
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=corners
  const a=x1-x2,b=x3-x2,c=x0-x1+x2-x3
  const d=y1-y2,e=y3-y2,f=y0-y1+y2-y3
  const g=(c*e-b*f)/(a*e-b*d),h=(a*f-c*d)/(a*e-b*d)
  return (x,y)=>{
    const u=x1-x0+g*(x1-x),v=x3-x0+h*(x3-x)
    const r=y1-y0+g*(y1-y),s=y3-y0+h*(y3-y)
    const det=u*s-v*r
    if(Math.abs(det)<1e-9)return null
    const X=((x-x0)*s-(y-y0)*v)/det,Y=(u*(y-y0)-r*(x-x0))/det
    if(X<0 || X>1 || Y<0 || Y>1)return null
    return [X,Y]
  }
}
