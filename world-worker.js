// Build a single non-destructive view of the local world, including pre-32
// saves. Only geometry and relative pin offsets leave this worker.
import {areas,checkpoint,savedArea,pageSize,joins,rememberJoin} from './world-store.js?v=43'
import {register,components,position,offset,orient} from './world-layout.js?v=43'
const cache=new Map()
const key=(a,b)=>JSON.stringify([a,b])
const rank=p=>Math.imul(p.id,2654435761)>>>0
function sample(points,limit){
  if(points.length<=limit)return points
  return points.sort((a,b)=>(a.source==='object'?0:1)-(b.source==='object'?0:1)||rank(a)-rank(b)).slice(0,limit)
}
// A short descriptor signature only selects candidates for larger libraries.
// A place is linked exclusively by independent 3D geometric verification.
function signature(items){
  const words=new Set()
  for(const {desc} of items){
    let bits=0
    for(let k=0;k<14;k++)bits=2*bits+Number(desc[k*3]>0)
    words.add(bits)
  }
  return words
}
function overlap(a,b){
  let score=0
  for(const w of a)if(b.has(w))score++
  return score
}
async function features(id){
  const seed=await checkpoint(id)
  return [...(seed?.landmarks??[]),...(seed?.anchors??[])].filter(l=>!l.pending)
}
async function build(epoch){
  const list=await areas(epoch),changed=[]
  const active=new Set(list.map(a=>a.id))
  for(const id of cache.keys())if(!active.has(id))cache.delete(id)
  if(!list.length)return {groups:[],total:0}
  const limit=Math.max(40,Math.floor(18000/list.length))
  const links=new Map((await joins()).map(edge=>[key(edge.from,edge.to),edge]))
  for(const area of list){
    const old=cache.get(area.id)
    if(old?.revision===area.accepted && old.limit===limit)continue
    changed.push(area.id)
    const items=await features(area.id)
    let points=[]
    for(let page=0;page<Math.max(1,Math.ceil(area.lastId/pageSize));page++){
      const saved=await savedArea(area.id,page)
      points=sample(points.concat(saved.points),limit)
    }
    cache.set(area.id,{points,limit,revision:area.accepted,words:signature(items)})
  }
  const tried=new Set()
  for(const id of changed){
    const words=cache.get(id).words
    const candidates=list.filter(a=>a.id!==id).map(a=>({id:a.id,score:overlap(words,cache.get(a.id).words)}))
      .sort((a,b)=>b.score-a.score).slice(0,8)
    if(!candidates.length)continue
    const current=await features(id)
    for(const candidate of candidates){
      const [from,to]=[id,candidate.id].sort(),k=key(from,to)
      if(tried.has(k) || (list.length>10 && candidate.score<4))continue
      tried.add(k)
      const other=await features(candidate.id)
      const fit=from===id?register(current,other):register(other,current)
      const old=links.get(k)
      if(!fit || (old && (fit.support<old.support || (fit.support===old.support && fit.error>=old.error))))continue
      const edge={from,to,...fit}
      links.set(k,edge)
      await rememberJoin(edge).catch(()=>{})
    }
  }
  // Adding another visit should not change the origin of an established map.
  list.sort((a,b)=>(a.created??a.updated)-(b.created??b.updated) || a.id.localeCompare(b.id))
  const meta=new Map(list.map(a=>[a.id,a]))
  const origin=list.find(a=>a.location)?.location
  const groups=components([...meta.keys()],links.values()).map(parts=>{
    const oriented=orient(parts,meta)
    let floor=null,updated=0,count=0
    const points=[]
    for(const part of parts){
      const a=meta.get(part.id)
      part.wires=a.wires
      const scene=position({points:cache.get(part.id).points,floor:a.floor},part)
      if(scene.floor && (!floor || scene.floor.views>floor.views))floor=scene.floor
      if(a.location)part.pin=offset(origin,a.location)
      updated=Math.max(updated,a.updated)
      count+=a.count
      for(const point of scene.points)points.push(point)
    }
    const ids=new Set(parts.map(p=>p.id))
    const matched=[...links.values()].filter(l=>ids.has(l.from) && ids.has(l.to))
    return {parts,points,floor,updated,count,oriented,joins:matched}
  })
  return {groups:groups.sort((a,b)=>b.updated-a.updated),total:list.reduce((n,a)=>n+a.count,0)}
}
self.onmessage=async({data})=>{
  try{self.postMessage(await build(data.epoch))}
  catch{cache.clear();self.postMessage({error:true})}
}
