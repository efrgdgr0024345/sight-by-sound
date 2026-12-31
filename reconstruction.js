import {readAttitude} from './map-location.js?v=42'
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
  if(frame.attitude!=null && !readAttitude(frame.attitude))throw Error('Invalid camera orientation.')
  if(!['photo','live','replay'].includes(frame.source) || schema!==frameSchema || !Number.isSafeInteger(seq) || seq<1 || !Number.isSafeInteger(time) ||
    time<1 || time>8640000000000000 || !Number.isFinite(ratio) || ratio<.2 || ratio>5 ||
    !(rgba instanceof Uint8ClampedArray) || rgba.length!==W*H*4 ||
    (depth!=null && (!(depth instanceof Float32Array) || depth.length!==W*H || !depth.every(Number.isFinite))) ||
    !Array.isArray(boxes) || boxes.length>24 || boxes.some(b=>!b || typeof b.label!=='string' ||
      !b.label.trim() || b.label.length>60 || ![b.x,b.y,b.score,b.w,b.h].every(Number.isFinite) ||
      b.x<0 || b.x>1 || b.y<0 || b.y>1 || b.w<=0 || b.w>1.5 || b.h<=0 || b.h>1.5 ||
      b.score<0 || b.score>1))throw Error('Invalid observation frame.')
}

// Look for sustained contrast across rays leaving a patch. Opposing arms
// describe one straight boundary. Non-collinear arms indicate a junction.
const arms=Array.from({length:16},(_,i)=>{
  const a=i*Math.PI/8,c=Math.cos(a),s=Math.sin(a)
  return [2,3,4,5].map(r=>[-1,1].map(side=>
    Math.round(r*c-side*s*1.5)+W*Math.round(r*s+side*c*1.5)))
})
function boundary(gray,x,y){
  const base=y*W+x,lines=[]
  for(let i=0;i<arms.length;i++){
    let sign=0
    for(const [a,b] of arms[i]){
      const diff=gray[base+a]-gray[base+b]
      if(Math.abs(diff)<24 || sign*diff<0){sign=0;break}
      sign=diff
    }
    if(!sign)continue
    for(const j of lines){
      const angle=(i-j)%8
      if(angle>=3 && angle<=5)return 'corner'
    }
    lines.push(i)
  }
  return lines.some(i=>lines.includes(i+8))?'edge':null
}

// A line between two corners has to sit on contrast in the picture.
// Four of seven samples must agree which side is darker. A short gap can fail.
// A blank floor, or a line that only crosses an edge, does not pass.
export function lineSupported(gray, ax, ay, bx, by){
  const dx=bx-ax, dy=by-ay, len=Math.hypot(dx, dy)
  if(len<4) return false
  const nx=-dy/len, ny=dx/len, diffs=[]
  let samples=0
  for(let step=2; step<=8; step++){
    const t=step/10, x=ax+dx*t, y=ay+dy*t
    const x1=Math.round(x+nx*2), y1=Math.round(y+ny*2)
    const x2=Math.round(x-nx*2), y2=Math.round(y-ny*2)
    if(x1<0 || y1<0 || x2<0 || y2<0 || x1>=W || y1>=H || x2>=W || y2>=H) continue
    samples++
    diffs.push(gray[y1*W+x1]-gray[y2*W+x2])
  }
  const strong=diffs.filter(diff=>Math.abs(diff)>=16)
  if(samples<5 || strong.length<4) return false
  const positive=strong.filter(diff=>diff>0).length
  const sign=positive>=strong.length-positive ? 1 : -1
  const hits=strong.filter(diff=>diff*sign>0).length
  return hits>=4 && hits*2>=samples
}

// Inverse depth on a plane is linear in image coordinates. Fit the lower
// field robustly, excluding detected objects and checking spread in both axes.
// A sloping tabletop can still imitate a floor without gravity or metric depth.
function floorFit(boxes,uv,at,pose,eye,objects,seq){
  const samples=[]
  for(let y=70;y<=115;y+=5)for(let x=8;x<=152;x+=8){
    if(boxes.some(b=>Math.abs(x/W-b.x)<b.w/2+.02 && Math.abs(y/H-b.y)<b.h/2+.02))continue
    const [u,v]=uv(x/W,y/H)
    samples.push({u,v,z:1/at(x,y),x,y})
  }
  if(samples.length<55)return
  function fit(rows){
    let x=0,y=0,z=0
    for(const p of rows){x+=p.u;y+=p.v;z+=p.z}
    x/=rows.length;y/=rows.length;z/=rows.length
    let xx=0,xy=0,yy=0,xz=0,yz=0
    for(const p of rows){
      const u=p.u-x,v=p.v-y,w=p.z-z
      xx+=u*u;xy+=u*v;yy+=v*v;xz+=u*w;yz+=v*w
    }
    const d=xx*yy-xy*xy
    if(d<1e-10)return
    const a=(yy*xz-xy*yz)/d,b=(xx*yz-xy*xz)/d
    return [a,b,z-a*x-b*y]
  }
  let best=[]
  // Deterministic hypotheses keep replay repeatable.
  let seed=37
  const pick=()=>samples[(seed=seed*16807%2147483647)%samples.length]
  for(let i=0;i<56;i++){
    const plane=fit([pick(),pick(),pick()])
    if(!plane)continue
    const [a,b,c]=plane
    if(b<=0 || Math.abs(a)>b*.75 || c<-.15*b || c>1.7*b)continue
    const inliers=samples.filter(p=>Math.abs(a*p.u+b*p.v+c-p.z)<p.z*.045)
    if(inliers.length>best.length)best=inliers
  }
  if(best.length<Math.max(48,samples.length*.55) ||
    best.filter(p=>p.y>=105).length<10 || best.filter(p=>p.y<=85).length<10 ||
    best.filter(p=>p.x<55).length<8 || best.filter(p=>p.x>105).length<8)return
  const result=fit(best)
  if(!result)return
  const [a,b,c]=result,k=Math.hypot(a,b,c)
  if(b/k<.5 || Math.abs(a)>b*.75 || c<-.15*b || c>1.7*b)return
  const n=mul(transpose(pose.R),[a/k,b/k,c/k])
  // A candidate passing close to a recently seen desktop item is ambiguous.
  // Suppress that fit rather than presenting a work surface as the ground.
  const offset=1/k+dot(n,eye)
  if(objects.some(o=>o.seq>0 && seq-o.seq<=6 && o.score>=.5 &&
    ['laptop','keyboard','mouse','cup','table','dining table'].includes(o.name) &&
    (offset-dot(n,o.point))*k<.4))return
  return {normal:[n[0],-n[2],-n[1]],offset,views:1}
}

function agreeFloor(last,next,eye){
  if(!last || !next)return next
  const position=[eye[0],-eye[2],-eye[1]]
  const height=f=>f.offset-dot(f.normal,position)
  if(dot(last.normal,next.normal)<.98 || Math.abs(height(last)-height(next))>.18*height(next))return next
  const weight=1/Math.min(12,last.views+1)
  const normal=unit(plus(last.normal,sub(next.normal,last.normal),weight))
  return {normal,offset:dot(normal,position)+height(last)*(1-weight)+height(next)*weight,views:last.views+1}
}

// Select a textured corner per tile. Keep an appearance descriptor, not the frame.
function features({rgba,boxes},uv){
  const gray=new Float32Array(W*H),result=[],edges=[]
  for(let i=0;i<gray.length;i++)gray[i]=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])*.25
  const masks=boxes.filter(b=>moving.has(b.label))
  for(let ty=5;ty<H-5;ty+=8)for(let tx=5;tx<W-5;tx+=8){
    let best=420,x,y,strength=11000,ex,ey
    for(let j=ty;j<Math.min(H-5,ty+8);j++)for(let i=tx;i<Math.min(W-5,tx+8);i++){
      let xx=0,xy=0,yy=0
      for(const k of [-W-1,-W+1,W-1,W+1,0]){
        const idx=j*W+i+k,a=gray[idx+1]-gray[idx-1],b=gray[idx+W]-gray[idx-W]
        xx+=a*a;xy+=a*b;yy+=b*b
      }
      const quality=(xx*yy-xy*xy)/(xx+yy+1)
      if(xx+yy>strength){strength=xx+yy;ex=i;ey=j}
      if(quality>best){best=quality;x=i;y=j}
    }
    // A plain edge has no unique position along its length. Map it, but
    // never let it vote for pose or count as an independent match.
    if(!x && ex){x=ex;y=ey}
    if(!x || masks.some(b=>Math.abs(b.x-x/W)<b.w/2+.025 && Math.abs(b.y-y/H)<b.h/2+.035))continue
    const kind=boundary(gray,x,y)
    if(best===420){
      if(kind)edges.push({x,y,uv:uv(x/W,y/H),kind})
      continue
    }
    const desc=new Float32Array(49)
    let mean=0,n=0,sum=0
    for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++)mean+=(desc[n++]=gray[(y+j)*W+x+i])/49
    for(let i=0;i<49;i++){desc[i]-=mean;sum+=desc[i]**2}
    if(sum<1600)continue
    const norm=Math.sqrt(sum)
    for(let i=0;i<49;i++)desc[i]/=norm
    result.push({x,y,uv:uv(x/W,y/H),desc,kind})
  }
  return {feats:result,edges,gray}
}

// Re-find each resolved landmark on the *current* detector pixels. A delayed
// worker result never paints its old coordinates on the live video. Candidate
// features are available for diagnosis, separately from matched landmarks.
export function liveOverlay(frame,recent=[],scene=null,showCandidates=false,mirror=false,previousAxes=null){
  const {feats,edges,gray}=features(frame,()=>null)
  const dots=[],byId=new Map()
  const axes=frame.attitude
  let delta
  if(recent.length && previousAxes && axes){
    // Predict where to search for the old IDs between slower 3D updates.
    // A predicted pixel is never itself displayed or saved.
    if(previousAxes[3]!==axes[3] || previousAxes[4]!==axes[4])recent=[]
    else{
      const turn=product(transpose(cameraAxes(axes)),cameraAxes(previousAxes))
      const degrees=rotationError(turn,identity().R)
      if(degrees>18)recent=[]
      else if(degrees>.25){
        delta=turn
        const fx=.8*W*Math.max(1,1/frame.ratio),fy=.8*H*Math.max(1,frame.ratio)
        recent=recent.map(([x,y,desc,id])=>{
          const [u,v,z]=mul(delta,[(x-W/2)/fx,(y-H/2)/fy,1])
          return [W/2+fx*u/z,H/2+fy*v/z,desc,id]
        })
      }
    }
  }
  for(const f of [...feats,...edges]){
    const type=f.kind==='corner'?1:f.kind==='edge'?2:0
    const patch=f.desc && (delta?turnedPatch(gray,f,delta,frame.ratio,frame.ratio):f.desc)
    const hit=patch && recent.find(([x,y,desc,id])=>{
      if(Math.abs(f.x-x)>2 || Math.abs(f.y-y)>2 || byId.has(id))return false
      let score=0
      for(let i=0;i<49;i++)score+=patch[i]*desc[i]
      return score>.9
    })
    if(hit)byId.set(hit[3],f)
    if(hit || showCandidates)dots.push([mirror?W-1-f.x:f.x,f.y,type+(hit?3:0)])
  }
  const lines=[],shapes=[],points=new Map(),supported=new Set()
  const mark=(id,f)=>{
    if(!points.has(id))points.set(id,{id,x:(mirror?W-1-f.x:f.x)/W,y:f.y/H})
    return points.get(id)
  }
  const key=(a,b)=>a<b?a+':'+b:b+':'+a
  for(const {a,b,tier} of scene?.edges??[]){
    const u=byId.get(a),v=byId.get(b)
    if(!u || !v || !lineSupported(gray,u.x,u.y,v.x,v.y))continue
    const left=mark(a,u),right=mark(b,v)
    for(const end of [left,right])end.structure=Math.max(tier,end.structure??0)
    lines.push({a:left,b:right,tier})
    supported.add(key(a,b))
  }
  for(const loop of scene?.structure?.loops??[]){
    if(!loop.every((id,i)=>supported.has(key(id,loop[(i+1)%loop.length]))))continue
    const poly=loop.map(id=>points.get(id))
    shapes.push({points:poly,tier:Math.min(...poly.map(p=>p.structure))})
  }
  return {dots,model:lines.length?{points:[...points.values()],lines,shapes}:null}
}

export function liveFeatures(frame,recent=[]){
  return liveOverlay(frame,recent,null,true).dots
}

// DeviceOrientation uses intrinsic Z-X-Y rotations. Convert the screen-aligned
// rear camera (right, down, forward) to the device's orientation reference.
export function cameraAxes([a,b,g,s]){
  const [z,x,y,r]=[a,b,g,-s].map(v=>v*Math.PI/180)
  const c=Math.cos,t=Math.sin
  const Z=d=>[[c(d),-t(d),0],[t(d),c(d),0],[0,0,1]]
  const X=[[1,0,0],[0,c(x),-t(x)],[0,t(x),c(x)]]
  const Y=[[c(y),0,t(y)],[0,1,0],[-t(y),0,c(y)]]
  return [Z(z),X,Y,Z(r),[[1,0,0],[0,-1,0],[0,0,-1]]].reduce(product)
}
function product(A,B){
  return transpose(transpose(B).map(col=>mul(A,col)))
}

// World +Y is down. Use only gravity to level a new area. Keep yaw local,
// and leave nearly vertical cameras in the original first-view frame.
export function levelRotation(axes){
  const down=cameraAxes(axes)[2].map(v=>-v)
  if(Math.hypot(down[0],down[1])<.2)return null
  const right=unit([down[1],-down[0],0])
  const forward=[right[1]*down[2],-right[0]*down[2],right[0]*down[1]-right[1]*down[0]]
  return transpose([right,down,forward])
}

function rotationError(A,B){
  const trace=A.reduce((sum,row,i)=>sum+dot(row,B[i]),0)
  return Math.acos(clamp((trace-1)/2,-1,1))*180/Math.PI
}

// Re-sample the current patch in the previous image's axes. This accounts
// for the non-square pixels introduced by resizing both frames to 160 × 120.
function turnedPatch(gray,f,delta,ratio,previous){
  const ax=.8*W*Math.max(1,1/ratio),ay=.8*H*Math.max(1,ratio)
  const bx=.8*W*Math.max(1,1/previous),by=.8*H*Math.max(1,previous)
  const du=(f.x-W/2)/ax,dv=(f.y-H/2)/ay
  const z=delta[0][2]*du+delta[1][2]*dv+delta[2][2]
  if(z<=.05)return
  const desc=new Float32Array(49)
  let avg=0,sum=0,k=0
  for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++){
    const dz=z*(delta[2][0]*i/bx+delta[2][1]*j/by)
    const x=W/2+ax*(du+z*(delta[0][0]*i/bx+delta[0][1]*j/by))/(1+dz)
    const y=H/2+ay*(dv+z*(delta[1][0]*i/bx+delta[1][1]*j/by))/(1+dz)
    if(x<0 || y<0 || x>=W-1 || y>=H-1)return
    const u=x%1,v=y%1,n=Math.floor(x)+W*Math.floor(y)
    const value=(1-v)*((1-u)*gray[n]+u*gray[n+1])+v*((1-u)*gray[n+W]+u*gray[n+W+1])
    desc[k++]=value
    avg+=value/49
  }
  for(let i=0;i<49;i++){desc[i]-=avg;sum+=desc[i]**2}
  if(sum<1600)return
  const norm=Math.sqrt(sum)
  for(let i=0;i<49;i++)desc[i]/=norm
  return desc
}

// During a pan the most recent view usually has the best appearance match.
// Find a shared displacement, then require a camera fit over three quadrants.
// Multiple similar patches must not vote for the same landmark.
function panFit(previous,pose,feats){
  const pairs=match(previous.patches,feats,pose,.32)
  if(pairs.length<14)return
  const shifts=pairs.map(m=>sub(m.uv,image(pose,m.point)))
  let group=[]
  for(const v of shifts){
    const close=pairs.filter((_,i)=>(v[0]-shifts[i][0])**2+(v[1]-shifts[i][1])**2<.06**2)
    if(close.length>group.length)group=close
  }
  if(group.length<14 || group.length<pairs.length*.22)return
  const fit=locate(pose,group)
  if(!fit || fit.good.length<14 || fit.good.length<group.length*.72)return
  for(const m of fit.good)m.l=m.l.landmark
  return fit
}

function rotationFit(previous,pose,frame,feats,gray,delta){
  // Rotate both R and t to keep the optical centre fixed. Only a visual
  // solution with additional image displacement can translate the camera.
  const guess={R:product(delta,pose.R),t:mul(delta,pose.t)}
  const rotated=[]
  for(const f of feats){
    const desc=turnedPatch(gray,f,delta,frame.ratio,previous.ratio)
    if(desc)rotated.push({...f,desc,original:f})
  }
  const pairs=match(previous.patches,rotated,guess,.12)
  const fit=locate(guess,pairs)
  if(!fit)return
  const errors=fit.good.map(m=>{
    const q=image(guess,m.point)
    return q?Math.hypot(...sub(q,m.uv)):Infinity
  })
  // Sub-pixel residuals do not justify inventing parallax from solver noise.
  if(median(errors)<.008 && errors[Math.floor(.85*errors.length)]<.016){
    fit.pose=guess
    fit.good=fit.good.filter(m=>{
      const q=image(guess,m.point)
      return q && Math.hypot(...sub(q,m.uv))<.023
    })
    if(!distributed(fit.good,pairs.length))return
  }
  for(const m of fit.good){m.f=m.f.original;m.l=m.l.landmark}
  return fit
}

function tryTurn(previous,pose,frame,feats,gray){
  if(!previous || previous.patches.length<10)return
  const pan=panFit(previous,pose,feats)
  if(pan)return pan
  const turns=[]
  if(Math.abs(frame.ratio/previous.ratio-1)>.025)turns.push(identity().R)
  // A locked display, a rotated video track or missing permissions can
  // leave the image itself sideways. Test visual quarter turns either way.
  for(const s of [1,-1])turns.push([[0,-s,0],[s,0,0],[0,0,1]])
  turns.push([[-1,0,0],[0,-1,0],[0,0,1]])
  // Moderate handheld roll can leave the display and aspect unchanged.
  // Limit the fallback to nearby angles and insist on the same visual fit.
  for(const degrees of [20,-20,40,-40]){
    const r=degrees*Math.PI/180,c=Math.cos(r),s=Math.sin(r)
    turns.push([[c,-s,0],[s,c,0],[0,0,1]])
  }
  for(const delta of turns){
    const fit=rotationFit(previous,pose,frame,feats,gray,delta)
    if(fit)return fit
  }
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
function distributed(good,total){
  const quadrants=new Set(good.map(({uv})=>(uv[0]>0?1:0)+(uv[1]>0?2:0)))
  return good.length>=10 && good.length>=total*.52 && quadrants.size>=3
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
  if(!distributed(good,pairs.length))return null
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
  // A unit-depth seed is a tracking aid only. Its first successful
  // triangulation must not average with the arbitrary starting plane.
  l.views++
  l.point=l.pending?point:plus(l.point,sub(point,l.point),1/Math.min(8,l.views))
  l.pending=false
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

function objectsInFrame(boxes,uv,at,pose,eye,objects,seq,time,good,depth){
  const used=new Set(),current=[]
  for(const b of boxes){
    if(b.tentative || moving.has(b.label) || b.score<.42)continue
    const middle=uv(b.x,b.y)
    const a=uv(b.x-b.w/2,b.y-b.h/2),c=uv(b.x+b.w/2,b.y+b.h/2)
    const support=good.filter(m=>Math.abs(m.uv[0]-middle[0])<(c[0]-a[0])*.38 &&
      Math.abs(m.uv[1]-middle[1])<(c[1]-a[1])*.38)
    const depths=support.map(m=>camera(pose,m.l.point)[2])
    const supported=depth || depths.length>=3
    const z=depths.length>=3?median(depths):at(b.x*W,b.y*H)
    const candidates=objects.filter(l=>l.name===b.label && !used.has(l)).map(l=>{
      const pred=image(pose,l.point)
      const dist=pred?Math.hypot(...sub(pred,middle)):Infinity
      return {l,dist}
    }).filter(({l,dist})=>dist<Math.min(.14,Math.max(.025,(c[0]-a[0])*.35)) &&
      (l.pending || !supported || Math.abs(camera(pose,l.point)[2]-z)<z*.55)).sort((a,b)=>a.dist-b.dist)
    if(candidates.length>1 && candidates[1].dist-candidates[0].dist<.02)continue
    let obj=candidates[0]?.l
    const direction=ray(pose,middle)
    if(!obj){
      if(objects.length>=96)continue
      obj={name:b.label,id:objects.length+1,eye,last:eye,ray:direction,
        point:unproject(pose,middle,z),pending:!supported,views:1,observations:0}
      objects.push(obj)
    }else if(obj.pending && supported){
      obj.point=unproject(pose,middle,z)
      obj.eye=obj.last=eye
      obj.ray=direction
      obj.pending=false
      obj.observations=0
      obj.width=obj.size=null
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

// Score boundary points by how much verified geometry they belong to.
// 1 corner, 2 line, 3 face, 4 face joined to another face, 5 sealed shell.
// Relative units only. This never measures metres or changes a warning.
export function structure(points, supports){
  const nodes=points.filter(p=>p.source==='feature' && (p.kind==='corner'||p.kind==='edge') &&
    [p.x,p.y,p.height].every(Number.isFinite))
  const weight=new Map(nodes.filter(p=>p.kind==='corner').map(p=>[p.id,1]))
  const blank={edges:[],tier:weight.size?1:0,faces:0,sealed:false,spacing:0,weight,loops:[]}
  if(nodes.length<2)return blank
  const ranked=[...nodes].sort((a,b)=>(a.kind==='corner'?0:1)-(b.kind==='corner'?0:1)||b.views-a.views||a.id-b.id).slice(0,240)
  const n=ranked.length,xyz=ranked.map(p=>[p.x,p.y,p.height])
  const dist=Array.from({length:n},()=>new Float64Array(n))
  const nearest=new Array(n).fill(Infinity)
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const d=Math.hypot(xyz[i][0]-xyz[j][0],xyz[i][1]-xyz[j][1],xyz[i][2]-xyz[j][2])
    dist[i][j]=dist[j][i]=d
    if(d>1e-5){if(d<nearest[i])nearest[i]=d;if(d<nearest[j])nearest[j]=d}
  }
  const finite=nearest.filter(d=>d<Infinity).sort((a,b)=>a-b)
  if(!finite.length)return blank
  const spacing=finite[Math.floor(finite.length/2)],limit=spacing*1.65
  const adj=Array.from({length:n},()=>[])
  for(let i=0;i<n;i++){
    const near=[]
    for(let j=0;j<n;j++)if(i!==j && dist[i][j]<=limit)near.push(j)
    near.sort((a,b)=>dist[i][a]-dist[i][b]||ranked[a].id-ranked[b].id)
    adj[i]=near.slice(0,ranked[i].kind==='corner'?3:2)
  }
  const linked=Array.from({length:n},()=>[])
  for(let i=0;i<n;i++)for(const j of adj[i])if(adj[j].includes(i)){
    const a=ranked[i].id, b=ranked[j].id
    if(typeof supports==='function' && !supports(Math.min(a,b), Math.max(a,b))) continue
    if(!linked[i].includes(j))linked[i].push(j)
    if(!linked[j].includes(i))linked[j].push(i)
  }
  const cornerSet=new Set(ranked.map((p,i)=>p.kind==='corner'?i:-1).filter(i=>i>=0))
  const links=new Map()
  function cornerLinks(start){
    const found=new Map()
    for(const n0 of linked[start]){
      const via=[]
      let prev=start,cur=n0,guard=0,dead=false
      while(guard++<64 && !cornerSet.has(cur)){
        via.push(cur)
        if(linked[cur].length!==2){dead=true;break}
        const nxt=linked[cur][0]===prev?linked[cur][1]:linked[cur][0]
        prev=cur;cur=nxt
      }
      if(dead || !cornerSet.has(cur) || cur===start)continue
      const previous=found.get(cur)
      if(!previous || via.length<previous.length)found.set(cur,via)
    }
    return found
  }
  for(const i of cornerSet)links.set(i,cornerLinks(i))
  for(const [i,nbrs] of links)for(const j of [...nbrs.keys()]){
    if(!links.get(j)?.has(i))nbrs.delete(j)
  }
  const planar=cycle=>{
    if(cycle.length<3)return false
    let nrm=[0,0,0]
    for(let k=0;k<cycle.length;k++){
      const p=xyz[cycle[k]],q=xyz[cycle[(k+1)%cycle.length]]
      nrm[0]+=(p[1]-q[1])*(p[2]+q[2]);nrm[1]+=(p[2]-q[2])*(p[0]+q[0]);nrm[2]+=(p[0]-q[0])*(p[1]+q[1])
    }
    const len=Math.hypot(...nrm)
    if(len<1e-8)return false
    const nu=nrm.map(v=>v/len)
    const mid=cycle.reduce((s,k)=>plus(s,xyz[k]),[0,0,0]).map(v=>v/cycle.length)
    let dev=0,span=0
    for(const k of cycle){
      dev=Math.max(dev,Math.abs(dot(sub(xyz[k],mid),nu)))
      span=Math.max(span,Math.hypot(...sub(xyz[k],mid)))
    }
    return span>1e-5 && dev<=span*.22
  }
  const faces=[],seen=new Set()
  const addFace=cycle=>{
    if(!planar(cycle))return
    const key=cycle.map(k=>ranked[k].id).sort((a,b)=>a-b).join(',')
    if(seen.has(key))return
    seen.add(key)
    faces.push(cycle)
  }
  for(const a of cornerSet)for(const b of links.get(a).keys())if(ranked[b].id>ranked[a].id){
    for(const c of links.get(b).keys())if(c!==a && links.get(c).has(a))addFace([a,b,c])
    for(const c of links.get(b).keys())if(c!==a)for(const d of links.get(c).keys()){
      if(d===a || d===b || c===a || !links.get(d).has(a) || !links.get(a).has(d))continue
      if(new Set([a,b,c,d]).size<4)continue
      addFace([a,b,c,d])
    }
  }
  for(let i=0;i<n;i++)if(linked[i].length)weight.set(ranked[i].id,Math.max(weight.get(ranked[i].id)||0,2))
  const raise=(index,tier)=>{
    const id=ranked[index].id
    weight.set(id,Math.max(weight.get(id)||0,tier))
  }
  const linkUse=new Map()
  const linkKey=(a,b)=>ranked[a].id<ranked[b].id?ranked[a].id+':'+ranked[b].id:ranked[b].id+':'+ranked[a].id
  for(const face of faces){
    for(const index of face)raise(index,3)
    for(let k=0;k<face.length;k++){
      const a=face[k],b=face[(k+1)%face.length],key=linkKey(a,b)
      linkUse.set(key,(linkUse.get(key)||0)+1)
      for(const mid of links.get(a).get(b)??[])raise(mid,3)
    }
  }
  for(const [key,count] of linkUse)if(count>=2){
    for(const [a,nbrs] of links)for(const [b,via] of nbrs){
      if(linkKey(a,b)!==key)continue
      raise(a,4);raise(b,4)
      for(const mid of via)raise(mid,4)
    }
  }
  const sealed=faces.length>=4 && linkUse.size>0 && [...linkUse.values()].every(count=>count===2)
  if(sealed)for(const face of faces){
    for(const index of face)raise(index,5)
    for(let k=0;k<face.length;k++)for(const mid of links.get(face[k]).get(face[(k+1)%face.length])??[])raise(mid,5)
  }
  const loops=faces.slice(0,80).map(cycle=>cycle.map(k=>ranked[k].id))
  const edges=[],taken=new Set()
  for(let i=0;i<n;i++)for(const j of linked[i]){
    const a=ranked[i].id,b=ranked[j].id,lo=Math.min(a,b),hi=Math.max(a,b),key=lo+':'+hi
    if(taken.has(key))continue
    taken.add(key)
    edges.push({a:lo,b:hi,tier:Math.max(2,Math.min(weight.get(a)||2,weight.get(b)||2))})
  }
  edges.sort((p,q)=>p.a-q.a||p.b-q.b)
  return {edges,tier:Math.max(0,...weight.values(),0),faces:faces.length,sealed,spacing,weight,loops}
}

// A shareable copy of the estimate visible at save time. Descriptors, image
// patches, GPS and room plans are not part of this object.
export function reviewGeometry(scene){
  if(!scene || scene.schema!==sceneSchema || !['photo','live','replay'].includes(scene.source) ||
    !['initial','tracking','lost'].includes(scene.state) || !Array.isArray(scene.points)) return null
  const points=[]
  const ranked=[...scene.points].sort((a,b)=>(b.structure||0)-(a.structure||0))
  for(const p of ranked){
    if(points.length>=1100) break
    if(!p || !['feature','object','camera'].includes(p.source) || typeof p.name!=='string' ||
      ![p.x,p.y,p.height].every(n=>Number.isFinite(n) && Math.abs(n)<1e4) ||
      !Number.isSafeInteger(p.id) || !Number.isSafeInteger(p.time) || p.time<=0 ||
      !Number.isSafeInteger(p.views) || p.views<1) continue
    const item={x:p.x,y:p.y,height:p.height,source:p.source,name:p.name.slice(0,60),id:p.id,time:p.time,views:p.views}
    if(p.kind!=null){
      if(p.source!=='feature' || !['corner','edge'].includes(p.kind)) continue
      item.kind=p.kind
    }
    if(Number.isInteger(p.structure) && p.structure>=1 && p.structure<=5) item.structure=p.structure
    if(p.source==='object'){
      if(![p.width,p.size].every(n=>n===null || (Number.isFinite(n) && n>0 && n<1e4)) ||
        !Number.isFinite(p.score) || p.score<0 || p.score>1) continue
      Object.assign(item,{width:p.width??null,size:p.size??null,score:p.score,visible:p.visible===true})
    }
    points.push(item)
  }
  if(!points.length) return null
  const ids=new Set(points.filter(p=>p.source==='feature').map(p=>p.id)),seen=new Set(),edges=[]
  for(const e of Array.isArray(scene.edges)?scene.edges:[]){
    const key=e && e.a+':'+e.b
    if(edges.length>=800 || !e || !ids.has(e.a) || !ids.has(e.b) || !(e.a<e.b) || seen.has(key) ||
      !Number.isInteger(e.tier) || e.tier<2 || e.tier>5) continue
    seen.add(key)
    edges.push({a:e.a,b:e.b,tier:e.tier})
  }
  const s=scene.structure
  const structure=s && Number.isInteger(s.tier) && s.tier>=0 && s.tier<=5 && Number.isInteger(s.faces) &&
    s.faces>=0 && s.faces<=80 && typeof s.sealed==='boolean' ? {tier:s.tier,faces:s.faces,sealed:s.sealed} : null
  if(structure && Array.isArray(s.loops)){
    const loops=[]
    for(const loop of s.loops){
      if(loops.length>=80) break
      if(!Array.isArray(loop) || loop.length<3 || loop.length>4 || !loop.every(id=>ids.has(id))) continue
      loops.push(loop.map(Number))
    }
    if(loops.length) structure.loops=loops
  }
  let floor=null
  if(scene.floor){
    const {normal,offset,views}=scene.floor
    if(Array.isArray(normal) && normal.length===3 && normal.every(Number.isFinite) &&
      Math.abs(Math.hypot(...normal)-1)<.001 && Number.isFinite(offset) && Math.abs(offset)<1e4 &&
      Number.isSafeInteger(views) && views>=3) floor={normal:[...normal],offset,views}
  }
  const direction=scene.direction && [scene.direction.x,scene.direction.y,scene.direction.height]
    .every(n=>Number.isFinite(n) && Math.abs(n)<1e4) ? {x:scene.direction.x,y:scene.direction.y,height:scene.direction.height} : null
  const R=scene.pose?.R,t=scene.pose?.t
  const pose=Array.isArray(R) && R.length===3 && R.every(row=>Array.isArray(row) && row.length===3 &&
      row.every(n=>Number.isFinite(n) && Math.abs(n)<=1.01)) && Array.isArray(t) && t.length===3 &&
    t.every(n=>Number.isFinite(n) && Math.abs(n)<1e4) ? {R:R.map(row=>row.map(Number)),t:t.map(Number)} : null
  const known=new Set(points.map(p=>p.id))
  const matchedIds=Array.isArray(scene.matchedIds)?scene.matchedIds.filter(id=>known.has(id)).slice(0,200):null
  const ratio=Number.isFinite(scene.ratio) && scene.ratio>=.2 && scene.ratio<=5 ? scene.ratio : null
  return {schema:sceneSchema,source:scene.source,state:scene.state,direction,floor,points,edges,structure,
    ...(pose?{pose}:{}),...(ratio!=null?{ratio}:{}),...(matchedIds?{matchedIds}:{}),
    ...(ranked.length>1100?{truncated:true}:{}),
    note:'Relative units. Not a measurement.'}
}

// The saved review carries the latest estimate plus at most one sample per second.
export function reviewPackage(final,samples=[]){
  const trail=[]
  for(const row of samples){
    if(trail.length>=90 || !row?.estimate || row.estimate.schema!==sceneSchema) continue
    const videoMs=Number.isSafeInteger(row.videoMs) && row.videoMs>=0 ? row.videoMs : null
    const elapsedMs=Number.isSafeInteger(row.elapsedMs) && row.elapsedMs>=0 ? row.elapsedMs : null
    trail.push({videoMs,elapsedMs,estimate:row.estimate})
  }
  if((!final || final.schema!==sceneSchema) && !trail.length) return null
  return {schema:'sbs.review-geometry/1',final:final?.schema===sceneSchema?final:null,samples:trail,
    note:'Video plus at most one structure sample per second. Relative units. Not a measurement.'}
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
      out.push({x,y,id:point.id,label:point.source==='object'?point.name:null,kind:point.kind,refined:point.views>1})
  }
  return out
}

// Lines and faces for the current picture. Both ends must be matched in this
// view. A lost camera returns nothing, so an old shape is not drawn across the frame.
export function overlayModel(scene){
  const points=projections(scene).map(mark=>{
    const source=scene.points?.find(point=>point.id===mark.id && point.source!=='camera')
    return source?.structure?{...mark,structure:source.structure}:mark
  })
  if(!points.length) return {points,lines:[],shapes:[]}
  const byId=new Map(points.map(point=>[point.id,point]))
  const lines=[]
  for(const edge of Array.isArray(scene.edges)?scene.edges:[]){
    const a=byId.get(edge?.a),b=byId.get(edge?.b)
    if(!a || !b || !Number.isInteger(edge.tier)) continue
    lines.push({a,b,tier:edge.tier})
  }
  const shapes=[]
  for(const loop of scene.structure?.loops||[]){
    if(!Array.isArray(loop)) continue
    const poly=loop.map(id=>byId.get(id))
    if(poly.length<3 || poly.some(point=>!point)) continue
    shapes.push({points:poly,tier:Math.min(...poly.map(point=>point.structure||3))})
  }
  return {points,lines,shapes}
}

export function createReconstruction(seed={}){
  const keyframes=seed.keyframes??[identity()]
  let anchors=seed.anchors??[]
  let {pose=identity(),landmarks=[],objects=[],ratio,source,accepted=0,nextId=1}=seed
  let previous,lastSeq=0,cameraKnown=false,outline=seed.outline??[],floor=seed.floor
  const seenLines=new Set()
  let levelled=seed.levelled===true
  // Legacy checkpoints stored fallback points on a unit-depth sheet.
  // Only reconsider single-view estimates, never overwrite triangulation.
  if(seed.accepted && !seed.depthVersion){
    for(const l of [...landmarks,...anchors,...objects,...outline]){
      if(l.views===1 && (Math.abs(l.point[2]-1)<1e-5 || Math.abs(camera(pose,l.point)[2]-1)<.025))l.pending=true
    }
  }
  // Sequence numbers belong to the new feed. Old objects are never current.
  for(const item of [...landmarks,...objects,...anchors])item.seq=0
  function process(frame){
    validateFrame(frame)
    const {seq,time,boxes}=frame
    if(seq<=lastSeq)throw Error('Out-of-order observation.')
    lastSeq=seq
    source??=frame.source
    if(frame.source!==source)throw Error('Source changed. Start a new map.')
    ratio??=frame.ratio
    if(Math.abs(frame.ratio/ratio-1)>.025 && !frame.persist)throw Error('View aspect changed. Start a new map.')
    // Approximate pinhole model. A longer-axis focal length of .8 image lengths.
    const fx=.8*Math.max(1,1/frame.ratio),fy=fx*frame.ratio
    const uv=(x,y)=>[(x-.5)/fx,(y-.5)/fy]
    const {feats,edges,gray}=features(frame,uv),depth=depthReader(frame.depth)
    let good=[],conflict=false
    const axes=frame.persist && frame.source==='live'?frame.attitude:null
    if(!accepted && axes){
      const R=levelRotation(axes)
      if(R){
        levelled=true
        pose={R,t:[0,0,0]}
        keyframes[0]=pose
      }
    }
    if(landmarks.length>=10){
      // Compare only samples from the same sensor reference and feed.
      // Previous refers to the last *accepted* image, even after a dropout.
      const last=previous?.attitude
      const delta=last && axes && last[4]===axes[4]?
        product(transpose(cameraAxes(axes)),cameraAxes(last)):null
      const prediction=delta && product(delta,pose.R)
      let fit=delta && rotationFit(previous,pose,frame,feats,gray,delta)
      if(!fit)fit=locate(pose,match(landmarks,feats,pose,.16))
      if(!fit && frame.persist)fit=tryTurn(previous,pose,frame,feats,gray)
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
        // A quick pan can move a whole group outside the local search window.
        // Try a coherent displacement seed, then verify against ALL matches.
        if(!fit && wide.length>=16){
          const shifts=wide.map(m=>{
            const pred=image(pose,m.point)
            return pred && sub(m.uv,pred)
          })
          let group=[]
          for(const shift of shifts){
            if(!shift)continue
            const close=wide.filter((m,i)=>shifts[i] && Math.hypot(...sub(shifts[i],shift))<.075)
            if(close.length>group.length)group=close
          }
          if(group.length>=12){
            const guess=locate(pose,group)
            if(guess)fit=locate(guess.pose,wide)
          }
        }
      }
      // Re-check junctions from earlier views only after normal tracking
      // fails. Never spend the active landmark budget on the recovery set.
      let recovered
      if(!fit && anchors.length>=16){
        const pairs=match(anchors,feats,identity(),Infinity)
        for(const p of keyframes){
          const recovery=locate(p,pairs)
          if(!recovery || recovery.good.length<16)continue
          fit=recovery
          recovered=new Set(fit.good.map(m=>m.l))
          break
        }
      }
      // Never let an apparently good visual fit silently undo a measured
      // turn, or a matching patch on a moving object tip a levelled world.
      if(fit && axes){
        const down=cameraAxes(axes)[2].map(v=>-v)
        const gravity=fit.pose.R.map(row=>row[1])
        conflict=!!(prediction && rotationError(prediction,fit.pose.R)>6) ||
          (levelled && dot(down,gravity)<Math.cos(10*Math.PI/180))
      }
      if(!fit || conflict){
        cameraKnown=false
        return snapshot('lost',[],[])
      }
      if(recovered){
        landmarks.push(...recovered)
        anchors=anchors.filter(l=>!recovered.has(l))
      }
      pose=fit.pose
      good=fit.good
      if(accepted%6===0){
        keyframes.push(pose)
        if(keyframes.length>24)keyframes.splice(1,1)
      }
    }else if(accepted){
      // There was never enough texture to connect views. Replace the isolated image.
      objects=[];landmarks=[];outline=[];floor=undefined
    }
    ratio=frame.ratio
    cameraKnown=true
    accepted++
    const eye=centre(pose),seen=new Set()
    const reliable=good.filter(m=>!m.l.pending)
    const supports=reliable.length>=8?reliable:good
    const scale=depth && supports.length?median(supports.map(m=>camera(pose,m.point)[2]/depth(m.f.x,m.f.y))):1
    const at=(x,y)=>clamp(depth?depth(x,y)*scale:1,.1,10)
    for(const {l,f} of good){
      if(depth && l.pending){
        l.point=unproject(pose,f.uv,at(f.x,f.y))
        l.eye=l.last=eye
        l.ray=ray(pose,f.uv)
        l.pending=false
        l.time=time
      }else refine(l,eye,ray(pose,f.uv),time)
      if(f.kind==='corner' || !l.kind)l.kind=f.kind
      l.repeat=true
      l.seq=seq;seen.add(f)
    }
    const patches=good.map(({l,f})=>({landmark:l,point:l.point,desc:f.desc}))
    const current=objectsInFrame(boxes,uv,at,pose,eye,objects,seq,time,good.filter(m=>!m.l.pending),!!depth)
    for(const f of feats){
      if(seen.has(f) || good.some(m=>Math.hypot(m.f.x-f.x,m.f.y-f.y)<6))continue
      if(landmarks.length>=900)break
      landmarks.push({id:nextId++,desc:f.desc,kind:f.kind,eye,last:eye,ray:ray(pose,f.uv),
        point:unproject(pose,f.uv,at(f.x,f.y)),pending:!depth,views:1,time,seq})
      const l=landmarks.at(-1)
      patches.push({landmark:l,point:l.point,desc:f.desc})
    }
    if(landmarks.length>720){
      landmarks.sort((a,b)=>b.seq-a.seq || b.views-a.views)
      const retired=landmarks.splice(680)
      anchors.push(...retired.filter(l=>l.repeat && l.kind==='corner'))
      if(anchors.length>160)anchors=anchors.slice(-160)
    }
    if(frame.persist){
      const retained=new Set(landmarks)
      previous={ratio,attitude:axes,patches:patches.filter(p=>retained.has(p.landmark))}
    }
    // Keep the boundary sample budget independent of the pose landmarks.
    // A straight edge cannot be triangulated without a unique match.
    // Only sample it when the image supplies independent relative depth.
    if(depth)outline=outline.filter(l=>!l.pending)
    const projected=outline.map(p=>image(pose,p.point)).filter(Boolean)
    for(const f of edges.slice(0,depth || !frame.persist?120:0)){
      if(projected.some(q=>Math.hypot((q[0]-f.uv[0])*fx*W,(q[1]-f.uv[1])*fy*H)<5))continue
      outline.push({id:nextId++,pending:!depth,point:unproject(pose,f.uv,at(f.x,f.y)),kind:f.kind,views:1,time})
      projected.push(f.uv)
    }
    if(outline.length>120)outline=outline.slice(-120)
    if(depth){
      const estimate=floorFit(boxes,uv,at,pose,eye,objects,seq)
      // A relative depth slope alone cannot turn a wall into the floor.
      floor=levelled && estimate && estimate.normal[2]>-Math.cos(18*Math.PI/180)?
        undefined:agreeFloor(floor,estimate,eye)
    }else if(!frame.skipDepth)floor=undefined
    return snapshot(good.length?'tracking':'initial',good,sizeHints(frame.persist?current.filter(item=>!item.obj.pending):current))

    function snapshot(state,matches,hints){
      const samples=[...objects,...landmarks,...outline]
      const points=samples.filter(l=>!frame.persist || !l.pending).map(l=>({
        ...coords(l.point),id:l.id,name:l.name??(l.kind==='corner'?'Corner':l.kind==='edge'?'Edge':'Visual feature'),
        ...(l.kind?{kind:l.kind}:{}),source:l.name?'object':'feature',
        views:l.views,time:l.time,...(l.name?{width:l.width??null,size:l.size??null,score:l.score,clipped:l.clipped,visible:l.seq===seq}:{})
      }))
      if(cameraKnown)points.push({...coords(centre(pose)),source:'camera',name:'Camera estimate',id:0,time,views:1})
      const pixel=new Map()
      if(cameraKnown)for(const p of points){
        if(p.source!=='feature')continue
        const seen=image(pose,[p.x,-p.height,-p.y])
        if(!seen)continue
        const x=(.5+seen[0]*fx)*W,y=(.5+seen[1]*fy)*H
        if(x>=2 && y>=2 && x<W-2 && y<H-2)pixel.set(p.id,{x,y})
      }
      const built=structure(points,(a,b)=>{
        const key=a+':'+b,left=pixel.get(a),right=pixel.get(b)
        if(!left || !right)return seenLines.has(key)
        const ok=lineSupported(gray,left.x,left.y,right.x,right.y)
        if(ok)seenLines.add(key)
        else seenLines.delete(key)
        return ok
      })
      for(const p of points){
        const tier=built.weight.get(p.id)
        if(tier)p.structure=tier
      }
      if(built.spacing)for(const p of points)if(p.source==='object'){
        let best=Infinity,tier=0
        for(const q of points)if(q.structure && q.source==='feature'){
          const d=Math.hypot(p.x-q.x,p.y-q.y,p.height-q.height)
          if(d<best){best=d;tier=q.structure}
        }
        if(tier && best<=built.spacing*4)p.structure=tier
      }
      return {schema:sceneSchema,state,source,seq,accepted,
        ...(frame.persist?{conflict,levelled,
          pixelMatches:matches.filter(m=>!m.l.pending).map(m=>[m.f.x,m.f.y,m.f.desc,m.l.id])}:{}),
        time,ratio:frame.ratio,pending:samples.filter(l=>l.pending).length,
        matchedIds:matches.map(m=>m.l.id),matched:matches.length,depth:!!depth,
        // Row-major world-to-camera rotation and translation, in native camera axes.
        floor:floor?.views>=3?floor:null,
        pose:cameraKnown?{R:pose.R.map(row=>[...row]),t:[...pose.t]}:null,
        direction:cameraKnown?coords(pose.R[2]):null,points,
        edges:built.edges,structure:{tier:built.tier,faces:built.faces,sealed:built.sealed,loops:built.loops},hints}
    }
  }
  process.checkpoint=()=>({depthVersion:1,levelled,pose,landmarks,objects,ratio,source,accepted,nextId,keyframes,anchors,outline,floor,id:seed.id})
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

// Keep the active coordinate frame while testing a possible change of area.
// A pan, covered lens or a single bad match must not displace a known map.
export function createMapper(){
  let process,trial
  return data=>{
    const live=data.persist && data.source==='live'
    if(!process && !live)process=createReconstruction()
    let scene=process?.(data)
    if(live){
      // A conflicting view must not switch areas or seed a new saved map.
      if(scene?.conflict){trial=null;return scene}
      if(!process || scene.state==='lost'){
        let next
        if(trial){
          const check=trial(data)
          // Start on this confirmed frame so the first committed revision is
          // complete. The tentative observation never enters private storage.
          if(check.matched>=16)next=resumeArea(data,[])
          trial=null
        }
        if(!next && (!process || data.candidates))next=resumeArea(data,data.candidates??[])
        if(next && next.process.checkpoint().landmarks.length>=16){
          if(process && !next.scene.matched && data.candidates)trial=next.process
          else{
            if(process)next.scene.rebased=true
            process=next.process
            scene=next.scene
          }
        }
        if(!process)return {waiting:true}
      }else trial=null
      if(scene.state!=='lost')scene.checkpoint=process.checkpoint()
    }
    return scene
  }
}

if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  const map=createMapper()
  self.onmessage=({data})=>{
    try{self.postMessage(map(data))}
    catch(error){self.postMessage({error:error.message})}
  }
}
