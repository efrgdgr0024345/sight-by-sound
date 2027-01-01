// The points island consumes world-aligned observations. It never owns room storage.
import {readSurvey,alignment} from './world-map.js?v=43'

export const schema='sbs.points/1'
export const sources=['depth','surface','wall','item','floor','manual']

function check(ok,message){
  if(!ok)throw new RangeError(message)
}
function dimensions(room){
  check(room && typeof room.name==='string' && room.name.trim() && room.name.length<=60 &&
    [room.width,room.length].every(v=>Number.isFinite(v) && v>=.5 && v<=100),'Invalid room dimensions.')
  const {name,width,length}=room
  return {name,width,length}
}

// Canonicalise at the boundary, including data read from this browser.
export function readPoints(data){
  check(data?.schema===schema && Array.isArray(data.points) && data.points.length<=100000,
    'Expected a point map with at most 100,000 points.')
  const local=data.frame==='local'
  check(local || data.frame==='room','Unknown coordinate frame.')
  if(local)check(typeof data.name==='string' && data.name.trim() && data.name.length<=80,'Invalid scan name.')
  const room=local?null:dimensions(data.room)
  const points=Array.from(data.points, p=>{
    const {x,y,height,time,source,name,survey}=p??{}
    const flat=source==='floor' || source==='manual'
    const valid=local
      ? ['depth','surface'].includes(source) && survey===1 &&
        [x,y,height].every(n=>Number.isFinite(n) && Math.abs(n)<=1000)
      : Number.isFinite(x) && x>=0 && x<=room.width && Number.isFinite(y) && y>=0 && y<=room.length &&
        (flat?height===null:Number.isFinite(height) && height>=0 && height<=10)
    check(sources.includes(source) && valid &&
      typeof name==='string' && name.trim() && name.length<=80 &&
      Number.isSafeInteger(time) && time>0 && time<=8640000000000000 &&
      (flat?survey===null:Number.isInteger(survey) && survey>=1 && survey<=20),
      'Invalid point coordinates, time or source.')
    return {x,y,height,time,source,name,survey}
  })
  return local?{schema,frame:'local',name:data.name,points}:{schema,frame:'room',room,points}
}

export function roomPoints(rooms,index){
  const selected=rooms[index],room=dimensions(selected)
  const points=[]
  const surveys=selected.surveys??[]
  check(Array.isArray(surveys) && surveys.length<=20,'Invalid survey list.')
  surveys.forEach((input,i)=>{
    const s=readSurvey(input,room)
    const project=alignment(room,s.origin,s.right)
    function add(position,source,name,time){
      const [x,y,height]=project(position)
      points.push({x,y,height,source,name,time,survey:i+1})
    }
    for(const sample of s.samples){
      const {point,end,vertices,name,time,kind}=sample
      add(point,kind,name,time)
      if(end)add(end,kind,name,time)
      for(const v of vertices??[])add(v,kind,name,time)
    }
    for(const [x,y,z,t] of s.cloud??[])add([x,y,z],'surface','Surface hit',t)
  })
  // Match the editor. Item identities span rooms. Wall names are local.
  const latest=new Map()
  for(const r of rooms){
    for(const p of r.placements??[]){
      if(p.type==='wall' && r!==selected)continue
      const key=p.type+'/'+p.name.trim().toLowerCase()
      if(!latest.has(key) || p.time>=latest.get(key).p.time)latest.set(key,{r,p})
    }
  }
  function flat(p,source,x=p.x,y=p.y){
    points.push({x,y,height:null,time:p.time,name:p.name,source,survey:null})
  }
  for(const {r,p} of latest.values()){
    if(r!==selected)continue
    flat(p,'manual')
    if(p.type==='wall')flat(p,'manual',p.endX,p.endY)
  }
  for(const p of selected.sightings??[]){
    if(p.type==='estimate' && !p.corrected && p.name!=='person')flat(p,'floor')
  }
  return readPoints({schema,frame:'room',room,points})
}

// File previews are isolated from saved rooms.
export function openMaps(data){
  if(data?.schema===schema)return [readPoints(data)]
  if(data?.schema==='sbs.survey/1')return [roomPoints([{...dimensions(data.room),surveys:[data]}],0)]
  check(data?.units==='metres' && data.origin==='top left' && Array.isArray(data.rooms) &&
    data.rooms.length>0 && data.rooms.length<=100,'Choose a room export, survey or point map.')
  return data.rooms.map((_,i)=>roomPoints(data.rooms,i))
}

// Estimates must never be accepted by the metric point reader.
export function readEstimate(data,limit=1100){
  if(data?.schema==='sbs.review-geometry/1')data=data.final
  const xyz=p=>p && [p.x,p.y,p.height].every(n=>Number.isFinite(n) && Math.abs(n)<1e4)
  check(data?.schema==='sbs.estimate/1' && ['photo','live','replay'].includes(data.source) && Array.isArray(data.points) && data.points.length<=limit &&
    ['initial','tracking','lost'].includes(data.state) && (data.direction===null || xyz(data.direction)),
    'Invalid estimated scene.')
  const points=data.points.map(p=>{
    check(xyz(p) && ['feature','object','camera'].includes(p.source) && typeof p.name==='string' &&
      p.name.length<=60 && Number.isSafeInteger(p.id) && Number.isSafeInteger(p.time) &&
      p.time>0 && p.time<=8640000000000000 && Number.isSafeInteger(p.views) && p.views>=1,
      'Invalid estimated point.')
    const {x,y,height,source,name,time,id,views}=p
    const item={x,y,height,source,name,time,id,views}
    if(typeof p.region==='string' && p.region.length<=80)item.region=p.region
    if(p.kind!=null){
      check(source==='feature' && ['corner','edge'].includes(p.kind),'Invalid feature type.')
      item.kind=p.kind
    }
    if(p.structure!=null){
      check(Number.isInteger(p.structure) && p.structure>=1 && p.structure<=5,'Invalid structure score.')
      item.structure=p.structure
    }
    if(source==='object'){
      check([p.width,p.size].every(n=>n===null || (Number.isFinite(n) && n>0 && n<1e4)) &&
        Number.isFinite(p.score) && p.score>=0 && p.score<=1,'Invalid object estimate.')
      Object.assign(item,{width:p.width,size:p.size,visible:p.visible===true,score:p.score})
    }
    return item
  })
  const direction=data.direction?{x:data.direction.x,y:data.direction.y,height:data.direction.height}:null
  let floor=null
  if(data.floor!=null){
    const {normal,offset,views}=data.floor
    check(Array.isArray(normal) && normal.length===3 && normal.every(Number.isFinite) &&
      Math.abs(Math.hypot(...normal)-1)<.001 && Number.isFinite(offset) && Math.abs(offset)<1e4 &&
      Number.isSafeInteger(views) && views>=3,'Invalid floor estimate.')
    floor={normal:[...normal],offset,views}
  }
  const ids=new Set(points.filter(p=>p.source==='feature').map(p=>p.id))
  let edges=[]
  if(data.edges!=null){
    check(Array.isArray(data.edges) && data.edges.length<=800,'Invalid structure lines.')
    const seen=new Set()
    edges=data.edges.map(e=>{
      check(e && ids.has(e.a) && ids.has(e.b) && e.a<e.b && !seen.has(e.a+':'+e.b) &&
        Number.isInteger(e.tier) && e.tier>=2 && e.tier<=5,'Invalid structure line.')
      seen.add(e.a+':'+e.b)
      return {a:e.a,b:e.b,tier:e.tier}
    })
  }
  let summary=null
  if(data.structure!=null){
    const s=data.structure
    check(Number.isInteger(s.tier) && s.tier>=0 && s.tier<=5 && Number.isInteger(s.faces) &&
      s.faces>=0 && s.faces<=80 && typeof s.sealed==='boolean','Invalid structure summary.')
    summary={tier:s.tier,faces:s.faces,sealed:s.sealed}
    if(Array.isArray(s.loops))summary.loops=s.loops.slice(0,80).filter(loop=>
      Array.isArray(loop) && [3,4].includes(loop.length) && loop.every(id=>ids.has(id))).map(loop=>[...loop])
  }
  return {schema:data.schema,floor,name:'Laptop estimate · '+data.source,source:data.source,state:data.state,points,direction,edges,structure:summary}
}

// Orthogonal projection onto an estimated plane in display coordinates.
// Neither scale nor gravity is measured by the video mapper.
export function floorSpacing(floor,point,camera){
  const {normal:n,offset}=floor
  const xyz=p=>[p.x,p.y,p.height]
  const above=p=>offset-xyz(p).reduce((s,v,i)=>s+v*n[i],0)
  const foot=p=>xyz(p).map((v,i)=>v+n[i]*above(p))
  const base=foot(point),origin=camera && foot(camera)
  return {base,origin,height:above(point),
    distance:origin?Math.hypot(...base.map((v,i)=>v-origin[i])):null}
}

// A dominant thin surface stays thin when the viewer rotates. Test a
// deterministic sample of feature positions, excluding cameras and boxes.
export function mostlyPlanar(points){
  const features=points.filter(p=>p.source==='feature')
  if(features.length<24)return false
  const n=Math.min(features.length,256)
  const sample=Array.from({length:n},(_,i)=>{
    const p=features[Math.floor(i*features.length/n)]
    return [p.x,p.y,p.height]
  })
  const delta=(p,q)=>p.map((x,i)=>x-q[i])
  const lengths=sample.map((p,i)=>Math.hypot(...delta(p,sample[(i+Math.floor(n/2))%n]))).sort((a,b)=>a-b)
  const span=lengths[Math.floor(n*.75)]
  if(span<1e-6)return true
  let seed=71
  const pick=()=>sample[(seed=seed*16807%2147483647)%n]
  for(let i=0;i<36;i++){
    const a=pick(),u=delta(pick(),a),v=delta(pick(),a)
    const x=u[1]*v[2]-u[2]*v[1],y=u[2]*v[0]-u[0]*v[2],z=u[0]*v[1]-u[1]*v[0]
    const length=Math.hypot(x,y,z)
    if(length<.03*span*span)continue
    const offset=x*a[0]+y*a[1]+z*a[2]
    const close=sample.filter(p=>Math.abs(x*p[0]+y*p[1]+z*p[2]-offset)<.05*span*length)
    if(close.length>=n*.85)return true
  }
  return false
}
