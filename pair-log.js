// sbs.pair/1. This script is optional. Never pass arbitrary messages, browser
// objects, call IDs, SDP, candidate strings, device labels or addresses to emit.
;(()=>{
  const $=id=>document.getElementById(id)
  const prefix='sbs.pair.pending/1:'+new URL('.',location.href).pathname+':'
  const hex=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>v.toString(16).padStart(2,'0')).join('')
  const safe=value=>typeof value==='boolean' || (Number.isFinite(value) && Math.abs(value)<1e15) ||
    (typeof value==='string' && /^[a-zA-Z0-9_ .+()/-]{1,72}$/.test(value))
  const clean=values=>Object.fromEntries(Object.entries(values).filter(([,v])=>safe(v)))
  const round=n=>Number.isFinite(n)?Math.round(n*100)/100:undefined
  const ms=n=>Number.isFinite(n)?Math.round(n*1000):undefined
  const errorName=e=>/^[A-Za-z]+Error$/.test(e?.name)?e.name:'Error'
  const noop=()=>{}
  const none={emit:noop,finish:noop,track:noop,watch:noop,partner:noop,stats:noop,error:noop,signal:noop}
  let latest
  function device(build,motion){
    const ua=navigator.userAgent
    const token=ua.match(/(EdgiOS|EdgA|Edg|CriOS|FxiOS|Firefox|SamsungBrowser|Chrome|Version)\/([\d.]+)/)
    const apple=/iPhone|iPad|iPod/.test(ua) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
    const os=apple?'iOS':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':
      /Mac OS X/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'Unknown'
    const policy=document.permissionsPolicy || document.featurePolicy
    return clean({
      appBuild:build,motionBuild:motion,documentBuild:Number(document.documentElement.dataset.build),
      peerLibrary:'1.5.5',browser:({CriOS:'Chrome iOS',FxiOS:'Firefox iOS',Version:'Safari'})[token?.[1]]||token?.[1]||'Unknown',
      browserVersion:token?.[2],os,osVersion:ua.match(/(?:OS |Android |Windows NT |Mac OS X )([\d._]+)/)?.[1].replaceAll('_','.'),
      platform:navigator.platform,language:navigator.language,mobile:navigator.userAgentData?.mobile??/Mobile/.test(ua),
      webview:/; wv\)|FBAN|FBAV|Instagram|Line\//.test(ua),standalone:!!navigator.standalone || matchMedia('(display-mode: standalone)').matches,
      touch:navigator.maxTouchPoints,cores:navigator.hardwareConcurrency,memory:navigator.deviceMemory,
      screenWidth:screen.width,screenHeight:screen.height,viewportWidth:innerWidth,viewportHeight:innerHeight,
      pixelRatio:round(devicePixelRatio),orientation:screen.orientation?.type,secure:window.isSecureContext,embedded:window!==top,
      webRTC:!!window.RTCPeerConnection,webSocket:!!window.WebSocket,mediaDevices:!!navigator.mediaDevices,
      getUserMedia:!!navigator.mediaDevices?.getUserMedia,certificates:!!window.RTCPeerConnection?.generateCertificate,
      crypto:!!crypto.subtle,mediaRecorder:!!window.MediaRecorder,requestVideoFrameCallback:!!HTMLVideoElement.prototype.requestVideoFrameCallback,
      cameraPolicy:policy?.allowsFeature?.('camera'),cookieEnabled:navigator.cookieEnabled,activation:navigator.userActivation?.isActive,
      connectionAPI:!!navigator.connection
    })
  }
  function network(){
    const c=navigator.connection
    return {online:navigator.onLine,visible:!document.hidden,focused:document.hasFocus(),
      effectiveType:c?.effectiveType,networkType:c?.type,rtt:c?.rtt,downlink:c?.downlink,saveData:c?.saveData}
  }
  function pending(){
    const rows=[]
    try{
      for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
        try{
          const row=JSON.parse(localStorage.getItem(key))
          if(row.at>Date.now()-86400000 && key===prefix+row.report.id)rows.push(row)
          else localStorage.removeItem(key)
        }catch{localStorage.removeItem(key)}
      }
    }catch{}
    return rows.sort((a,b)=>b.at-a.at)
  }
  function remember(row){
    try{
      const key=prefix+row.report.id
      const old=JSON.parse(localStorage.getItem(key))
      if(!old || old.report.revision<row.report.revision)localStorage.setItem(key,JSON.stringify(row))
      for(const extra of pending().slice(4))localStorage.removeItem(prefix+extra.report.id)
    }catch{} // The in-memory report remains downloadable in private mode.
  }
  const acknowledged=new Map()
  async function upload(row){
    const {report,key}=row
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),9000)
    try{
      if(!window.isSecureContext)throw Error()
      const response=await fetch('./reviews.php?op=pairWrite',{
        method:'POST',body:JSON.stringify(report),headers:{'Content-Type':'application/json','X-SBS-Report':key},
        mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',keepalive:true,signal:abort.signal
      })
      if(!response.ok)throw Object.assign(Error(),{status:response.status})
      const data=await response.json()
      if(!Number.isInteger(data.saved) || data.saved<report.revision)throw Error()
      acknowledged.set(report.id,Math.max(data.saved,acknowledged.get(report.id)||0))
      try{
        const name=prefix+report.id
        if(JSON.parse(localStorage.getItem(name))?.report.revision<=data.saved)localStorage.removeItem(name)
      }catch{}
      if(latest===report.id && acknowledged.get(report.id)===data.saved){
        $('logState').textContent='Saved privately · '+report.id.slice(0,8)+' · '+data.saved+' events'
        $('logRetry').hidden=true
      }
    }catch(e){
      if((acknowledged.get(report.id)||0)>=report.revision)return
      if(e.status===410){
        try{localStorage.removeItem(prefix+report.id)}catch{}
      }else remember(row)
      if(latest===report.id){
        const reason=e.status===410?'Removed by Admin':e.status===507?'Server log storage full':
          [401,403,404].includes(e.status)?'Check the reviews.php update in Loader':'Server log pending'
        $('logState').textContent=reason+(e.status?' (HTTP '+e.status+')':'')+' · '+report.id.slice(0,8)
        $('logRetry').hidden=e.status===410
      }
    }finally{clearTimeout(timer)}
  }
  async function retry(except){
    if(!$('pairLogging')?.checked)return
    for(const row of pending())if(row.report.id!==except)await upload(row)
  }
  function start(role,build,motion,settings,download){
    const id=hex(16),key=hex(32),startTime=performance.now()
    const report={schema:'sbs.pair/1',id,role,started:Date.now(),device:device(build,motion),events:[],revision:0,skipped:0}
    let timer,closed=false,lastSample=-Infinity
    const removers=[]
    latest=id
    $('logState').textContent='Saving connection report · '+id.slice(0,8)
    $('logRetry').hidden=true
    $('logRetry').onclick=()=>{flush();retry(id)}
    $('logDownload').hidden=false
    $('logDownload').onclick=()=>download(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'pair-'+role+'-'+id.slice(0,8)+'.json')
    function flush(){
      clearTimeout(timer)
      timer=null
      if(!report.events.length)return
      const row={report:JSON.parse(JSON.stringify(report)),key,at:Date.now()}
      remember(row)
      upload(row)
    }
    function emit(kind,fields={}){
      if(closed)return
      const event={kind,ms:Math.round(performance.now()-startTime),...clean(fields)}
      report.events.push(event)
      report.revision++
      // Preserve startup and recent failure evidence. Keep snapshots within
      // the server limit and the browser's small keepalive request budget.
      while(report.events.length>180 || JSON.stringify(report).length>27000){
        report.events.splice(Math.min(28,report.events.length-2),1)
        report.skipped++
      }
      if(!timer)timer=setTimeout(flush,report.revision===1?60:950)
    }
    function listen(target,event,fn){
      if(!target?.addEventListener)return
      target.addEventListener(event,fn)
      removers.push(()=>target.removeEventListener(event,fn))
    }
    function error(stage,e){
      emit('error',{stage,error:errorName(e),constraint:['width','height','frameRate','facingMode','aspectRatio'].includes(e?.constraint)?e.constraint:undefined})
    }
    async function permission(){
      if(role!=='phone')return
      try{
        const status=await navigator.permissions.query({name:'camera'})
        if(closed)return
        const update=()=>emit('camera.permission',{permission:status.state})
        update()
        listen(status,'change',update)
      }catch{emit('camera.permission',{permission:'unavailable'})}
    }
    function track(track,side){
      if(!track || closed)return
      const update=kind=>{
        const s=track.getSettings?.()||{}
        emit('track.'+kind,{side,width:s.width,height:s.height,fps:round(s.frameRate),aspect:round(s.aspectRatio),
          facing:s.facingMode,enabled:track.enabled,muted:track.muted,trackState:track.readyState})
      }
      update('attached')
      for(const kind of ['mute','unmute','ended'])listen(track,kind,()=>update(kind))
      if(side==='camera'){
        try{
          const caps=track.getCapabilities?.()
          if(caps)emit('camera.capabilities',{widthLimit:caps.width?.max,heightLimit:caps.height?.max,fpsLimit:round(caps.frameRate?.max)})
          navigator.mediaDevices.enumerateDevices().then(items=>emit('camera.devices',{
            cameras:items.filter(i=>i.kind==='videoinput').length,microphones:items.filter(i=>i.kind==='audioinput').length
          })).catch(noop)
        }catch{}
      }
    }
    function signal(peer){
      // Observe signalling types only. Never inspect or send the message payload.
      const names=new Set(['OPEN','OFFER','ANSWER','CANDIDATE','LEAVE','EXPIRE','ID-TAKEN','ERROR','INVALID-KEY'])
      let count=0
      peer.socket?.on?.('message',message=>{
        if(!closed && names.has(message?.type) && (message.type!=='CANDIDATE' || ++count<=10))
          emit('service.message',{peerType:message.type})
      })
    }
    function watch(pc,channel){
      if(!pc || closed)return
      const state=kind=>emit('rtc.'+kind,{channel,state:pc.connectionState,ice:pc.iceConnectionState,
        gathering:pc.iceGatheringState,signal:pc.signalingState,dtls:pc.sctp?.transport?.state})
      state('attached')
      for(const kind of ['connectionstatechange','iceconnectionstatechange','icegatheringstatechange','signalingstatechange'])
        listen(pc,kind,()=>state(kind))
      // Sample failed paths before connection. Post-connect stats alone miss
      // cases where no remote candidates arrived or every connectivity check failed.
      if(pc.getStats){
        const sample=async()=>{
          if(closed || pc.connectionState==='connected')return
          try{
            const report=await pc.getStats()
            let localCount=0,remoteCount=0,pairs=0,failed=0,requests=0,responses=0
            for(const row of report.values()){
              if(row.type==='local-candidate')localCount++
              if(row.type==='remote-candidate')remoteCount++
              if(row.type==='candidate-pair'){
                pairs++
                if(row.state==='failed')failed++
                requests+=row.requestsSent||0
                responses+=row.responsesReceived||0
              }
            }
            emit('rtc.checks',{channel,localCount,remoteCount,pairs,failed,requests,responses})
          }catch(e){error('rtc-stats',e)}
        }
        for(const delay of [600,2400,6000,12000,20000,28000]){
          const timer=setTimeout(sample,delay)
          removers.push(()=>clearTimeout(timer))
        }
      }
      let count=0
      listen(pc,'icecandidate',({candidate:c})=>{
        if(!c)return emit('rtc.gathered',{channel,candidateCount:count})
        count++
        if(count<=10)emit('rtc.candidate',{channel,candidate:c.type,protocol:c.protocol,candidateCount:count})
      })
      listen(pc,'icecandidateerror',e=>emit('rtc.candidateError',{channel,code:e.errorCode}))
    }
    function stats(rows){
      if(closed || performance.now()-lastSample<5000)return
      lastSample=performance.now()
      for(const r of rows.values()){
        if(r.type==='candidate-pair' && r.state==='succeeded' && r.nominated){
          const local=rows.get(r.localCandidateId),remote=rows.get(r.remoteCandidateId)
          emit('rtc.route',{localCandidate:local?.candidateType,remoteCandidate:remote?.candidateType,
            protocol:local?.protocol,roundTripMs:ms(r.currentRoundTripTime),availableKbps:round(r.availableOutgoingBitrate/1000),
            requests:r.requestsSent,responses:r.responsesReceived,bytesSent:r.bytesSent,bytesReceived:r.bytesReceived})
        }
        if(r.type===(role==='lab'?'inbound-rtp':'outbound-rtp') && (r.kind||r.mediaType)==='video'){
          const {packetsSent,packetsReceived,packetsLost,framesSent,framesReceived,framesDecoded,framesDropped,framesEncoded,freezeCount}=r
          emit('video.stats',{width:r.frameWidth,height:r.frameHeight,fps:r.framesPerSecond,jitterMs:ms(r.jitter),
            codec:rows.get(r.codecId)?.mimeType,packetsSent,packetsReceived,packetsLost,framesSent,framesReceived,
            framesDecoded,framesDropped,framesEncoded,freezeCount})
        }
      }
    }
    function finish(reason){
      if(closed)return
      emit('end',{reason})
      closed=true
      for(const remove of removers)remove()
      clearInterval(heartbeat)
      clearTimeout(limit)
      flush()
    }
    function partner(phone){
      if(!closed && role==='lab' && typeof phone==='string' && /^[a-f0-9]{32}$/.test(phone))report.phone=phone
    }
    const heartbeat=setInterval(()=>emit('heartbeat',network()),20000)
    const limit=setTimeout(()=>finish('capture-limit'),12*60000)
    emit('start',{...settings,...network()})
    permission()
    try{
      navigator.userAgentData?.getHighEntropyValues(['model','architecture','bitness','platformVersion']).then(data=>{
        if(closed)return
        const {model,architecture,bitness,platformVersion}=data
        Object.assign(report.device,clean({model,architecture,bitness,platformVersion}))
        emit('device.details')
      }).catch(noop)
    }catch{}
    for(const event of ['online','offline','focus','blur'])listen(window,event,()=>emit('page.'+event,network()))
    listen(document,'visibilitychange',()=>emit('page.visibility',network()))
    listen(navigator.connection,'change',()=>emit('network.change',network()))
    listen(window,'error',e=>emit('page.error',{error:errorName(e.error),line:e.lineno,column:e.colno}))
    listen(window,'unhandledrejection',e=>error('promise',e.reason))
    listen(window,'pagehide',()=>finish('page-hidden'))
    const preview=$('preview')
    for(const kind of ['loadedmetadata','playing','waiting','stalled','pause','ended','error','resize']){
      listen(preview,kind,()=>emit('preview.'+kind,{videoWidth:preview.videoWidth,videoHeight:preview.videoHeight,
        readyState:preview.readyState,videoMs:ms(preview.currentTime),code:preview.error?.code}))
    }
    // Unsupported stats, track properties or optional APIs must never break pairing.
    const api={id}
    for(const [name,fn] of Object.entries({emit,finish,track,watch,partner,stats,error,signal})){
      api[name]=(...args)=>{try{fn(...args)}catch{}}
    }
    return api
  }
  function admin(post,run,download){
    const panel=$('pairAdmin'),list=$('reportRows'),detail=$('reportDetail'),count=$('reportCount')
    let generation=0,selected=new Set()
    const text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el}
    const when=seconds=>new Date(seconds*1000).toLocaleString()
    const fields=obj=>Object.entries(obj).map(([k,v])=>k+'='+v).join(' · ')
    const read=id=>post('pairRead',{id})
    function outcome(r){
      const end=r.events.at(-1)
      const last=kind=>r.events.filter(e=>e.kind===kind).at(-1)
      const stage=last('error')
      const route=last('rtc.checks')
      if(last('tracking.firstOverlay') || last('analysis.firstFrame'))return 'Live tracking reached. Check later events for interruptions.'
      if(end.reason==='user' || end.reason==='page-hidden' || end.reason==='page-exit')return 'Stopped locally · '+end.reason
      if(last('service.error'))return 'Pairing service · '+last('service.error').peerType
      if(end.reason?.startsWith('direct-') && route){
        if(!route.localCount || !route.remoteCount)return 'Direct link failed. The browser reported missing local or remote routes at the last check.'
        if(!route.responses && route.requests)return 'No reply to network checks. Check local access and Wi-Fi isolation.'
      }
      if(last('tracking.identity')?.verified===false)return 'The tracking connection failed its identity check.'
      if(stage)return 'Last error · '+stage.stage+' · '+stage.error
      return 'Last step · '+(end.reason||end.kind)
    }
    async function inspect(id){
      const token=generation
      const {report:r,received}=await read(id)
      if(token!==generation)return
      const title=text('h4',r.role+' · '+r.id.slice(0,8)+' · '+when(received))
      const lines=r.events.map(({kind,ms,...values})=>'+'+(ms/1000).toFixed(3)+' s   '+kind+'   '+fields(values))
      detail.replaceChildren(title,text('strong',outcome(r)),text('p',fields(r.device)),
        text('p','Device start '+new Date(r.started).toISOString()+' · '+r.skipped+' older events omitted'),
        text('pre',lines.join('\n')))
      title.tabIndex=-1
      title.focus()
    }
    function render(rows){
      list.replaceChildren()
      const linked=new Set(rows.map(r=>r.phone).filter(Boolean))
      const first=rows[0]
      selected=new Set()
      if(first){
        selected.add(first.id)
        const partner=rows.find(r=>r.id===first.phone || r.phone===first.id)
        if(partner)selected.add(partner.id)
      }
      function summary(){
        count.textContent=rows.length+' reports · '+selected.size+' selected · Newest first'
      }
      for(const r of rows){
        const item=document.createElement('article'),label=document.createElement('label')
        const input=document.createElement('input')
        input.type='checkbox'
        input.checked=selected.has(r.id)
        input.onchange=()=>{if(input.checked)selected.add(r.id);else selected.delete(r.id);summary()}
        const last=r.last.reason||r.last.kind
        const group=r.phone || (linked.has(r.id)?r.id:null)
        label.append(input,text('span',r.role.toUpperCase()+' '+r.id.slice(0,8)+' · '+when(r.received)+' · '+
          r.os+' '+r.browser+' · Build '+r.build+' · '+last+(group?' · Pair '+group.slice(0,8):'')))
        const view=text('button','Inspect'),remove=text('button','Delete')
        view.onclick=()=>run(()=>inspect(r.id))
        remove.className='remove'
        remove.onclick=()=>{
          if(confirm('Delete this connection report from the server?'))run(async()=>{
            await post('pairDelete',{id:r.id})
            await refresh(true)
          })
        }
        item.append(label,view,remove)
        list.append(item)
      }
      summary()
    }
    $('pairExport').onclick=()=>run(async()=>{
      if(!selected.size || selected.size>10){count.textContent='Select 1 to 10 reports.';return}
      const token=generation,reports=[]
      for(const id of selected)reports.push(await read(id))
      if(token===generation)download(new Blob([JSON.stringify({schema:'sbs.pair-bundle/1',reports},null,2)],
        {type:'application/json'}),'sbs-connection-reports.json')
    })
    $('pairRefresh').onclick=()=>run(()=>refresh(true))
    async function refresh(signed){
      const token=++generation
      panel.hidden=!signed
      list.replaceChildren()
      detail.replaceChildren()
      selected.clear()
      if(!signed)return
      count.textContent='Loading connection reports…'
      try{
        const data=await post('pairList')
        if(token===generation)render(data.reports)
      }catch{
        if(token===generation)count.textContent='Logs unavailable. Check the reviews.php update or sign in again.'
      }
    }
    return refresh
  }
  window.sbsPairLog={
    admin,
    begin(...args){
      if(!$('pairLogging').checked){
        latest=null
        $('logState').textContent='Connection reports off'
        $('logDownload').hidden=$('logRetry').hidden=true
        return none
      }
      try{retry();return start(...args)}catch{
        $('logState').textContent='Connection logging unavailable.'
        return none
      }
    }
  }
  window.addEventListener('online',()=>{if(latest)retry()})
})()
