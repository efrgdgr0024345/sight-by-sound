// Private to the analysis browser. Stored feature descriptors are sensitive.
// Only the geometry goes to a viewer, never the matching checkpoint.
import {readFix} from './map-location.js?v=32'
const areaStore='sbs.world/1:'+new URL('.',import.meta.url).pathname
let connection
function open(){
  if(!connection)connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open(areaStore,1)
    request.onupgradeneeded=()=>{
      for(const name of ['areas','anchors','points'])request.result.createObjectStore(name)
    }
    request.onerror=request.onblocked=()=>reject(Error('Local world storage unavailable'))
    request.onsuccess=()=>resolve(request.result)
  })
  return connection
}
export async function areas(){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const req=db.transaction('areas').objectStore('areas').getAll()
    req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.updated-a.updated))
    req.onerror=()=>reject(req.error)
  })
}
async function recent(ratio){
  const list=(await areas()).filter(a=>Math.abs(ratio/a.ratio-1)<=.025 && a.features>=16).slice(0,4)
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('anchors')
    const requests=list.map(a=>tx.objectStore('anchors').get(a.id))
    tx.oncomplete=()=>resolve(requests.map(r=>r.result).filter(Boolean))
    tx.onabort=()=>reject(tx.error)
  })
}
export const pageSize=4000
export async function savedArea(id,page=0){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['areas','points'])
    const area=tx.objectStore('areas').get(id)
    const lower=page?[id,1,page*pageSize+1]:[id]
    const req=tx.objectStore('points').getAll(IDBKeyRange.bound(lower,[id,1,(page+1)*pageSize]),pageSize+96)
    tx.oncomplete=()=>resolve({schema:'sbs.estimate/1',source:'live',state:'tracking',direction:null,floor:area.result?.floor,points:req.result})
    tx.onabort=()=>reject(tx.error)
  })
}
// Preserve retired feature IDs as the tracker evicts them. Use one transaction
// for geometry and matching state, so a quota failure leaves the last visit intact.
async function commit(id,scene,checkpoint,previous,fix){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['areas','points','anchors'],'readwrite')
    const table=tx.objectStore('areas'),get=table.get(id)
    get.onsuccess=()=>{
      // A second camera may be updating the same area. Never overwrite its work.
      if((get.result?.accepted??0)!==previous){tx.abort();return}
      const points=tx.objectStore('points')
      for(const p of scene.points){
        if(p.source==='camera' || p.time!==scene.time)continue
        points.put(p.source==='object'?{...p,visible:false}:p,[id,p.source==='object'?0:1,p.id])
      }
      tx.objectStore('anchors').put({...checkpoint,id},id)
      let location=get.result?.location
      const sample=readFix(fix),camera=scene.points.find(p=>p.source==='camera')
      if(sample && camera && (!location || sample.accuracy<location.accuracy ||
         (location.heading==null && sample.heading!=null && sample.accuracy<=location.accuracy))){
        const {lat,lon,accuracy,heading}=sample
        location={lat,lon,accuracy,heading,forward:scene.direction,at:scene.time,x:camera.x,y:camera.y,height:camera.height}
      }
      table.put({id,created:get.result?.created??get.result?.updated??scene.time,location,floor:scene.floor,updated:scene.time,accepted:scene.accepted,ratio:scene.ratio,
        features:checkpoint.landmarks.length,lastId:checkpoint.nextId-1,count:checkpoint.nextId-1+checkpoint.objects.length},id)
    }
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
  })
}
export function visit(report){
  let id,previous=0,failed=false
  function unavailable(){
    failed=true
    report('Map updates are temporary. Check browser storage or close other active cameras. Earlier saved areas are unchanged.')
  }
  return {
    async candidates(ratio){
      try{return await recent(ratio)}catch{unavailable();return []}
    },
    async save(scene,checkpoint,fix){
      if(failed || !checkpoint || scene.state==='lost')return
      try{
        if(!id){
          id=checkpoint.id || crypto.randomUUID()
          previous=scene.accepted-1
        }
        await commit(id,scene,checkpoint,previous,fix)
        previous=scene.accepted
        report('Saved on this browser · World map · '+(checkpoint.id?'Recognised area':'Current view')+' · '+
          (checkpoint.nextId-1+checkpoint.objects.length)+' points')
        return id
      }catch{unavailable()}
    }
  }
}

// Only the local registration worker reads descriptors. Array keys for links
// cannot collide with the string checkpoint IDs in existing databases.
export async function checkpoint(id){
  const db=await open()
  const request=db.transaction('anchors').objectStore('anchors').get(id)
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function joins(){
  const db=await open()
  const request=db.transaction('anchors').objectStore('anchors').getAll(IDBKeyRange.lowerBound(['join']))
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function rememberJoin(edge){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('anchors','readwrite'),store=tx.objectStore('anchors')
    const key=['join',edge.from,edge.to],prior=store.get(key)
    prior.onsuccess=()=>{
      const old=prior.result
      if(!old || edge.support>old.support || (edge.support===old.support && edge.error<old.error))
        store.put(edge,key)
    }
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
  })
}
