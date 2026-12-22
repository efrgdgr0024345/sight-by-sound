// The studio hands off one aligned image and its detection list at a time.
// Optional workers never block the tap loop or write room or review data.
import {frameSchema,projections} from './reconstruction.js?v=27'
const $=id=>document.getElementById(id)

export function observation(source,boxes,ratio,seq,time,context,origin){
  context.drawImage(source,0,0,160,120)
  return {schema:frameSchema,source:origin,seq,time,ratio,rgba:context.getImageData(0,0,160,120).data,
    boxes:boxes.map(b=>({label:b.name??b.kind,score:b.confidence??b.score,
      x:b.x/160,y:b.y/120,w:b.w/160,h:b.h/120})).filter(b=>b.x>=0 && b.y>=0 && b.x<=1 && b.y<=1)}
}

export function createLabMap({photoBoxes,download}){
  const panel=$('scenePanel'),viewer=$('sceneView'),status=$('mapProgress')
  const canvas=document.createElement('canvas')
  canvas.width=160;canvas.height=120
  const context=canvas.getContext('2d',{willReadFrequently:true})
  const preview=$('mapPreview'),info=$('previewInfo')
  const buffer=document.createElement('canvas')
  let active,latest,expiry
  function clearPreview(message=''){
    clearTimeout(expiry)
    preview.hidden=true
    preview.width=0
    info.textContent=message
  }
  function showPreview(data){
    const job=active,delay=Math.round(performance.now()-job.capture)
    clearPreview()
    if(job.paused || job.skipPreview || data.seq!==job.seq || (data.source==='live' && delay>=1000)){
      buffer.width=0
      if(!job.paused)info.textContent='Waiting for a fresh frame.'
      return
    }
    preview.width=buffer.width
    preview.height=buffer.height
    const g=preview.getContext('2d')
    g.drawImage(buffer,0,0)
    buffer.width=0
    g.lineWidth=2
    g.strokeStyle='#061b25'
    g.font='bold 15px sans-serif'
    for(const mark of projections(data)){
      const x=mark.x*preview.width,y=mark.y*preview.height
      g.fillStyle=mark.label?'#ffcf65':mark.refined?'#6affc4':'white'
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
       'White matches · Green matches refined by movement · Amber object guesses')
    if(data.source==='live')expiry=setTimeout(()=>clearPreview('Waiting for a fresh frame.'),1000-delay)
  }
  panel.hidden=false
  $('sceneLink').onclick=()=>{panel.open=true}
  $('mapImage').type='file'
  function sync(){
    $('mapStart').disabled=$('mapPhoto').disabled=!!active
    $('mapPause').disabled=!active || active.photo || !latest || latest.source!=='live'
    $('mapPause').textContent=active?.paused?'Resume updates':'Pause updates'
    $('mapStop').disabled=!active
    $('mapClear').disabled=!active && !latest
    $('mapSave').disabled=!latest?.points.length
  }
  function stop(text,keepPhoto=false){
    if(!keepPhoto)clearPreview()
    buffer.width=0
    context.clearRect(0,0,160,120)
    if(active){
      clearTimeout(active.timer)
      active.depth?.terminate()
      active.engine?.terminate()
      active=null
    }
    status.textContent=text
    sync()
  }
  function clear(){
    latest=null
    stop('Map cleared.')
    $('mapQuality').textContent=$('sceneSizes').textContent=''
    viewer.hidden=true
    viewer.removeAttribute('src')
  }
  function send(){
    if(latest)viewer.contentWindow.postMessage(latest,location.origin)
  }
  viewer.onload=send
  function display(data){
    showPreview(data)
    latest=data
    if(viewer.hidden){
      viewer.hidden=false
      viewer.src='./point-map.html?v=27&estimate'
    }else send()
    const refined=data.points.filter(p=>p.source==='feature' && p.views>1).length
    const position=data.points.find(p=>p.source==='camera')
    const pose=position?'Phone / camera (u) '+[position.x,position.y,position.height].map(n=>n.toFixed(2)).join(', '):
      'Tracking lost · map frozen · return to a familiar view'
    $('mapQuality').textContent=data.source+' · '+pose+' · '+data.matched+' matches · '+refined+' points with parallax · '+
      data.accepted+' accepted frames · '+(data.depth?'relative depth':'flat initial depth assumption')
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
    clear()
    const job=active={photo,seq:0,last:-Infinity}
    sync()
    const fail=message=>{if(active===job)stop(message)}
    try{
      job.engine=new Worker(new URL('./reconstruction.js?v=27',import.meta.url),{type:'module'})
      job.engine.onerror=()=>fail('Mapping worker unavailable. Analysis can continue.')
      job.engine.onmessage=({data})=>{
        if(active!==job)return
        clearTimeout(job.timer)
        if(data.error)return fail(data.error)
        job.busy=false
        display(data)
        if(photo)stop('Photo estimate · One view cannot resolve true depth or scale.'+(job.noObjects?' Detector unavailable.':''),true)
        else if(!job.paused)status.textContent=data.state==='lost'?'Searching for known features…':
          data.state==='initial'?'Provisional first view · move slowly to gather more evidence.':'Comparing views with the existing map.'
      }
      function process(values){
        clearTimeout(job.timer)
        const packet=job.pending
        if(!packet)return
        job.pending=null
        packet.depth=values
        job.engine.postMessage(packet,[packet.rgba.buffer])
        job.timer=setTimeout(()=>fail('Point matching timed out.'),8000)
      }
      function fallback(){
        if(active!==job || !job.depth)return
        job.depth.terminate()
        job.depth=null
        job.ready=true
        status.textContent='Depth unavailable. Starting with an approximate flat view.'
        process(null)
      }
      function request(){
        if(!job.ready || !job.pending)return
        if(!job.depth)return process(null)
        job.depth.postMessage(job.pending.rgba)
        job.timer=setTimeout(fallback,12000)
      }
      job.submit=(packet,image)=>{
        job.capture=performance.now()
        job.skipPreview=false
        buffer.width=Math.round(640*Math.min(1,packet.ratio))
        buffer.height=Math.round(buffer.width/packet.ratio)
        buffer.getContext('2d').drawImage(image,0,0,buffer.width,buffer.height)
        context.clearRect(0,0,160,120)
        job.busy=true
        job.pending=packet
        request()
      }
      status.textContent='Loading depth model locally…'
      job.depth=new Worker(new URL('./motion.js?v=27',import.meta.url),{type:'module'})
      job.depth.onerror=fallback
      job.depth.onmessage=({data})=>{
        if(job!==active || !job.depth)return
        clearTimeout(job.timer)
        if(data==='error')return fallback()
        if(data==='ready'){
          job.ready=true
          status.textContent=photo?'Estimating photo…':'Ready · start or continue phone analysis or video reanalysis.'
          request()
        }else process(data.values)
      }
      job.timer=setTimeout(fallback,60000)
      job.depth.postMessage('init')
      return job
    }catch{fail('Mapping unavailable in this browser.')}
  }
  function pause(){
    clearPreview()
    buffer.width=0
    active.skipPreview=true
    active.paused=true
    sync()
    status.textContent='Paused · last camera estimate only. Resume from a familiar view of the same scene or stop to release feature data.'
  }
  $('mapPause').onclick=()=>{
    if(!active)return
    if(!active.paused)return pause()
    active.paused=false
    status.textContent='Waiting for a matching live view…'
    sync()
  }
  $('mapStart').onclick=()=>begin(false)
  $('mapStop').onclick=()=>stop('Mapping stopped. Last estimate retained in this tab.')
  $('mapClear').onclick=clear
  $('mapSave').onclick=()=>download(new Blob([JSON.stringify(latest)],{type:'application/json'}),'sbs-estimate.json')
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
  return {
    offer(image,boxes,ratio,origin){
      if(!active || active.paused || active.photo || active.busy || !active.ready || performance.now()-active.last<220)return
      try{
        active.last=performance.now()
        active.submit(observation(image,boxes,ratio,++active.seq,Date.now(),context,origin),image)
      }catch{stop('Frame unavailable. Camera analysis continues.')}
    },
    end(){
      if(!active || active.photo)return
      if(latest?.source==='live')pause()
      else stop('Analysis ended. Mapping stopped.')
    }
  }
}
