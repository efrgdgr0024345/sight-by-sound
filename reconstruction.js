// Camera frame +X right, +Y down, +Z forward. Length is arbitrary throughout.
// No DOM, device, network or persistent storage dependencies.
export const frameSchema='sbs.observations/1'
export const sceneSchema='sbs.estimate/1'
const W=160,H=120
const moving=new Set(['person','dog','cat','bird','horse','car','bus','motorcycle','bicycle','truck'])
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const plus=(a,b,k=1)=>a.map((x,i)=>x+k*b[i])
const unit=a=>a.map(x=>x/Math.hypot(...a))
const mul=(R,p)=>R.map(row=>dot(row,p))
const transpose=R=>R.map((_,i)=>R.map(row=>row[i]))
const centre=p=>mul(transpose(p.R),p.t).map(x=>-x)
const camera=(p,v)=>plus(mul(p.R,v),p.t)
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]
const clamp=(v,l,h)=>Math.min(h,Math.max(l,v))
const identity=()=>({R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]})
const unproject=(p,uv,z)=>mul(transpose(p.R),sub([uv[0]*z,uv[1]*z,z],p.t))
function image(p,v){
  const [x,y,z]=camera(p,v)
  return z>.025?[x/z,y/z]:null
}
const ray=(pose,uv)=>unit(mul(transpose(pose.R),[...uv,1]))
const coords=p=>({x:p[0],y:-p[2],height:-p[1]})

export function validateFrame(frame){
  const {schema,seq,time,ratio,boxes,rgba,depth}=frame
  if(!['photo','live','replay'].includes(frame.source) || schema!==frameSchema || !Number.isSafeInteger(seq) || seq<1 || !Number.isSafeInteger(time) ||
    time<1 || time>8640000000000000 || !Number.isFinite(ratio) || ratio<.2 || ratio>5 ||
    !(rgba instanceof Uint8ClampedArray) || rgba.length!==W*H*4 ||
    (depth!=null && (!(depth instanceof Float32Array) || depth.length!==W*H || !depth.every(Number.isFinite))) ||
    !Array.isArray(boxes) || boxes.length>24 || boxes.some(b=>!b || typeof b.label!=='string' ||
      !b.label.trim() || b.label.length>60 || ![b.x,b.y,b.score,b.w,b.h].every(Number.isFinite) ||
      b.x<0 || b.x>1 || b.y<0 || b.y>1 || b.w<=0 || b.w>1.5 || b.h<=0 || b.h>1.5 ||
      b.score<0 || b.score>1))throw Error('Invalid observation frame.')
}

// Select a textured corner per tile. Keep an appearance descriptor, not the frame.
function features({rgba,boxes},uv){
  const gray=new Float32Array(W*H),result=[]
  for(let i=0;i<gray.length;i++)gray[i]=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])*.25
  const masks=boxes.filter(b=>moving.has(b.label))
  for(let ty=5;ty<H-5;ty+=8)for(let tx=5;tx<W-5;tx+=8){
    let best=420,x,y
    for(let j=ty;j<Math.min(H-5,ty+8);j++)for(let i=tx;i<Math.min(W-5,tx+8);i++){
      let xx=0,xy=0,yy=0
      for(const k of [-W-1,-W+1,W-1,W+1,0]){
        const idx=j*W+i+k,a=gray[idx+1]-gray[idx-1],b=gray[idx+W]-gray[idx-W]
        xx+=a*a;xy+=a*b;yy+=b*b
      }
      const quality=(xx*yy-xy*xy)/(xx+yy+1)
      if(quality>best){best=quality;x=i;y=j}
    }
    if(!x || masks.some(b=>Math.abs(b.x-x/W)<b.w/2+.025 && Math.abs(b.y-y/H)<b.h/2+.035))continue
    const desc=new Float32Array(49)
    let mean=0,n=0,sum=0
    for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++)mean+=(desc[n++]=gray[(y+j)*W+x+i])/49
    for(let i=0;i<49;i++){desc[i]-=mean;sum+=desc[i]**2}
    if(sum<1600)continue
    const norm=Math.sqrt(sum)
    for(let i=0;i<49;i++)desc[i]/=norm
    result.push({x,y,uv:uv(x/W,y/H),desc})
  }
  return result
}

function match(landmarks,features,pose,span){
  const unique=new Map()
  for(const l of landmarks){
    const predicted=image(pose,l.point)
    let best=.78,second=.68,hit
    for(const f of features){
      if(span<Infinity && (!predicted || Math.abs(predicted[0]-f.uv[0])>span ||
        Math.abs(predicted[1]-f.uv[1])>span))continue
      let score=0
      for(let k=0;k<49;k++)score+=l.desc[k]*f.desc[k]
      if(score>best){second=best;best=score;hit=f}
      else second=Math.max(score,second)
    }
    if(hit && best-second>.055 && best>(unique.get(hit)?.score??0))
      unique.set(hit,{f:hit,l,score:best,point:l.point,uv:hit.uv})
  }
  return [...unique.values()]
}

// Solve a six-parameter increment in the camera frame using robust reprojection error.
function solve(A){
  for(let i=0;i<6;i++){
    let pivot=i
    for(let j=i+1;j<6;j++)if(Math.abs(A[j][i])>Math.abs(A[pivot][i]))pivot=j
    const row=A[pivot]
    A[pivot]=A[i];A[i]=row
    const d=row[i]
    if(Math.abs(d)<1e-9)return null
    for(let k=i;k<=6;k++)row[k]/=d
    for(let j=0;j<6;j++)if(i!==j){
      const w=A[j][i]
      for(let k=i;k<=6;k++)A[j][k]-=w*row[k]
    }
  }
  return A.map(row=>row[6])
}
function update(p,[a,b,c,x,y,z]){
  const theta=Math.hypot(x,y,z)
  const s=theta?Math.sin(theta)/theta:1,d=theta?(1-Math.cos(theta))/(theta*theta):.5
  const R=[[1-d*(y*y+z*z),d*x*y-s*z,d*x*z+s*y],
    [d*x*y+s*z,1-d*(x*x+z*z),d*y*z-s*x],
    [d*x*z-s*y,d*y*z+s*x,1-d*(x*x+y*y)]]
  return {R:transpose(transpose(p.R).map(col=>mul(R,col))),t:plus(mul(R,p.t),[a,b,c])}
}
export function locate(previous,pairs){
  if(pairs.length<10)return null
  let p=previous
  for(let pass=0;pass<10;pass++){
    const A=Array.from({length:6},()=>new Float64Array(7))
    for(const {point,uv} of pairs){
      const [X,Y,Z]=camera(p,point)
      if(Z<.05)continue
      const x=X/Z,y=Y/Z,u=uv[0]-x,v=uv[1]-y
      const weight=1/(1+(u*u+v*v)/(pass<2?.005:.00025))
      for(const row of [[1/Z,0,-x/Z,-x*y,1+x*x,-y,u],[0,1/Z,-y/Z,-1-y*y,x*y,x,v]]){
        for(let i=0;i<6;i++)for(let j=0;j<7;j++)A[i][j]+=weight*row[i]*row[j]
      }
    }
    const step=solve(A)
    if(!step || !step.every(Number.isFinite) || Math.hypot(...step)>.7)return null
    p=update(p,step)
    if(Math.hypot(...step)<1e-6)break
  }
  const good=pairs.filter(({point,uv})=>{
    const guess=image(p,point)
    return guess && Math.hypot(...sub(guess,uv))<.023
  })
  const quadrants=new Set(good.map(({uv})=>(uv[0]>0?1:0)+(uv[1]>0?2:0)))
  if(good.length<10 || good.length<pairs.length*.52 || quadrants.size<3)return null
  return {pose:p,good}
}

// Closest point between two forward rays. Ignore near-parallel views and large gaps.
export function triangulate(a,u,b,v){
  const w=sub(b,a),c=dot(u,v),det=1-c*c
  if(det<.0025)return null
  const d=(dot(w,u)-c*dot(w,v))/det,e=c*d-dot(w,v)
  if(d<=0 || e<=0)return null
  const p=plus(a,u,d),q=plus(b,v,e)
  if(Math.hypot(...sub(p,q))>.025*Math.min(d,e))return null
  return plus(p,sub(q,p),.5)
}
function refine(l,eye,direction,time){
  l.time=time
  if(Math.hypot(...sub(eye,l.last))<.025)return
  const point=triangulate(l.eye,l.ray,eye,direction)
  if(!point || Math.hypot(...sub(l.point,point))>.6*Math.hypot(...sub(l.point,l.eye)))return
  l.point=plus(l.point,sub(point,l.point),1/Math.min(8,++l.views))
  l.last=eye
}

function depthReader(depth){
  if(!depth)return null
  const sorted=depth.slice().sort(),low=sorted[960],high=sorted[18240]
  if(high-low<.001)return null
  return (x,y)=>{
    const value=depth[clamp(Math.round(y),0,H-1)*W+clamp(Math.round(x),0,W-1)]
    // A bounded shape prior only. The model has no absolute scale or shift.
    return 1/(.55+.9*clamp((value-low)/(high-low),0,1))
  }
}

function objectsInFrame(boxes,uv,at,pose,eye,objects,seq,time,good){
  const used=new Set(),current=[]
  for(const b of boxes){
    if(moving.has(b.label) || b.score<.42)continue
    const middle=uv(b.x,b.y)
    const a=uv(b.x-b.w/2,b.y-b.h/2),c=uv(b.x+b.w/2,b.y+b.h/2)
    const support=good.filter(m=>Math.abs(m.uv[0]-middle[0])<(c[0]-a[0])*.38 &&
      Math.abs(m.uv[1]-middle[1])<(c[1]-a[1])*.38)
    const depths=support.map(m=>camera(pose,m.point)[2])
    const z=depths.length>=3?median(depths):at(b.x*W,b.y*H)
    const candidates=objects.filter(l=>l.name===b.label && !used.has(l)).map(l=>{
      const pred=image(pose,l.point)
      const dist=pred?Math.hypot(...sub(pred,middle)):Infinity
      return {l,dist}
    }).filter(({l,dist})=>dist<Math.min(.14,Math.max(.025,(c[0]-a[0])*.35)) &&
      Math.abs(camera(pose,l.point)[2]-z)<z*.55).sort((a,b)=>a.dist-b.dist)
    if(candidates.length>1 && candidates[1].dist-candidates[0].dist<.02)continue
    let obj=candidates[0]?.l
    const direction=ray(pose,middle)
    if(!obj){
      if(objects.length>=96)continue
      obj={name:b.label,id:objects.length+1,eye,last:eye,ray:direction,
        point:unproject(pose,middle,z),views:1,observations:0}
      objects.push(obj)
    }else{
      refine(obj,eye,direction,time)
      if(support.length>=3 && obj.views===1)
        obj.point=plus(obj.point,sub(unproject(pose,middle,z),obj.point),.25)
    }
    const distance=camera(pose,obj.point)[2]
    const clipped=b.x-b.w/2<.01 || b.x+b.w/2>.99 || b.y-b.h/2<.01 || b.y+b.h/2>.99
    if(!clipped && b.score>=.5){
      const k=1/Math.min(6,++obj.observations)
      obj.width=(obj.width??0)*(1-k)+(c[0]-a[0])*distance*k
      obj.size=(obj.size??0)*(1-k)+(c[1]-a[1])*distance*k
    }
    Object.assign(obj,{seq,time,score:b.score,clipped})
    used.add(obj);current.push({obj,b,z:distance})
  }
  return current
}

// Size priors produce an optional hypothesis, never a change of coordinate units.
export function sizeHints(current){
  const cups=current.filter(({b,obj})=>b.label==='cup' && !obj.clipped && b.h>=.06 && b.score>=.65)
  const hints=[]
  for(const {obj,b,z} of current){
    if(!['dining table','table'].includes(b.label) || b.score<.5 || obj.clipped)continue
    const related=cups.filter(c=>Math.abs(c.b.x-b.x)<b.w*.5 &&
      Math.abs(c.b.y+c.b.h*.5-(b.y-b.h*.5))<b.h*.55 && Math.abs(c.z/z-1)<.3)
    if(!related.length)continue
    const ratios=related.map(c=>obj.width/c.obj.size)
    hints.push({id:obj.id,cups:related.map(c=>c.obj.id),low:Math.min(...ratios)*.065,high:Math.max(...ratios)*.14})
  }
  return hints
}

// Only reproject landmarks actually matched in this view. Never draw a
// previously visible object through a wall or across a tracking interruption.
export function projections(scene){
  const {pose,ratio,matchedIds}=scene
  if(!pose || !ratio || scene.state==='lost' || !matchedIds)return []
  const ids=new Set(matchedIds),out=[]
  const fx=.8*Math.max(1,1/ratio),fy=fx*ratio
  for(const point of scene.points){
    if(point.source==='feature'? !ids.has(point.id) : point.source!=='object' || !point.visible)continue
    const uv=image(pose,[point.x,-point.height,-point.y])
    if(!uv)continue
    const x=.5+uv[0]*fx,y=.5+uv[1]*fy
    if(x>=0 && x<=1 && y>=0 && y<=1)
      out.push({x,y,id:point.id,label:point.source==='object'?point.name:null,refined:point.views>1})
  }
  return out
}

export function createReconstruction(seed={}){
  const keyframes=seed.keyframes??[identity()]
  let {pose=identity(),landmarks=[],objects=[],ratio,source,accepted=0,nextId=1}=seed
  let lastSeq=0,cameraKnown=false
  // Sequence numbers belong to the new feed. Old objects are never current.
  for(const item of [...landmarks,...objects])item.seq=0
  function process(frame){
    validateFrame(frame)
    const {seq,time,boxes}=frame
    if(seq<=lastSeq)throw Error('Out-of-order observation.')
    lastSeq=seq
    source??=frame.source
    if(frame.source!==source)throw Error('Source changed. Start a new map.')
    ratio??=frame.ratio
    if(Math.abs(frame.ratio/ratio-1)>.025)throw Error('View aspect changed. Start a new map.')
    // Approximate pinhole model. A longer-axis focal length of .8 image lengths.
    const fx=.8*Math.max(1,1/ratio),fy=fx*ratio
    const uv=(x,y)=>[(x-.5)/fx,(y-.5)/fy]
    const feats=features(frame,uv),depth=depthReader(frame.depth)
    let good=[]
    if(landmarks.length>=10){
      let fit=locate(pose,match(landmarks,feats,pose,.16))
      if(!fit){
        // A known view can be closer to an earlier pose than to the last accepted one.
        const wide=match(landmarks,feats,identity(),Infinity)
        const candidates=keyframes.map(p=>({p,votes:wide.filter(pair=>{
          const pred=image(p,pair.point)
          return pred && Math.hypot(...sub(pred,pair.uv))<.12
        }).length})).sort((a,b)=>b.votes-a.votes)
        for(const {p} of candidates.slice(0,3)){
          fit=locate(p,wide)
          if(fit)break
        }
      }
      if(!fit){
        cameraKnown=false
        return snapshot('lost',[],[])
      }
      pose=fit.pose
      good=fit.good
      if(accepted%6===0){
        keyframes.push(pose)
        if(keyframes.length>24)keyframes.splice(1,1)
      }
    }else if(accepted){
      // There was never enough texture to connect views. Replace the isolated image.
      objects=[];landmarks=[]
    }
    cameraKnown=true
    accepted++
    const eye=centre(pose),seen=new Set()
    const scale=depth && good.length?median(good.map(m=>camera(pose,m.point)[2]/depth(m.f.x,m.f.y))):1
    const at=(x,y)=>clamp(depth?depth(x,y)*scale:1,.1,10)
    for(const {l,f} of good){
      refine(l,eye,ray(pose,f.uv),time)
      l.seq=seq;seen.add(f)
    }
    const current=objectsInFrame(boxes,uv,at,pose,eye,objects,seq,time,good)
    for(const f of feats){
      if(seen.has(f) || good.some(m=>Math.hypot(m.f.x-f.x,m.f.y-f.y)<6))continue
      if(landmarks.length>=900)break
      landmarks.push({id:nextId++,desc:f.desc,eye,last:eye,ray:ray(pose,f.uv),
        point:unproject(pose,f.uv,at(f.x,f.y)),views:1,time,seq})
    }
    if(landmarks.length>720)landmarks=landmarks.sort((a,b)=>b.seq-a.seq || b.views-a.views).slice(0,680)
    return snapshot(good.length?'tracking':'initial',good,sizeHints(current))

    function snapshot(state,matches,hints){
      const points=[...objects,...landmarks].map(l=>({
        ...coords(l.point),id:l.id,name:l.name??'Visual feature',source:l.name?'object':'feature',
        views:l.views,time:l.time,...(l.name?{width:l.width??null,size:l.size??null,score:l.score,clipped:l.clipped,visible:l.seq===seq}:{})
      }))
      if(cameraKnown)points.push({...coords(centre(pose)),source:'camera',name:'Camera estimate',id:0,time,views:1})
      return {schema:sceneSchema,state,source,seq,accepted,time,ratio,matchedIds:matches.map(m=>m.l.id),matched:matches.length,depth:!!depth,
        // Row-major world-to-camera rotation and translation, in native camera axes.
        pose:cameraKnown?{R:pose.R.map(row=>[...row]),t:[...pose.t]}:null,
        direction:cameraKnown?coords(pose.R[2]):null,points,hints}
    }
  }
  process.checkpoint=()=>({pose,landmarks,objects,ratio,source,accepted,nextId,keyframes,id:seed.id})
  return process
}

// Only resume when a single saved area has strong geometrically consistent support.
// Unrelated or ambiguous views get their own coordinates.
export function resumeArea(frame,candidates){
  const fits=[]
  for(const seed of candidates){
    if(seed.source!=='live' || seed.landmarks.length<16 || Math.abs(frame.ratio/seed.ratio-1)>.025)continue
    const process=createReconstruction(seed),scene=process(frame)
    if(scene.state==='tracking' && scene.matched>=16)fits.push({process,scene})
  }
  if(fits.length===1)return fits[0]
  const process=createReconstruction()
  return {process,scene:process(frame)}
}

if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  let process
  self.onmessage=({data})=>{
    try{
      let scene
      if(!process)({process,scene}=resumeArea(data,data.source==='live'?data.candidates??[]:[]))
      else{
        scene=process(data)
        // After prolonged loss, try other saved views before opening a new area.
        // Keep the old map frozen if the new view has too little texture.
        if(scene.state==='lost' && data.persist && data.candidates){
          const next=resumeArea(data,data.candidates)
          if(next.process.checkpoint().landmarks.length>=16){
            process=next.process
            scene=next.scene
            scene.rebased=true
          }
        }
      }
      if(data.persist && data.source==='live' && scene.state!=='lost')scene.checkpoint=process.checkpoint()
      self.postMessage(scene)
    }
    catch(error){self.postMessage({error:error.message})}
  }
}
