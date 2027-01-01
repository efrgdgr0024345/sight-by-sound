// Private to the analysis browser. Stored feature descriptors are sensitive.
// Only the geometry goes to a viewer, never the matching checkpoint.
import {retainedLines,pageLines} from './world-layout.js?v=43'
import {readFix} from './map-location.js?v=43'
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
// A numeric key cannot collide with area UUIDs or array-valued join keys.
// All pre-34 areas belong to the first world.
export async function library(){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['areas','anchors'])
    const req=tx.objectStore('areas').getAll(),version=tx.objectStore('anchors').get(0)
    tx.oncomplete=()=>resolve({epoch:version.result??0,list:req.result.sort((a,b)=>b.updated-a.updated)})
    tx.onabort=()=>reject(tx.error)
  })
}
export async function areas(epoch){
  const data=await library()
  return data.list.filter(a=>(a.epoch??0)===(epoch??data.epoch))
}

export function watchWorld(listener){
  // Notify sibling pages only after the transaction commits. No map data
  // or control commands come from the camera peer.
  let channel
  try{channel=new BroadcastChannel(areaStore)}catch{}
  if(channel)channel.onmessage=e=>listener(e.data)
  else window.addEventListener('storage',e=>{
    if(e.key===areaStore && e.newValue)listener(JSON.parse(e.newValue))
  })
}

export async function changeWorld(action,expected){
  if(!['reset','delete'].includes(action))throw Error('Unknown action')
  const db=await open()
  const change=await new Promise((resolve,reject)=>{
    const tx=db.transaction(['areas','anchors','points'],'readwrite')
    const anchors=tx.objectStore('anchors'),version=anchors.get(0)
    version.onsuccess=()=>{
      if((version.result??0)!==expected){tx.abort();return}
      if(action==='delete'){
        tx.objectStore('areas').clear()
        tx.objectStore('points').clear()
        anchors.clear()
      }
      anchors.put(expected+1,0)
    }
    tx.oncomplete=()=>resolve({action,epoch:expected+1})
    tx.onabort=()=>reject(tx.error??Error('The active world changed. Try again.'))
  })
  try{
    const channel=new BroadcastChannel(areaStore)
    channel.postMessage(change)
    channel.close()
  }catch{try{localStorage.setItem(areaStore,JSON.stringify(change))}catch{}}
  return change
}

async function recent(ratio,epoch){
  const list=(await areas(epoch)).filter(a=>Math.abs(ratio/a.ratio-1)<=.025 && a.features>=16).slice(0,4)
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
    tx.oncomplete=()=>resolve({schema:'sbs.estimate/1',source:'live',state:'tracking',direction:null,floor:area.result?.floor,
      points:req.result,...pageLines(area.result?.wires,req.result)})
    tx.onabort=()=>reject(tx.error)
  })
}
// Preserve retired feature IDs as the tracker evicts them. Use one transaction
// for geometry and matching state, so a quota failure leaves the last visit intact.
async function commit(id,scene,checkpoint,previous,fix,epoch){
  const db=await open()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['areas','points','anchors'],'readwrite')
    let count
    const version=tx.objectStore('anchors').get(0)
    const table=tx.objectStore('areas'),get=table.get(id)
    get.onsuccess=()=>{
      if((version.result??0)!==epoch || (get.result && (get.result.epoch??0)!==epoch)){tx.abort();return}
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
      count=points.count(IDBKeyRange.bound([id],[id,2]))
      const wires=retainedLines(get.result?.wires,scene)
      count.onsuccess=()=>table.put({id,epoch,wires,created:get.result?.created??get.result?.updated??scene.time,location,floor:scene.floor,updated:scene.time,accepted:scene.accepted,ratio:scene.ratio,
        features:checkpoint.landmarks.length,lastId:checkpoint.nextId-1,count:count.result},id)
    }
    tx.oncomplete=()=>resolve(count.result)
    tx.onabort=()=>reject(tx.error)
  })
}
export function visit(report,generation){
  // Pin the producer to one epoch before it sees its first frame. Even a
  // suspended tab with a queued write cannot resurrect a deleted world.
  const epoch=generation??library().then(data=>data.epoch).catch(()=>null)
  let id,previous=0,failed=false
  function unavailable(){
    failed=true
    report('Map updates are temporary. Check browser storage or close other active cameras. Earlier saved areas are unchanged.')
  }
  return {
    epoch,
    async candidates(ratio){
      try{return await recent(ratio,await epoch)}catch{unavailable();return []}
    },
    async save(scene,checkpoint,fix){
      if(failed || !checkpoint || scene.state==='lost')return
      try{
        if(!id){
          id=checkpoint.id || crypto.randomUUID()
          previous=scene.accepted-1
        }
        const count=await commit(id,scene,checkpoint,previous,fix,await epoch)
        previous=scene.accepted
        report('Saved on this browser · World map · '+(checkpoint.id?'Recognised area':'Current view')+' · '+
          count+' points')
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
    const tx=db.transaction(['areas','anchors'],'readwrite'),store=tx.objectStore('anchors')
    const from=tx.objectStore('areas').get(edge.from),to=tx.objectStore('areas').get(edge.to)
    const key=['join',edge.from,edge.to],prior=store.get(key)
    prior.onsuccess=()=>{
      if(!from.result || !to.result || (from.result.epoch??0)!==(to.result.epoch??0))return
      const old=prior.result
      if(!old || edge.support>old.support || (edge.support===old.support && edge.error<old.error))
        store.put(edge,key)
    }
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
  })
}
