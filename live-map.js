// Same browser profile, origin and site directory only. Never store the feed.
// A viewer opened from a camera follows that producer, even across new runs.
const directory='sbs.live/1:'+new URL('.',location.href).pathname
const fresh=3500
function channel(name){
  try{return new BroadcastChannel(name)}catch{return null}
}
const uid=()=>crypto.randomUUID()
export function publisher(link){
  const bus=channel(directory)
  if(!bus || !crypto.randomUUID)return null
  const id=uid(),pipe=channel(directory+id)
  if(!pipe)return null
  link.hash='feed='+id
  const watchers=new Map()
  let current,run
  function visible(){
    for(const [key,seen] of watchers)if(Date.now()-seen>fresh)watchers.delete(key)
    return watchers.size>0
  }
  function announce(){
    if(current && current.state!=='ended')bus.postMessage({type:'available',id})
  }
  function send(){
    if(current && visible())pipe.postMessage(current)
  }
  bus.onmessage=({data})=>{if(data==='find')announce()}
  pipe.onmessage=({data})=>{
    if(typeof data?.watcher!=='string')return
    if(data.type==='leave')watchers.delete(data.watcher)
    if(data.type==='watch'){
      const first=!watchers.has(data.watcher)
      watchers.set(data.watcher,Date.now())
      if(first || data.request)send()
      else if(current && current.state!=='frame')pipe.postMessage({type:'heartbeat',run})
    }
  }
  function publish(state,scene=null){
    if(state==='loading')run=uid()
    current={type:'map',run,state,scene,sent:Date.now()}
    if(state==='loading')announce()
    send()

  }
  window.addEventListener('pagehide',()=>{publish('ended');watchers.clear()})
  return {publish,visible}
}

export function subscribe(receive){
  const bus=channel(directory)
  if(!bus || !crypto.randomUUID)return null
  const pinned=location.hash.match(/^#feed=([a-f0-9-]{36})$/)?.[1]
  const watcher=uid()
  let pipe,enabled=true,last=0,stale=false,run
  function watch(request=false){
    if(!enabled || document.hidden)return
    if(!pipe)bus.postMessage('find')
    else pipe.postMessage({type:'watch',watcher,request})
  }
  function leave(){
    pipe?.postMessage({type:'leave',watcher})
  }
  function attach(id){
    if(pipe || !enabled || !/^[a-f0-9-]{36}$/.test(id))return
    pipe=channel(directory+id)
    if(!pipe)return
    pipe.onmessage=({data})=>{
      if(!enabled || document.hidden)return
      if(data?.type==='heartbeat' && data.run===run && last){last=Date.now();return}
      if(data?.type!=='map' || !Number.isFinite(data.sent))return
      if(data.state==='frame' && Date.now()-data.sent>fresh){
        receive({state:'stale',run:data.run})
        return
      }
      run=data.run
      last=Date.now()
      stale=false
      receive(data)
      if(data.state==='ended'){
        last=0
        if(!pinned){leave();pipe.close();pipe=null}
      }
    }
    watch(true)
  }
  bus.onmessage=({data})=>{
    if(!pinned && data?.type==='available')attach(data.id)
  }
  if(pinned)attach(pinned)
  else watch()
  setInterval(()=>{
    if(!enabled || document.hidden)return
    if(last && Date.now()-last>fresh && !stale){
      stale=true
      receive({state:'stale'})
      if(!pinned){leave();pipe.close();pipe=null;last=0}
    }
    watch()
  },1000)
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)leave()
    else watch(true)
  })
  window.addEventListener('pagehide',leave)
  window.addEventListener('pageshow',()=>watch(true))
  return {
    pause(){leave();enabled=false;last=0},
    resume(){enabled=true;watch(true)}
  }
}
