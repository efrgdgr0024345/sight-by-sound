// The studio hands off one aligned image and its detection list at a time.
// Optional workers never block the tap loop or write room or review data.
import {frameSchema,projections,overlayModel,liveOverlay,reviewGeometry,reviewPackage} from './reconstruction.js?v=42'
import {visit,watchWorld} from './world-store.js?v=42'
import {watchVideo} from './pose-time.js?v=42'
import {publisher} from './live-map.js?v=42'
const $=id=>document.getElementById(id)

export function observation(source,boxes,ratio,seq,time,context,origin){
  context.drawImage(source,0,0,160,120)
  return {schema:frameSchema,source:origin,seq,time,ratio,rgba:context.getImageData(0,0,160,120).data,
    // Unconfirmed detections can still mask moving features.
    boxes:boxes.map(b=>({...(b.named===false?{tentative:true}:{}),label:b.name??b.kind,score:b.confidence??b.score,
      x:b.x/160,y:b.y/120,w:b.w/160,h:b.h/120})).filter(b=>b.x>=0 && b.y>=0 && b.x<=1 && b.y<=1)}
}

export function createLabMap({photoBoxes,download,mapFix=()=>null,attitude=()=>null,showDots=()=>{},clearDots=()=>{}}){
  const panel=$('scenePanel'),viewer=$('sceneView'),status=$('mapProgress')
  const canvas=document.createElement('canvas')
  canvas.width=160;canvas.height=120
  const context=canvas.getContext('2d',{willReadFrequently:true})
  // Anti-alias before comparing portrait and landscape patches. The same
  // corner can otherwise disappear when the sampling grid rotates.
  context.imageSmoothingQuality='high'
  const preview=$('mapPreview'),info=$('previewInfo')
  const buffer=document.createElement('canvas')
  const link=$('pointLink'),live=publisher(link)
  let active,latest,expiry,streaming=false,previewTimer,previewSource,previewClock
  let clock=null,trail=[],lastTrail=0
  function publish(state,data){
    if(live)live.publish(state,data)
    const label=state==='frame'?'Point map · Live ↗':state==='loading'?'Point map · Starting ↗':'Point map ↗'
    if(link.textContent!==label)link.textContent=label
  }
  if(!live)link.onclick=event=>{
    event.preventDefault()
    panel.open=true
    panel.scrollIntoView()
  }
  function clearPreview(message=''){
    clearTimeout(expiry)
    preview.hidden=true
    preview.width=0
    info.textContent=message
  }
  function showPreview(data){
    const job=active,delay=Math.round(performance.now()-job.capture)
    clearPreview()
    if(!panel.open || !buffer.width || job.paused || job.skipPreview || data.seq!==job.seq || (data.source==='live' && delay>=1000)){
      buffer.width=0
      if(panel.open && !job.paused)info.textContent='Waiting for a fresh frame.'
      return
    }
    preview.width=buffer.width
    preview.height=buffer.height
    const g=preview.getContext('2d')
    g.drawImage(buffer,0,0)
    buffer.width=0
    const model=overlayModel(data)
    const tierColour={2:'#7eb6ff',3:'#3dff9a',4:'#ffd15c',5:'#ff6ad5'}
    g.save()
    for(const shape of model.shapes){
      g.beginPath()
      shape.points.forEach((mark,index)=>{
        const x=mark.x*preview.width,y=mark.y*preview.height
        if(index)g.lineTo(x,y)
        else g.moveTo(x,y)
      })
      g.closePath()
      g.globalAlpha=.28
      g.fillStyle=tierColour[shape.tier]||'#7eb6ff'
      g.fill()
    }
    g.globalAlpha=1
    g.lineWidth=3
    for(const edge of model.lines){
      g.strokeStyle=tierColour[edge.tier]||'#7eb6ff'
      g.beginPath()
      g.moveTo(edge.a.x*preview.width,edge.a.y*preview.height)
      g.lineTo(edge.b.x*preview.width,edge.b.y*preview.height)
      g.stroke()
    }
    g.font='bold 16px sans-serif'
    for(const mark of model.points){
      if(!mark.structure || mark.structure<2) continue
      g.fillStyle=tierColour[mark.structure]
      g.fillText(String(mark.structure),mark.x*preview.width+8,mark.y*preview.height-8)
    }
    g.restore()
    g.lineWidth=2
    g.strokeStyle='#061b25'
    g.font='bold 15px sans-serif'
    for(const mark of projections(data)){
      const x=mark.x*preview.width,y=mark.y*preview.height
      g.fillStyle=mark.label?'#ffcf65':mark.kind==='corner'?'#ff9767':mark.kind==='edge'?'#75beff':mark.refined?'#6affc4':'white'
      g.beginPath()
      g.arc(x,y,mark.label?6:3,0,2*Math.PI)
      g.fill()
      g.stroke()
      if(mark.label){
        const text=mark.label+' #'+mark.id+'?'
        const left=Math.max(2,Math.min(x+8,preview.width-g.measureText(text).width-2))
        g.strokeText(text,left,Math.max(16,y-6))
        g.fillText(text,left,Math.max(16,y-6))
      }
    }
    preview.hidden=false
    info.textContent='Processed frame '+data.seq+' · '+delay+' ms mapping time · '+
      (data.state==='lost'?'Tracking lost. Overlay off.':
       data.state==='initial'?'First view. Amber labels are object guesses.':
       'Orange corners · Blue edges · Lines and shapes join the corners that agree in this view')+
      (data.structure?.tier?' · Structure '+data.structure.tier+'/5':'')
    if(data.source==='live')expiry=setTimeout(()=>clearPreview('Waiting for a fresh frame.'),1000-delay)
  }
  panel.hidden=false
  $('sceneLink').onclick=()=>{panel.open=true}
  if(new URLSearchParams(location.search).has('laboratory'))$('mapImage').type='file'
  else $('mapPhoto').hidden=true
  function sync(){
    $('mapStart').disabled=!!active
    $('mapPhoto').disabled=!!active || streaming
    $('mapStart').textContent=streaming?'Resume mapping':'Start mapping'
    $('mapPause').disabled=!active || active.photo || !latest || latest.source!=='live' || (latest.segment!==active.segment && !active.paused)
    $('mapPause').textContent=active?.paused?'Resume updates':'Pause updates'
    $('mapStop').disabled=!active
    $('mapSave').disabled=!latest?.points.length
  }
  function stop(text,keepPhoto=false){
    if(!keepPhoto)clearPreview()
    buffer.width=0
    context.clearRect(0,0,160,120)
    if(active){
      if(active.live)hold('ended')
      clearTimeout(active.timer)
      clearTimeout(active.initTimer)
      clearTimeout(active.retry)
      active.depth?.terminate()
      active.engine?.terminate()
      active=null
    }
    status.textContent=text
    sync()
  }
  function hold(state){
    clearDots()
    active.matches=active.geometry=active.masks=null
    publish(state)
    if(latest?.source!=='live')return
    latest={...latest,state:'lost',direction:null,pose:null,matchedIds:[],matched:0,
      points:latest.points.filter(p=>p.source!=='camera').map(p=>p.source==='object'?{...p,visible:false}:p)}
    $('mapQuality').textContent='Last estimate · current camera position unknown.'
    renderViewer()
  }
  function send(){
    if(latest)viewer.contentWindow.postMessage(latest,location.origin)
  }
  viewer.onload=send
  function renderViewer(){
    if(!panel.open || !latest)return
    if(viewer.hidden){
      viewer.hidden=false
      viewer.src='./point-map.html?v=42&estimate'
    }else send()
  }
  panel.addEventListener('toggle',()=>{
    if(panel.open)renderViewer()
    else clearPreview()
  })
  function display(data,area){
    showPreview(data)
    if(active.live && !data.depth && !active.skipped)data.depthState=active.depthReady?'weak':active.depth?'loading':'unavailable'
    data.segment=active.segment
    if(area)data.area=area
    latest=data
    const now=performance.now()
    const sampleClock=active.sampleClock
    if(sampleClock && now-lastTrail>=1000){
      const estimate=reviewGeometry(data)
      if(estimate && data.state!=='lost'){
        trail.push({...sampleClock,estimate})
        if(trail.length>90)trail.shift()
        lastTrail=now
      }
    }
    if(active.live && !active.paused)publish('frame',data)
    renderViewer()
    const refined=data.points.filter(p=>p.source==='feature' && p.views>1).length
    const position=data.points.find(p=>p.source==='camera')
    const pose=position?'Phone / camera (u) '+[position.x,position.y,position.height].map(n=>n.toFixed(2)).join(', '):
      active.conflict?'Turn disagrees with image · map frozen · return to a familiar view':
      'Tracking lost · map frozen · return to a familiar view'
    $('mapQuality').textContent=data.source+' · '+pose+' · '+data.matched+' matches · '+refined+' points with parallax · '+
      data.accepted+' accepted frames · '+(data.depth?'relative depth':
        (active.skipped?'Tracking between depth samples':active.depthReady?'No depth contrast':active.depth?'Depth loading':'Depth unavailable · retrying')+
        ' · '+data.pending+' awaiting depth')+
      (active.live?' · '+(active.matchAxes?'Rotation aligned':'Visual only')+(active.levelled?' · Gravity levelled':''):'')
    const items=data.points.filter(p=>p.source==='object' && p.visible)
    const rows=items.map(p=>{
      const dims=p.clipped?'cropped · full size unknown':p.width===null?'extent unknown':
        'visible width × height '+p.width.toFixed(2)+' × '+p.size.toFixed(2)+' u'
      return (p.score<.5?'Tentative ':'')+p.name+' #'+p.id+' · '+dims+' · '+Math.round(100*p.score)+'% detector score'
    })
    for(const hint of data.hints)rows.push('If cup '+hint.cups.map(id=>'#'+id).join(', ')+
      ' is 6.5–14 cm tall and near the same depth, table #'+hint.id+' could span about '+
      hint.low.toFixed(2)+'–'+hint.high.toFixed(2)+' m across the image. Support and true dimensions unknown.')
    $('sceneSizes').replaceChildren(...rows.map(text=>{
      const row=document.createElement('div')
      row.textContent=text
      return row
    }))
    sync()
  }
  function begin(photo){
    stop('Preparing map…')
    if(photo || !streaming || latest?.source!=='live'){
      latest=null
      viewer.hidden=true
      viewer.removeAttribute('src')
    }
    $('mapQuality').textContent=$('sceneSizes').textContent=''
    trail=[]
    lastTrail=0
    const job=active={photo,segment:crypto.randomUUID?.()??String(Date.now()),seq:0,last:-Infinity,live:streaming && !photo}
    const storage=job.storage=text=>{
      const label=$('worldStorage')
      if(active===job || (!active && job.change===lastChange)){
        label.textContent=text
        label.hidden=false
      }
    }
    job.change=lastChange
    if(job.live)job.visit=visit(storage)
    job.misses=0
    if(job.live)publish('loading')
    sync()
    const fail=message=>{if(active===job)stop(message)}
    try{
      job.engine=new Worker(new URL('./reconstruction.js?v=42',import.meta.url),{type:'module'})
      job.engine.onerror=()=>fail('Mapping worker unavailable. Analysis can continue.')
      job.engine.onmessage=async ({data})=>{
        if(active!==job)return
        clearTimeout(job.timer)
        if(data.error)return fail(data.error)
        if(data.waiting){
          job.matches=job.geometry=null
          clearDots()
          job.busy=false
          job.waiting=true
          status.textContent='Looking for a detailed view before placing points…'
          return
        }
        job.waiting=false
        const {checkpoint,pixelMatches,levelled,conflict,...scene}=data
        if(job.live && !job.skipPreview){
          job.levelled=levelled
          job.conflict=conflict
          job.matchAxes=job.axes
          job.matches=pixelMatches
          job.geometry={edges:scene.edges,structure:scene.structure}
          if(scene.state==='lost')clearDots()
          job.matchedAt=job.capture
          job.matchRatio=scene.ratio
          job.state=scene.state
        }
        if(job.live){
          scene.epoch=await job.visit.epoch
          if(active!==job)return
          if(scene.state==='lost')job.misses++
          else job.misses=0
          if(scene.rebased){
            delete scene.rebased
            job.visit=visit(storage,job.visit.epoch)
            job.area=null
            job.segment=crypto.randomUUID?.()??String(Date.now())
          }
          if(checkpoint)job.area=(await job.visit.save(scene,checkpoint,job.fix))??job.area
        }
        if(active!==job)return
        job.busy=false
        // Start this interval after the frame has also cleared the map worker
        // and local store. Slow storage must not consume the tracking window.
        if(job.sampledDepth)job.nextDepth=performance.now()+700
        if(job.paused || job.skipPreview)return
        display(scene,job.area)
        if(photo)stop('Photo estimate · One view cannot resolve true depth or scale.'+(job.noObjects?' Detector unavailable.':''),true)
        else if(!job.paused)status.textContent=conflict?'Map frozen. Hold still or return to the last matching view.':
          data.state==='lost'?'Searching for known features…':
          data.state==='initial'?'Provisional first view · move slowly to gather more evidence.':'Comparing views with the existing map.'
      }
      async function process(values){
        clearTimeout(job.timer)
        const packet=job.pending
        if(!packet)return
        job.pending=null
        job.sampledDepth=!!values
        job.skipped=packet.skipDepth
        packet.depth=values
        if(job.live){
          packet.persist=true
          if(packet.seq===1 || job.waiting || job.misses>=10){
            packet.candidates=await job.visit.candidates(packet.ratio)
            job.misses=0
          }
          if(active!==job)return
        }
        job.engine.postMessage(packet,[packet.rgba.buffer])
        job.timer=setTimeout(()=>fail('Point matching timed out.'),8000)
      }
      function fallback(){
        if(active!==job || !job.depth)return
        clearTimeout(job.initTimer)
        job.depth.terminate()
        job.depth=null
        job.depthReady=false
        job.ready=true
        status.textContent='Ready · depth unavailable. Move sideways for overlapping views.'
        if(job.pending)process(null)
        if(!photo)job.retry=setTimeout(loadDepth,30000)
      }
      function request(){
        if(!job.ready || !job.pending)return
        if(!job.depthReady)return process(null)
        // Leave room for fast pose-only observations between model runs.
        // Never reuse a depth image on another set of pixels.
        if(job.live && performance.now()<job.nextDepth){
          job.pending.skipDepth=true
          return process(null)
        }
        job.depth.postMessage(job.pending.rgba)
        job.timer=setTimeout(fallback,12000)
      }
      job.submit=(packet,image,start=performance.now())=>{
        job.capture=start
        job.axes=packet.attitude
        job.sampleClock=clock
        job.fix=job.live?mapFix():null
        job.skipPreview=false
        if(panel.open){
          buffer.width=Math.round(640*Math.min(1,packet.ratio))
          buffer.height=Math.round(buffer.width/packet.ratio)
          buffer.getContext('2d').drawImage(image,0,0,buffer.width,buffer.height)
        }
        context.clearRect(0,0,160,120)
        job.busy=true
        job.pending=packet
        request()
      }
      status.textContent='Loading depth model locally…'
      function loadDepth(){
        if(job!==active)return
        const worker=job.depth=new Worker(new URL('./motion.js?v=42',import.meta.url),{type:'module'})
        worker.onerror=()=>{if(job.depth===worker)fallback()}
        worker.onmessage=({data})=>{
          if(job!==active || job.depth!==worker)return
          if(data==='error')return fallback()
          if(data==='ready'){
            clearTimeout(job.initTimer)
            job.depthReady=job.ready=true
            status.textContent=photo?'Estimating photo…':job.live?'Ready · waiting for live video.':'Ready · start video reanalysis.'
            request()
          }else process(data.values)
        }
        // Slow downloads should not turn a whole visit into a flat map.
        // Keep matching while a live model loads in the background.
        if(job.live)job.ready=true
        job.initTimer=setTimeout(fallback,120000)
        worker.postMessage('init')
      }
      loadDepth()
      return job
    }catch{fail('Mapping unavailable in this browser.')}
  }
  let lastChange=0
  watchWorld(({action,epoch})=>{
    if(!Number.isSafeInteger(epoch) || epoch<=lastChange || !['reset','delete'].includes(action))return
    lastChange=epoch
    const restart=active?.live && action==='reset'
    if(active?.live)stop('Mapping stopped.')
    if(latest?.source==='live'){
      latest=null
      viewer.hidden=true
      viewer.removeAttribute('src')
      $('mapQuality').textContent=$('sceneSizes').textContent=''
      sync()
    }
    const text=action==='delete'?'World maps deleted. Mapping stopped.':'Previous world archived. New world ready.'
    $('worldStorage').textContent=text
    $('worldStorage').hidden=false
    if(!active)status.textContent=text
    if(restart)begin(false)
  })
  function pause(){
    clearPreview()
    buffer.width=0
    active.skipPreview=true
    active.paused=true
    if(active.live)hold('paused')
    sync()
    status.textContent='Paused · last camera estimate only. Resume from a familiar view of the same scene or stop to release feature data.'
  }
  $('mapPause').onclick=()=>{
    if(!active)return
    if(!active.paused)return pause()
    active.paused=false
    if(active.live)publish('resuming')
    status.textContent='Waiting for a matching live view…'
    sync()
  }
  $('mapStart').onclick=()=>begin(false)
  $('mapStop').onclick=()=>stop('Mapping stopped. Saved areas are retained.')
  $('mapSave').onclick=()=>{
    const snapshot=reviewGeometry(latest)
    if(!snapshot)return
    download(new Blob([JSON.stringify(snapshot)],{type:'application/json'}),'sbs-estimate.json')
  }
  $('mapPhoto').onclick=()=>$('mapImage').click()
  $('mapImage').onchange=async event=>{
    const file=event.target.files[0]
    event.target.value=''
    if(!file || active)return
    const job=begin(true)
    if(!job)return
    try{
      const bitmap=await createImageBitmap(file)
      const image=document.createElement('canvas'),scale=480/Math.max(bitmap.width,bitmap.height)
      image.width=Math.round(bitmap.width*scale)
      image.height=Math.round(bitmap.height*scale)
      image.getContext('2d').drawImage(bitmap,0,0,image.width,image.height)
      bitmap.close()
      let boxes=[]
      try{boxes=await photoBoxes(image)}catch{job.noObjects=true}
      if(job===active)job.submit(observation(image,boxes,image.width/image.height,++job.seq,Date.now(),context,'photo'),image)
    }catch{if(job===active)stop('Unable to map this image. Try a different photo.')}
  }
  // A confirmed preview supplies frames even before audio analysis starts.
  // Stop polling as soon as the main detector can supply its aligned input.
  const sample=document.createElement('canvas')
  function samplePreview(){
    const source=previewSource,job=active
    if(!source || !job?.live || !job.ready || job.paused || job.busy ||
      source.readyState<2 || source.currentTime===job.previewTime || !source.videoWidth ||
      source.srcObject?.getVideoTracks()[0]?.muted)return
    job.previewTime=source.currentTime
    try{
      const start=performance.now(),capture=previewClock?.at(start,true)
      const ratio=source.videoWidth/source.videoHeight
      sample.width=Math.round(480*Math.min(ratio,1))
      sample.height=Math.round(sample.width/ratio)
      sample.getContext('2d').drawImage(source,0,0,sample.width,sample.height)
      // Wait for verified live labels. The preview only seeds geometry.
      offer(sample,[],ratio,'live',false,start,capture)
    }catch{
      if(active===job)stop('Preview unavailable. Camera analysis can still be used.')
    }finally{sample.width=0}
  }
  function canDraw(){
    return active?.live && !active.paused && !previewSource && $('showPoints').checked && $('show').checked
  }
  function drawLive(packet,mirror,start,capture){
    const now=performance.now()
    // An old match can propose an ID only. Locate both endpoints again
    // on the current input and require evidence along the edge.
    const recent=active.matchRatio===packet.ratio && now-active.matchedAt<950 && active.matches
    const {dots,model}=liveOverlay(packet,recent||[],recent?active.geometry:null,
      $('showCandidates').checked,mirror,active.matchAxes)
    active.lastDraw=start
    showDots(dots,active.state,model,start,packet.attitude,active.conflict,capture)
  }
  // On slower devices the detector can take longer than the overlay lifetime.
  // Recheck the displayed image between detections. This path cannot submit
  // observations, move the camera, save geometry or trigger warnings.
  function refresh(video,start,capture){
    const job=active
    if(!canDraw() || !job.masks || !job.matches?.length || start-job.lastDraw<100 ||
       start-job.maskTime>500 || start-job.matchedAt>=950 ||
       video.videoWidth/video.videoHeight!==job.matchRatio || job.maskRatio!==job.matchRatio)return
    try{
      sample.width=Math.min(480,video.videoWidth,Math.round(480*job.matchRatio))
      sample.height=Math.round(sample.width/job.matchRatio)
      sample.getContext('2d').drawImage(video,0,0,sample.width,sample.height)
      const packet=observation(sample,[],job.matchRatio,job.seq,Date.now(),context,'live')
      packet.boxes=job.masks
      packet.attitude=attitude(capture)
      drawLive(packet,job.mirror,start,capture)
    }catch{clearDots()}
    finally{sample.width=0}
  }
  function offer(image,boxes,ratio,origin,mirror=false,start=performance.now(),capture=null){
    if(!active || active.paused || active.photo || !active.ready || active.live!==(origin==='live'))return
    try{
      const now=performance.now()
      const draw=canDraw()
      const submit=!active.busy && now-active.last>=(active.live?150:220)
      if(!draw && !submit)return
      const packet=observation(image,boxes,ratio,active.seq+1,Date.now(),context,origin)
      if(active.live)packet.attitude=attitude(capture)
      if(draw){
        active.masks=packet.boxes
        active.maskTime=start
        active.maskRatio=ratio
        active.mirror=mirror
        if(now-start<200)drawLive(packet,mirror,start,capture)
      }
      if(!submit)return
      active.seq++
      active.last=now
      active.submit(packet,image,start)
    }catch{stop('Frame unavailable. Camera analysis continues.')}
  }
  return {
    offer,refresh,
    watching:()=>!!live?.visible(),
    feed(on,source){
      if(source!==previewSource){
        clearInterval(previewTimer)
        previewClock?.stop()
        previewClock=source?watchVideo(source):null
        previewSource=source
        if(source)previewTimer=setInterval(samplePreview,240)
      }
      if(streaming===on)return
      streaming=on
      if(on){
        if(active && !active.photo && !active.seq){
          active.live=true
          active.visit=visit(active.storage)
          publish('loading')
        }else begin(false)
      }else{
        if(active?.live)stop('Live feed ended. Saved areas are retained.')
        sync()
      }
    },
    end(){
      if(active && !active.photo && !active.live)stop('Analysis ended. Mapping stopped.')
    },
    geometry(){
      const final=reviewGeometry(latest)
      return reviewPackage(final,trail.length?trail:final?[{videoMs:clock?.videoMs??null,elapsedMs:clock?.elapsedMs??null,estimate:final}]:[])
    },
    note(time){
      if(!Number.isFinite(time?.elapsedMs))return
      clock={videoMs:Number.isSafeInteger(time.videoMs)&&time.videoMs>=0?time.videoMs:null,elapsedMs:Math.round(time.elapsedMs)}
    }
  }
}
