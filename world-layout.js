// Inferred world geometry. Transforms are proper similarities (rotation,
// uniform scale and translation) in the point viewer's x, y, height axes.
// Sensor fixes NEVER supply scale or qualify a visual join.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const add=(a,b,k=1)=>a.map((v,i)=>v+k*b[i])
const sub=(a,b)=>add(a,b,-1)
const len=a=>Math.hypot(...a)
const times=(a,k)=>a.map(v=>v*k)
const cross=(a,b)=>a.map((_,i)=>a[(i+1)%3]*b[(i+2)%3]-a[(i+2)%3]*b[(i+1)%3])
const rotate=(r,v)=>r.map(row=>dot(row,v))
const transpose=r=>r.map((_,i)=>r.map(row=>row[i]))
const product=(a,b)=>a.map(row=>rotate(transpose(b),row))
const identity=()=>({r:[[1,0,0],[0,1,0],[0,0,1]],s:1,t:[0,0,0]})
const move=(m,v)=>add(m.t,rotate(m.r,v),m.s)
const compose=(a,b)=>({r:product(a.r,b.r),s:a.s*b.s,t:move(a,b.t)})
function inverse(m){
  const r=transpose(m.r)
  return {r,s:1/m.s,t:times(rotate(r,m.t),-1/m.s)}
}
const coords=p=>[p.x,p.y,p.height]
const xyz=([x,y,height])=>({x,y,height})
const display=([x,y,z])=>[x,-z,-y]
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]

// Mutual nearest patches with a margin in BOTH directions. Flat outlines
// and object labels are never used as identities.
function pairs(left,right){
  const scores=rows=>rows.map(()=>({best:.75,second:.68,index:-1}))
  const a=scores(left),b=scores(right)
  function note(m,i,v){
    if(v>m.best){m.index=i;m.second=m.best;m.best=v}
    else if(v>m.second)m.second=v
  }
  for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++){
    const x=left[i].desc,y=right[j].desc
    let score=0
    for(let k=0;k<49;k++)score+=x[k]*y[k]
    if(score>.68){note(a[i],j,score);note(b[j],i,score)}
  }
  const good=m=>m.index>=0 && m.best>.82 && m.best-m.second>.06
  const result=[]
  a.forEach((m,i)=>{
    const j=m.index
    if(good(m) && b[j].index===i && good(b[j]))
      result.push({a:display(left[i].point),b:display(right[j].point),from:left[i].id,to:right[j].id})
  })
  return result
}
function axes(p,q,h){
  const u=sub(q,p),v=sub(h,p),w=cross(u,v)
  if(len(u)<1e-5 || len(w)<.18*len(u)*Math.max(len(u),len(v)))return
  const x=times(u,1/len(u)),z=times(w,1/len(w))
  return [x,cross(z,x),z]
}
const centre=(rows,key)=>times(rows.reduce((s,p)=>add(s,p[key]),[0,0,0]),1/rows.length)
function fit(rows,r){
  const a=centre(rows,'a'),b=centre(rows,'b')
  let num=0,den=0
  for(const row of rows){
    const x=sub(row.a,a)
    num+=dot(rotate(r,x),sub(row.b,b))
    den+=dot(x,x)
  }
  const s=num/den
  if(!(s>=.2 && s<=5))return
  return {r,s,t:add(b,rotate(r,a),-s)}
}

export function register(left,right){
  const matches=pairs(left,right)
  if(matches.length<16)return
  const mid=centre(matches,'b')
  const radius=median(matches.map(m=>len(sub(m.b,mid))))
  if(radius<.06)return
  const tolerance=Math.min(.09,radius*.12)
  let seed=131,best=[],model
  const pick=()=>matches[(seed=seed*16807%2147483647)%matches.length]
  const inliers=m=>matches.filter(p=>len(sub(move(m,p.a),p.b))<tolerance)
  for(let i=0;i<100;i++){
    const sample=[pick(),pick(),pick()]
    const a=axes(...sample.map(p=>p.a)),b=axes(...sample.map(p=>p.b))
    if(!a || !b)continue
    const guess=fit(sample,product(transpose(b),a))
    if(!guess)continue
    const support=inliers(guess)
    if(support.length>best.length){model=guess;best=support}
    if(best.length===matches.length)break
  }
  if(best.length<16)return
  model=fit(best,model.r)
  if(!model)return
  const good=inliers(model)
  if(good.length<16 || good.length<matches.length*.65)return
  // Demand spatial coverage, not a single line or a tiny textured patch.
  for(const key of ['a','b']){
    const c=centre(good,key),vectors=good.map(p=>sub(p[key],c))
    const axis=vectors.reduce((a,b)=>len(a)>len(b)?a:b)
    if(len(axis)<.1 || vectors.filter(v=>len(cross(axis,v))>.05*len(axis)).length<6)return
  }
  const error=median(good.map(p=>len(sub(move(model,p.a),p.b))))/radius
  return {model,error,support:good.length,ids:good.map(m=>[m.from,m.to])}
}

// Maximum-support spanning forest. Each part has exactly one transform to
// its root. Rebuilding the forest can replace a weak link or bridge groups.
export function components(ids,links){
  const graph=new Map(ids.map(id=>[id,[]])),parent=new Map(ids.map(id=>[id,id]))
  function root(id){
    while(parent.get(id)!==id)id=parent.get(id)
    return id
  }
  for(const edge of [...links].sort((a,b)=>b.support-a.support || a.error-b.error)){
    const {from,to,model}=edge
    if(!graph.has(from) || !graph.has(to) || root(from)===root(to))continue
    parent.set(root(from),root(to))
    graph.get(to).push([from,model])
    graph.get(from).push([to,inverse(model)])
  }
  const seen=new Set(),groups=[]
  for(const id of ids){
    if(seen.has(id))continue
    const parts=[{id,transform:identity()}]
    seen.add(id)
    for(const part of parts)for(const [next,transform] of graph.get(part.id)){
      if(seen.has(next))continue
      const combined=compose(part.transform,transform)
      if(combined.s<.05 || combined.s>20 || len(combined.t)>500)continue
      parts.push({id:next,transform:combined})
      seen.add(next)
    }
    groups.push(parts)
  }
  return groups
}

export function position(scene,part){
  const {id,transform:m}=part
  const points=scene.points.map(p=>{
    const q={...p,...xyz(move(m,coords(p))),region:id}
    if(p.width!=null)q.width*=m.s
    if(p.size!=null)q.size*=m.s
    return q
  })
  const direction=scene.direction && xyz(rotate(m.r,coords(scene.direction)))
  let floor=null
  if(scene.floor){
    const normal=rotate(m.r,scene.floor.normal)
    floor={...scene.floor,normal,offset:scene.floor.offset*m.s+dot(normal,m.t)}
  }
  return {...scene,points,direction,floor}
}

// GPS overview only. The position is where the phone took the observation.
// Great-circle range and initial bearing, including across the date line.
export function offset(origin,fix){
  const rad=Math.PI/180,a=origin.lat*rad,b=fix.lat*rad,d=(fix.lon-origin.lon)*rad
  const h=Math.sin((b-a)/2)**2+Math.cos(a)*Math.cos(b)*Math.sin(d/2)**2
  const distance=12742000*Math.asin(Math.sqrt(Math.min(1,h)))
  const angle=Math.atan2(Math.sin(d)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d))
  return {east:distance*Math.sin(angle),north:distance*Math.cos(angle),accuracy:fix.accuracy,heading:fix.heading}
}

// Store only observed boundary pairs. New evidence replaces the active
// subgraph. A retired endpoint can still exist on an older point page.
const lineKey=(a,b)=>a<b?a+':'+b:b+':'+a
function graph(segments,polygons){
  const pairs=new Map(),shapes=new Set(),loops=[]
  for(const e of segments){
    if(!e || !Number.isSafeInteger(e.a) || !Number.isSafeInteger(e.b) || e.a>=e.b ||
      !Number.isInteger(e.tier) || e.tier<2 || e.tier>5)continue
    const key=lineKey(e.a,e.b)
    if(!pairs.has(key) && pairs.size<800)pairs.set(key,{a:e.a,b:e.b,tier:e.tier})
  }
  for(const loop of polygons){
    if(loops.length>=80)break
    if(!Array.isArray(loop) || loop.length<3 || loop.length>4 || new Set(loop).size!==loop.length ||
       !loop.every((a,i)=>Number.isSafeInteger(a) && pairs.has(lineKey(a,loop[(i+1)%loop.length]))))continue
    const key=[...loop].sort((a,b)=>a-b).join(':')
    if(!shapes.has(key)){shapes.add(key);loops.push([...loop])}
  }
  const edges=[...pairs.values()]
  return {edges,structure:{tier:Math.max(0,...edges.map(e=>e.tier)),faces:loops.length,sealed:false,loops}}
}
const featureIds=points=>new Set(points.filter(p=>p.source==='feature').map(p=>p.id))
export function retainedLines(previous,scene){
  const ids=featureIds(scene.points)
  const edges=(scene.edges??[]).filter(e=>e && ids.has(e.a) && ids.has(e.b))
  const old=(previous?.edges??[]).filter(e=>!ids.has(e.a) || !ids.has(e.b))
  const past=(previous?.structure?.loops??[]).filter(loop=>loop.some(i=>!ids.has(i)))
  return graph(edges.concat(old),[...(scene.structure?.loops??[]),...past])
}
// A page is a standalone estimate. The worker resolves cross-page lines
// only after sampling all pages in the same area.
export function pageLines(wires,points){
  const ids=featureIds(points)
  return graph((wires?.edges??[]).filter(e=>ids.has(e.a) && ids.has(e.b)),wires?.structure?.loops??[])
}

// Retain original IDs in storage and only combine verified feature pairs in
// the view. Current revisions supersede cached copies from the worker.
export function combine(group,active,id,current=active){
  const part=group.parts.find(p=>p.id===id)
  const live=part && active?position(active,part):null
  const points=new Map()
  const label=(area,n)=>area+'/'+n
  for(const p of group.points.concat(live?.points??[]))
    points.set(p.source==='feature'?label(p.region,p.id):p.region+'/'+p.source+'/'+p.id,p)
  const aliases=new Map()
  const root=k=>{while(aliases.has(k))k=aliases.get(k);return k}
  for(const link of group.joins){
    for(const [a,b] of link.ids){
      const left=root(label(link.from,a)),right=root(label(link.to,b))
      if(left===right)continue
      const x=points.get(left),y=points.get(right)
      if(!x || !y || len(sub(coords(x),coords(y)))>.1)continue
      const views=x.views+y.views
      const merged=add(coords(x),sub(coords(y),coords(x)),y.views/views)
      points.set(left,{...x,...xyz(merged),time:Math.max(x.time,y.time),views:Math.max(x.views,y.views)})
      aliases.set(right,left)
      points.delete(right)
    }
  }
  // The viewer expects numeric endpoint IDs. Namespace them for this view
  // only, after resolving verified joins. The source IDs never change on disk.
  const index=new Map(group.parts.map((p,i)=>[p.id,i])),vertices=new Map()
  for(const [key,p] of points){
    if(p.source!=='feature')continue
    const n=p.id*index.size+index.get(p.region)
    if(!Number.isSafeInteger(n))continue
    vertices.set(key,n)
    if(p.id!==n)points.set(key,{...p,id:n})
  }
  const segments=[],polygons=[]
  // Prioritise the active region if a large world exceeds the display cap.
  for(const region of part?[part,...group.parts.filter(p=>p!==part)]:group.parts){
    const wires=live && part===region?retainedLines(region.wires,current):region.wires
    if(!wires)continue
    const vertex=n=>vertices.get(root(label(region.id,n)))
    for(const e of wires.edges){
      const a=vertex(e.a),b=vertex(e.b)
      if(a==null || b==null || a===b)continue
      segments.push({a:Math.min(a,b),b:Math.max(a,b),tier:e.tier})
    }
    for(const loop of wires.structure?.loops??[])polygons.push(loop.map(vertex))
  }
  return {schema:'sbs.estimate/1',source:'live',state:live?.state??'tracking',
    points:[...points.values()],direction:live?.direction??null,floor:live?live.floor:group.floor,
    ...graph(segments,polygons)}
}

// Rotate an entire connected component together. In Top view -Y points
// north. A bearing is tied to the optical direction AT the recorded fix.
export function orient(parts,meta){
  const unit=v=>times(v,1/len(v))
  for(const part of parts){
    const {location, floor}=meta.get(part.id)
    if(!Number.isFinite(location?.heading) || !location.forward)continue
    const up=unit(rotate(part.transform.r,floor?times(floor.normal,-1):[0,0,1]))
    const d=rotate(part.transform.r,coords(location.forward))
    const horizontal=add(d,up,-dot(up,d))
    if(!(len(horizontal)>.25))continue
    const f=unit(horizontal),right=unit(cross(up,f))
    const h=location.heading*Math.PI/180,s=Math.sin(h),c=Math.cos(h)
    const r=[add(times(right,c),f,s),add(times(right,s),f,-c),up]
    for(const p of parts)p.transform=compose({...identity(),r},p.transform)
    return true
  }
  return false
}
