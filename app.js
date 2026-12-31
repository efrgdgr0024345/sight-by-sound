import {supportedLabel,floorProjection,boxState,motionBuild,W,H,tracks,cue,contours,createDetector,createBoxTracker} from './motion.js?v=42'
const $=s=>document.querySelector(s)
const video=$('#field video'), status=$('#status'), volume=$('#volume'), growth=$('#growth')
const zones=[...document.querySelectorAll('.zone')]
const tests=[...document.querySelectorAll('#tests button')]
const canvas=document.createElement('canvas')
canvas.width=W; canvas.height=H
const ctx=canvas.getContext('2d',{willReadFrequently:true})
let audio, timer, tapTimer, session=0, last=0, direction=-1
const frequency=$('#frequency'),duration=$('#duration'),spacing=$('#spacing')
const strong=$('#strong'),toneState=$('#toneState')
const tones=[...document.querySelectorAll('#tones button')]
function trace(event,details,error){
  window.tapTrace(event,details,error)
  if(error)studio?.error(event,error.name)
}
const params=new URLSearchParams(location.search)
const lab=params.has('laboratory'),sender=!lab && params.has('camera')
let remoteStream=null,studio=null,replaying=false,phoneFrame=null
// Only the camera device supplies location. Keep the sensor adapter optional.
let sensors,remoteSensors,locationAPI,rearLens=null,sensorTimer,monitoring=false
const rotateOnly=$('#rotateOnly'),placeWorld=$('#placeWorld'),placeStatus=$('#placeStatus'),placeNumbers=$('#placeNumbers')
const sensorPanel=$('#sensorPanel')
if(!params.has('review') && !params.has('project')){
  if(sender)$('#phoneSetup').append($('#placeOption'))
  if(lab)$('#linkState').after(sensorPanel)
  import('./map-location.js?v=42').then(api=>{
    locationAPI=api
    if(!lab)$('#placeOption').hidden=false
    showSensors()
  }).catch(()=>{
    if(!lab){$('#placeOption').hidden=false;rotateOnly.disabled=placeWorld.disabled=true}
    showSensors()
  })
}
function sensorSample(){
  if(!lab)return sensors?.sample(sender || rearLens)??(placeWorld.checked || rotateOnly.checked?null:{status:'off'})
  if(!remoteSensors)return null
  const {fix,status,received,attitude}=remoteSensors
  const elapsed=performance.now()-received
  if(elapsed>2500)return null
  const current=fix && locationAPI.readFix({...fix,age:fix.age+elapsed})
  if(!current && ['ready','coarse'].includes(status?.gps))
    return {status:{...status,gps:'stale'},attitude:elapsed<500?attitude:null}
  return {status,fix:current,attitude:elapsed<500?attitude:null}
}
function mapFix(){
  return sensorSample()?.fix??null
}
// Only announce stable changes. Keep live measurements outside the live region.
let pendingMessage,pendingSince
function showSensors(tick=false){
  sensorPanel.hidden=lab && !monitoring
  const sample=monitoring?sensorSample():null
  const state=sample?.status
  sensorPanel.classList.toggle('ready',state?.tilt==='ready' &&
    (state.gps==='off'?!!sample?.attitude:state.gps==='ready' && state.direction==='ready'))
  let text
  if(!locationAPI)text='Map sensor checks unavailable. Reload the page to retry.'
  else if(!monitoring && rotateOnly.checked)text='Rotation only · allow orientation when starting the rear camera. GPS off.'
  else if(!monitoring && placeWorld.checked)
    text='GPS, compass and tilt will be checked when you '+(sender?'share video.':'start the camera.')
  else if(!monitoring)text='GPS, compass and tilt off for mapping.'
  else if(lab && !tick && !sample)text='Checking phone sensors…'
  else if(!lab && !sample)text='Sensor checks failed. Switch the map option off and on to retry.'
  else text=locationAPI.sensorMessage(sample,lab)
  if(pendingMessage!==text){pendingMessage=text;pendingSince=performance.now()}
  if((!tick || !sample || performance.now()-pendingSince>=750) && placeStatus.textContent!==text)
    placeStatus.textContent=text
  const numbers=locationAPI?.sensorNumbers(sample)??''
  if(placeNumbers.textContent!==numbers)placeNumbers.textContent=numbers
}
function startLocation(){
  monitoring=true
  if(!lab && !sensors && (placeWorld.checked || rotateOnly.checked) && locationAPI){
    try{sensors=locationAPI.observeLocation(placeWorld.checked,axes=>{
      if(rearLens && dots.length && (!dotAxes || locationAPI.turned(dotAxes,axes)))clearDots()
      if(sender)clearPhoneDots?.(axes)
    })}catch{}
  }
  if(sensorTimer==null)sensorTimer=setInterval(()=>showSensors(true),500)
  showSensors()
}
function endLocation(){
  monitoring=false
  clearInterval(sensorTimer)
  sensorTimer=null
  sensors?.stop()
  sensors=remoteSensors=null
  rearLens=null
  showSensors()
}
placeWorld.onchange=rotateOnly.onchange=event=>{
  if(event.target.checked)(event.target===placeWorld?rotateOnly:placeWorld).checked=false
  sensors?.stop()
  sensors=null
  clearDots()
  if(monitoring)startLocation()
  else showSensors()
}
// Rotation is sampled against the video frame, before a potentially slow
// detector. An unaligned remote report is useful for status only.
let videoClock,clearPhoneDots
function attitudeForFrame(time){
  if(!Number.isFinite(time) || !monitoring)return null
  if(!lab)return rearLens?sensors?.at(time):null
  if(!remoteSensors || performance.now()-remoteSensors.received>500)return null
  return locationAPI?.attitudeAt(remoteSensors.samples,time)??null
}
let mapper,analysisLive=false,sharedPreview=null,pairTrace
// Preview and analysis are two views of the same confirmed phone stream.
// Switching between them must not restart reconstruction.
function syncMap(){
  const preview=!replaying && sharedPreview?.srcObject?.active ? sharedPreview : null
  mapper?.feed(analysisLive || !!preview,analysisLive?null:preview)
}
let comparing=false,primedAudio
const mute=$('#muteTaps')
function liveSettings(on){
  for(const control of [frequency,volume,$('#low'),...tones])control.disabled=on
  mute.hidden=!on
  if(on){
    frequency.value=300
    volume.value=mute.getAttribute('aria-pressed')==='true'?0:volume.max
    labels()
  }
}
mute.onclick=()=>{
  const muted=Number(volume.value)>0
  mute.setAttribute('aria-pressed',String(muted))
  mute.textContent=muted?'Unmute taps':'Mute taps'
  liveSettings(true)
}
function modeLabel(){
  return frequency.value+' Hz · '+(strong.checked?'Sustained':'Original')
}
let resumeTimer, tapCount=0, muteTimer
const liveTaps=$('#liveTaps')
function showLiveSettings(){
  liveTaps.textContent=modeLabel()+' · '+(Number(volume.value)?volume.value+'% volume':'Muted')+
    ' · Taps scheduled: '+tapCount
}
window.addEventListener('tapfile-start',()=>stop('File test selected'))
function gapMs(interval){
  return Math.max(40,(interval-105)*Number(spacing.value)/100)
}
function labels(){
  $('#hz').value=frequency.value+' Hz'
  $('#lengthValue').value=duration.value+' ms'
  $('#gapValue').value=spacing.value+'%'
  const gap=side=>Math.round(gapMs(cue(growth.value/100,side).interval))
  $('#gaps').textContent='Test gaps at this growth level · Side '+gap(0)+' ms · Front '+gap(1)+' ms'
  if(!liveTaps.hidden)showLiveSettings()
  $('#vol').value=volume.value+'%'
  for(const button of tones)button.setAttribute('aria-pressed',parseInt(button.textContent,10)===Number(frequency.value))
  if(!comparing)toneState.textContent=modeLabel()
  $('#speed').value=growth.value+'%'
}
growth.oninput=labels
for(const control of [frequency,duration,spacing,volume]){
  control.oninput=()=>{labels(); resetCheck()}
}
$('#low').onclick=()=>{frequency.value=120;labels();resetCheck()}
strong.onchange=()=>{
  if(!cameraActive)stop()
  labels()
  resetCheck()
}
for(const button of tones)button.onclick=()=>{
  frequency.value=parseInt(button.textContent,10)
  resetCheck()
  labels()
  if(!cameraActive)start(1,true)
}
$('#compareStop').onclick=()=>stop()
$('#reset').onclick=()=>{
  strong.checked=strong.defaultChecked
  stop()
  for(const control of [frequency,duration,spacing,volume,growth])control.value=control.defaultValue
  resetCheck()
  labels()
}
$('#testStop').onclick=()=>stop()
labels()

const viewer=$('#viewer'),expand=$('#expand'),field=$('#field'),stageArea=$('#stage')
function fitCamera(){
  if(!video.videoWidth || !video.videoHeight)return
  const ratio=video.videoWidth/video.videoHeight
  // Keep the image, overlay and thirds in the same rectangle through rotation and resizing.
  field.style.setProperty('--frame-ratio',String(ratio))
  if(!viewer.classList.contains('expanded'))return
  const width=Math.min(stageArea.clientWidth,stageArea.clientHeight*ratio)
  field.style.width=width+'px'
  field.style.height=width/ratio+'px'
}
function setExpanded(active){
  viewer.classList.toggle('expanded',active)
  document.body.classList.toggle('expanded',active)
  expand.textContent=active?'Exit full screen':'Full screen'
  if(active){
    fitCamera()
    $('#closeCamera').focus({preventScroll:true})
  }
  else{
    field.style.width=field.style.height=''
    if(document.fullscreenElement===viewer)document.exitFullscreen().catch(()=>{})
  }
}
$('#closeCamera').onclick=()=>{
  stop()
  $('#camera').focus()
}
expand.onclick=()=>{
  const active=!viewer.classList.contains('expanded')
  setExpanded(active)
  // Keep the viewport layout on mobile browsers without element fullscreen.
  if(active && document.fullscreenEnabled)viewer.requestFullscreen().catch(()=>fitCamera())
}
document.addEventListener('fullscreenchange',()=>{
  if(document.fullscreenElement!==viewer)setExpanded(false)
  else if(!viewer.classList.contains('expanded'))setExpanded(false)
  else fitCamera()
})
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && viewer.classList.contains('expanded'))setExpanded(false)
})
video.addEventListener('resize',()=>{
  fitCamera()
  clearDots()
  phoneFrame=null
  overlay.clearRect(0,0,W,H)
})
new ResizeObserver(fitCamera).observe(stageArea)

function stop(message='Stopped'){
  videoClock?.stop()
  videoClock=null
  verifier?.stop()
  verifier=null
  clearDots()
  if(!lab && !sender)endLocation()
  phoneFrame=null
  comparing=false
  toneState.textContent=modeLabel()
  clearTimeout(tapReset)
  clearTimeout(muteTimer)
  if(cameraActive){
    analysisLive=false
    studio?.end(message)
    record('Camera session ended')
    cameraEvent('Stopped · '+message,false)
  }
  $('#decision').textContent='Camera idle'
  stopDepth()
  setExpanded(false)
  expand.disabled=true
  field.classList.remove('live')
  overlay.clearRect(0,0,W,H)
  $('#stats').textContent=legend
  meters(-1,0)
  approachMeter.textContent="Approach 0%"
  liveTaps.hidden=true
  liveSettings(false)
  $('#processing').hidden=true
  if(lab){
    $('#preview').hidden=!remoteStream
  }
  cameraActive=false
  $('#actual').textContent='Camera off'
  video.style.transform=''
  session++
  clearInterval(timer)
  clearInterval(tapTimer)
  if(replaying){
    video.onended=video.onerror=video.ontimeupdate=null
    video.pause()
    video.removeAttribute('src')
    video.load()
    replaying=false
  }
  syncMap()
  studio?.sync()
  video.srcObject?.getTracks().forEach(track=>track.stop())
  video.srcObject=null
  clearTimeout(resumeTimer)
  window.stopTapFile()
  if(audio){
    trace('Web Audio stop',{message,state:audio.state,tapCount})
    audio.onstatechange=null
    audio.close().catch(error=>trace('Audio close failed',{},error))
  }
  tapCount=0
  audio=null
  direction=-1
  last=-1
  tests.forEach(b=>b.setAttribute('aria-pressed','false'))
  zones.forEach(z=>z.classList.remove('active'))
  status.textContent=message
}
function signal(side,level,reason){
  try{
    scheduleTap(side,level,reason)
  }catch(error){
    trace('Tap scheduling failed',{side,level,state:audio?.state},error)
    stop('Tap playback failed. Check Audio diagnostics.')
  }
}
function tapCue(level,side){
  // Keep the felt range close to the setup preview. Timing still uses raw growth.
  const timing=cue(level,side)
  const strength=cue(.8+.2*level,side)
  return {...strength,interval:timing.interval}
}
function scheduleTap(side,level,reason){
  zones.forEach((z,i)=>z.classList.toggle('active',i===side))
  if(side<0){direction=-1;return}
  const {interval,gain}=tapCue(level,side)
  const now=audio.currentTime
  const length=Number(duration.value)
  const wait=comparing?500:direction===side?length+gapMs(interval):165
  if((now-last)*1000<wait)return
  if(!cameraActive && Number(volume.value)>0){
    heard.add(side)
    confirmAudio.disabled=!(heard.has(0) && heard.has(2))
  }
  if(!Number(volume.value))return
  last=now
  direction=side
  const tone=audio.createOscillator(), envelope=audio.createGain(), pan=audio.createStereoPanner()
  tone.frequency.value=Number(frequency.value)
  pan.pan.value=side-1
  // At the largest centre cue the mono peak stays below 0.88 before
  // equal-power panning. Hold the peak, then fade to avoid a click.
  const peak=gain*volume.value/100*(strong.checked?2:1)
  const end=now+length/1000
  envelope.gain.setValueAtTime(0,now)
    .linearRampToValueAtTime(peak,now+(strong.checked ? .008 : .015))
  if(strong.checked)envelope.gain.setValueAtTime(peak,end-.015)
  envelope.gain.linearRampToValueAtTime(0,end)
  tone.connect(envelope).connect(pan).connect(audio.destination)
  meters(side,level)
  clearTimeout(tapReset)
  tapReset=setTimeout(()=>meters(-1,0),length)
  if(cameraActive){
    const gainPercent=peakPercent(side,level)
    record('Tap '+tests[side].textContent+' · '+modeLabel()+' · '+reason+
      ' · '+gainPercent+'% gain · '+Math.round(length+gapMs(interval))+' ms period')
  }
  tone.start(now);tone.stop(now+(length+5)/1000)
  tapCount++
  if(cameraActive){
    studio?.tap(side,level,reason,peak,length,interval)
    showLiveSettings()
  }
  if(tapCount===1 || tapCount%10===0){
    trace('Tap scheduled',{tapCount,side:tests[side].textContent,frequency:frequency.value,
      volume:volume.value,sustained:strong.checked,monoPeak:peak.toFixed(3),level:level.toFixed(2),state:audio.state,time:now.toFixed(3)})
  }
}
const mode=$('#mode')
const reportKey='sbs.camera.report'
const cameraLog=$('#cameraLog'),notice=$('#cameraNotice')
let report={active:false,events:[]}
function renderReport(){
  cameraLog.value=report.events.join('\n')
  cameraLog.scrollTop=cameraLog.scrollHeight
}
function cameraEvent(message,active=true){
  report.active=active
  report.events.push(new Date().toISOString()+' '+message)
  report.events=report.events.slice(-24)
  renderReport()
  try{localStorage.setItem(reportKey,JSON.stringify(report))}
  catch{$('#reportInfo').textContent='Storage unavailable. Camera diagnostics last until this page closes.'}
}
function cameraNotice(message){
  notice.textContent=message
  notice.hidden=!message
}
try{
  const saved=JSON.parse(localStorage.getItem(reportKey))
  if(Array.isArray(saved?.events)){
    report=saved
    renderReport()
    if(report.active){
      mode.value='motion'
      cameraNotice('Previous camera session ended unexpectedly. Motion and outlines selected for recovery.')
      cameraEvent('Detected unfinished session on page load',false)
    }
  }
}catch{}
$('#clearCamera').onclick=()=>{
  report={active:false,events:[]}
  try{localStorage.removeItem(reportKey)}catch{}
  renderReport()
  $('#reportState').textContent='Report cleared.'
}
$('#copyCamera').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(cameraLog.value)
    $('#reportState').textContent='Copied.'
  }catch{
    cameraLog.focus()
    cameraLog.select()
    $('#reportState').textContent='Select Copy on your phone.'
  }
}
function updateMode(){
  const objects=mode.value==='objects'
  $('#modelInfo').hidden=!objects
  $('#ai').disabled=objects
  if(objects)$('#ai').checked=false
}
mode.onchange=()=>{
  cameraNotice("")
  updateMode()
  if(cameraActive)start(-1,false,replaying)
}
updateMode()

// Verify the exact sampled boxes before transferring the result to a later
// frame. A matching track ID, class and current overlap are all required.
function labelVerifier(mirror){
  const info=$('#labelStatus')
  let worker,ready=false,pending,verified=[],deadline,expiry=0,generation=0,nextCheck=0
  function reset(){
    generation++
    verified=[]
    expiry=0
  }
  function stop(){
    clearTimeout(deadline)
    worker?.terminate()
    worker=null
    pending=null
    info.textContent=''
    reset()
  }
  function failed(){
    stop()
    info.textContent='Second detector unavailable · showing strong repeated guesses only.'
  }
  try{
    worker=new Worker(new URL('./labels.js?v=42',import.meta.url))
    info.textContent='Checking labels · loading EfficientDet Lite2…'
    deadline=setTimeout(failed,30000)
    worker.onerror=failed
    worker.onmessage=({data})=>{
      clearTimeout(deadline)
      if(data==='failed')return failed()
      if(data==='ready'){
        ready=true
        info.textContent='EfficientDet Lite2 cross-check on · names are guesses.'
        return
      }
      if(!pending)return
      if(pending.generation===generation){
        if(mirror)for(const b of data)b.x=W-b.x
        verified=pending.boxes.filter(b=>supportedLabel(b,data))
        expiry=pending.at+850
      }
      pending=null
    }
  }catch{failed()}
  function update(boxes,at){
    for(const b of boxes)b.named=supportedLabel(b,worker?
      (at<expiry?verified.filter(v=>v.id===b.id):[]):null)
    if(!worker || !ready || pending || at<nextCheck || !boxes.some(b=>b.repeats>=2))return
    nextCheck=at+420
    const job=pending={boxes,at,generation}
    deadline=setTimeout(failed,4000)
    try{
      createImageBitmap(input).then(image=>{
        if(pending!==job)return image.close()
        worker.postMessage(image,[image])
      }).catch(()=>{if(pending===job)failed()})
    }catch{failed()}
  }
  return {update,reset,stop}
}
let verifier

let modelPromise
function loadModel(){
  if(!modelPromise)modelPromise=(async()=>{
    const root='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
    const {FilesetResolver,ObjectDetector}=await import(root+'/vision_bundle.mjs')
    const files=await FilesetResolver.forVisionTasks(root+'/wasm')
    return ObjectDetector.createFromOptions(files,{
      baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite'},
      scoreThreshold:.42,maxResults:12
    })
  })().catch(error=>{modelPromise=null;throw error})
  return modelPromise
}
const input=document.createElement('canvas')
const inputCtx=input.getContext('2d',{alpha:false})
function detectObjects(model,source,mirror=false){
  const width=source.width,height=source.height
  const sx=W/width,sy=H/height
  return model.detect(source).detections.map(({boundingBox:b,categories})=>{
    const x=(b.originX+b.width/2)*sx
    return {kind:categories[0].categoryName,score:categories[0].score,x:mirror?W-x:x,
      y:(b.originY+b.height/2)*sy,w:b.width*sx,h:b.height*sy}
  })
}
function objectBoxes(model,mirror){
  // Bound inference textures even when a phone supplies a high-resolution feed.
  const scale=Math.min(1,480/Math.max(video.videoWidth,video.videoHeight))
  const width=Math.round(video.videoWidth*scale),height=Math.round(video.videoHeight*scale)
  if(input.width!==width || input.height!==height){input.width=width;input.height=height}
  inputCtx.drawImage(video,0,0,width,height)
  return detectObjects(model,input,mirror)
}

async function start(side,compare=false,replay=false){
  stop('Starting audio…')
  comparing=compare
  if(compare)toneState.textContent='Starting '+modeLabel()
  const id=session
  cameraActive=side<0
  replaying=replay
  if(cameraActive && !replay){liveSettings(true);if(!sender)startLocation()}
  if(replay)syncMap()
  if(cameraActive)studio?.begin(replay)
  if(cameraActive)cameraEvent('Build '+appBuild+' · Starting '+mode.value+' · '+navigator.userAgent.slice(0,180))
  let stage='audio'
  try{
    trace('Web Audio requested',{mode:cameraActive?'camera':tests[side].textContent,
      gesture:navigator.userActivation?.isActive,route:sink?'selected':'system',volume:volume.value})
    const Context=window.AudioContext || window.webkitAudioContext
    const paired=lab && cameraActive && !replay
    audio=paired && primedAudio || new Context()
    if(paired)primedAudio=null
    const context=audio
    trace('Audio context created',{state:context.state,sampleRate:context.sampleRate,
      channels:context.destination.channelCount})
    resumeTimer=setTimeout(()=>{
      if(id!==session)return
      trace('Audio startup timed out',{state:context.state,stage},new Error('No response in 6 seconds'))
      stop('Audio did not start. Check site sound settings and try Play test taps.')
    },6000)
    await context.resume()
    if(id!==session)return
    if(sink){
      stage='output'
      await audio.setSinkId(sink)
      if(id!==session)return
    }
    clearTimeout(resumeTimer)
    if(lab && cameraActive && !replay)pairTrace?.emit('analysis.audio',{audioState:context.state,sampleRate:context.sampleRate,
      frequency:Number(frequency.value),volume:Number(volume.value)})
    trace('Audio ready',{state:context.state,route:sink?'selected':'system'})
    if(context.state!=='running')throw new Error('Audio context '+context.state)
    audio.onstatechange=()=>{
      trace('Audio state changed',{state:context.state})
      if(id===session && audio.state!=='running')stop('Audio interrupted. Test stopped.')
    }
    if(compare){
      const playNext=()=>{
        if(id!==session)return
        if(!Number(volume.value))return stop("Muted")
        if(tapCount===3)return stop('Comparison complete')
        signal(1,1)
        if(id!==session)return
        toneState.textContent=modeLabel()+' · '+(Number(volume.value)?'Tap '+tapCount+' of 3':'Muted')
        timer=setTimeout(playNext,tapCount===3?180:520)
      }
      playNext()
      return
    }
    if(side>=0){
      tests[side].setAttribute('aria-pressed','true')
      status.textContent='Testing '+tests[side].textContent.toLowerCase()
      const end=performance.now()+10000
      timer=setInterval(()=>performance.now()>=end?stop('Test complete'):signal(side,growth.value/100),25)
      return
    }
    stage='camera'
    trace('Camera requested',{audioCapture:false})
    if(!lab && !devices?.getUserMedia)return stop('Camera unavailable. Open this page over HTTPS in Safari or Chrome.')
    if(lab && !replay && !remoteStream?.active)return stop('Pair the phone first.')
    let mirror=false, interrupted=false
    if(replay){
      stage='replay'
      video.onended=()=>{if(id===session)stop('Replay complete')}
      video.onerror=()=>{
        if(id!==session)return
        studio.error('Video decode failed',video.error?.code)
        stop('Cannot decode clip. Choose another video.')
      }
      video.src=studio.url()
      status.textContent='Preparing replay…'
      $('#actual').textContent='Recorded video · Replay'
    }else{
      const choice=lab?'environment':source.value
      const constraints=choice==='default'?{}:choice.startsWith('id:')?
        {deviceId:{exact:choice.slice(3)}}:{facingMode:{exact:choice}}
      constraints.width={ideal:640}
      constraints.height={ideal:480}
      constraints.frameRate={ideal:15}
      cameraEvent('Requesting video')
      status.textContent=lab?'Starting the phone feed…':'Waiting for camera permission…'
      const stream=lab?remoteStream.clone():await devices.getUserMedia({video:constraints,audio:false})
      if(lab){
        $('#labStart').disabled=true
        $('#preview').hidden=true
      }
      if(id!==session){stream.getTracks().forEach(t=>t.stop());return}
      video.srcObject=stream
      const track=stream.getVideoTracks()[0]
      const facing=lab?'environment':track.getSettings().facingMode || choice
      rearLens=facing==='environment'
      mirror=facing==='user'
      video.style.transform=mirror?'scaleX(-1)':''
      $('#actual').textContent=lab?'Phone camera · Direct video':(track.label || source.selectedOptions[0].textContent)+
        (mirror?' · Mirrored':' · Unmirrored')
      refreshDevices()
      track.onended=()=>{if(id===session)stop('Camera disconnected. Test stopped.')}
      track.onmute=()=>{
        if(id!==session)return
        interrupted=true
        cameraEvent('Video temporarily muted')
        clearTimeout(muteTimer)
        muteTimer=setTimeout(()=>{
          if(id===session && interrupted)stop('Camera interrupted. Test stopped.')
        },1500)
      }
      track.onunmute=()=>{
        if(id!==session)return
        clearTimeout(muteTimer)
        cameraEvent('Video resumed')
        interrupted=false
      }
      await video.play()
    }
    if(id!==session)return
    field.classList.add('live')
    fitCamera()
    expand.disabled=false
    if(!replay){
      cameraEvent('Video playing '+video.videoWidth+'x'+video.videoHeight)
      // Warm the mapper in parallel with the object detector on a local camera.
      if(!lab){analysisLive=true;syncMap()}
    }
    let objects=mode.value==='objects'
    let model,slowFrames=0,target=-1,intensity=0
    function fallback(message,error){
      verifier?.stop()
      verifier=null
      clearDots()
      objects=false
      target=-1
      intensity=0
      signal(-1,0)
      overlay.clearRect(0,0,W,H)
      approachMeter.textContent='Approach 0%'
      mode.value='motion'
      updateMode()
      if(lab && !replay)pairTrace?.emit('analysis.fallback',{mode:'motion'})
      cameraNotice(message+' Switched to Motion and outlines.')
      cameraEvent(notice.textContent+(error?' · '+error.name:''))
      trace('Motion fallback',{message},error)
      status.textContent='Starting motion tracking…'
      $('#decision').textContent='Quiet · Waiting for fresh frames'
      if(model){
        modelPromise=null
        try{model.close()}catch{}
        model=null
      }
    }
    if(objects){
      stage='model'
      cameraEvent('Loading object detector')
      status.textContent='Loading object detector…'
      try{
        const timeout=new Promise((_,reject)=>{
          resumeTimer=setTimeout(()=>reject(new Error('Model timeout')),20000)
        })
        model=await Promise.race([loadModel(),timeout])
        if(id!==session)return
        if(replay){
          // Pay the first inference cost before the clip starts advancing.
          status.textContent='Preparing object detector…'
          input.width=480
          input.height=270
          model.detect(input)
          cameraEvent('Detector ready for replay')
        }else cameraEvent('Detector ready · Waiting for first inference')
      }catch(error){
        if(id!==session)return
        fallback('Object detector could not start.',error)
      }
      clearTimeout(resumeTimer)
    }
    // Do not consume the start of the clip while loading the object detector.
    if(replay){
      stage='replay'
      await video.play()
      if(id!==session)return
      cameraEvent('Replay playing '+video.videoWidth+'x'+video.videoHeight)
    }
    if(!replay)videoClock=locationAPI?.watchVideo(video,now=>{
      if(id===session && analysisLive && objects && !interrupted && video.readyState>=2)
        mapper?.refresh(video,now,videoClock.at(now,lab))
    })
    if(objects && !replay)verifier=labelVerifier(mirror)
    if(!objects)startDepth()
    fitCamera()
    if(lab && !replay){analysisLive=true;syncMap()}
    studio?.ready()
    let detect=createDetector(),trackBoxes=createBoxTracker()
    let reason='',lastReason=''
    record('Camera started')
    let firstFrame=true,resetTracking=false
    let batchStart=performance.now(),frames=0,work=0
    if(lab){
      $('#processing').hidden=false
      $('#processing').textContent='Measuring analysis speed…'
    }
    liveTaps.hidden=false
    showLiveSettings()
    let lastRatio=0,previous, stamp, updated=performance.now(), time=-1
    tapTimer=setInterval(()=>{
      if(id!==session)return
      if(interrupted || (replay && video.paused)){target=-1;resetTracking=true}
      signal(performance.now()-updated>350?-1:target,intensity,reason)
    },20)
    timer=setInterval(()=>{
      try{
        const now=performance.now()
        if(id!==session)return
        if(interrupted || (replay && video.paused)){phoneFrame=null;return}
        const ratio=video.videoWidth/video.videoHeight
        if(resetTracking || now-updated>500 || (lastRatio && Math.abs(ratio/lastRatio-1)>.025)){
          verifier?.reset()
          clearDots()
          phoneFrame=null
          overlay.clearRect(0,0,W,H)
          signal(-1,0)
          target=-1
          previous=null
          detect=createDetector()
          trackBoxes=createBoxTracker()
          resetTracking=false
        }
        if(video.currentTime===time || video.readyState<2){
          if(now-updated>3500)return stop('Camera stalled. Test stopped.')
          return
        }
        lastRatio=ratio
        updated=now;time=video.currentTime
        phoneFrame=null
        const timestamp=studio?.timestamp(now)
        const capture=videoClock?videoClock.at(now,lab):lab?null:now
        let points=[],boxes,decision
        if(objects){
          try{boxes=objectBoxes(model,mirror)}
          catch(error){return fallback('Object detection failed.',error)}
          if(performance.now()-now>500){
            studio?.error('Late detector result',Math.round(performance.now()-now)+' ms')
            if(++slowFrames>=3)return fallback('Object detection too slow.')
            target=-1
            $('#decision').textContent='Quiet · Late frame discarded'
            approachMeter.textContent='Approach 0%'
            $('#stats').textContent='Waiting for a fresh frame'
            updated=performance.now()
            status.textContent='Waiting for faster detection. Try Motion and outlines if this continues.'
            clearDots()
            overlay.clearRect(0,0,W,H)
            return
          }
          slowFrames=0
          decision=trackBoxes(boxes,now)
          verifier?.update(boxes,now)
        }else{
          ctx.setTransform(mirror?-1:1,0,0,1,mirror?W:0,0)
          ctx.drawImage(video,0,0,W,H)
          const rgba=ctx.getImageData(0,0,W,H).data
          const frame=new Uint8Array(W*H)
          for(let i=0;i<frame.length;i++)frame[i]=(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])/4
          boxes=contours(frame)
          if(depthReady && now>=nextDepth){
            depthReady=false
            watchdog=setTimeout(()=>{stopDepth();$('#depthState').textContent='Depth timed out. Motion and edges still active.'},15000)
            worker.postMessage(rgba,[rgba.buffer])
            nextDepth=now+700
          }
          if(previous){
            points=tracks(previous,frame)
            const seconds=(now-stamp)/1000
            decision=detect(previous,frame,points,boxes,seconds)
          }
          previous=frame;stamp=now
        }
        // Keep the map optional. Never wait on workers in the warning loop.
        if(!lab && mapper){
          // Object boxes are mirrored for display, the detector image is not.
          const aligned=objects && mirror?boxes.map(b=>({...b,x:W-b.x})):boxes
          mapper.note?.(timestamp)
          mapper.offer(objects?input:canvas,objects?aligned:[],video.videoWidth/video.videoHeight,'live',objects && mirror,now,capture)
        }
        if(lab){
          const elapsed=performance.now()-now
          studio.frame(objects,points,boxes,decision,elapsed,timestamp,now,capture)
          frames++
          work+=elapsed
          if(now-batchStart>=1000){
            studio.speed(1000*frames/(now-batchStart),work/frames)
            $('#processing').textContent=(objects?'Object boxes':'Motion')+' · '+(1000*frames/(now-batchStart)).toFixed(1)+
              ' fps analysed · '+Math.round(work/frames)+' ms/frame'
            frames=work=0
            batchStart=now
          }
        }
        if(decision){
          if(firstFrame){
            if(lab && !replay)pairTrace?.emit('analysis.firstFrame',{mode:mode.value,delayMs:Math.round(performance.now()-now)})
            cameraEvent('Tracking · '+mode.value+' · '+Math.round(performance.now()-now)+' ms')
            firstFrame=false
          }
          target=decision.zone
          intensity=decision.level
          reason=decision.reason
          signal(target,intensity,reason)
          if(id!==session)return
          const state=target>=0?'Growth on screen · '+tests[target].textContent:
            reason==='Too little detail'?'Few features to track':'Watching for growth'
          if(status.textContent!==state)status.textContent=state
          const message=target<0?'Quiet · '+reason:tests[target].textContent+' · '+reason
          $('#decision').textContent=message
          if(target<0 && reason!==lastReason)record(message)
          lastReason=reason
          draw(points,boxes,intensity,target,objects)
          if(lab && !replay){
            phoneFrame={at:now,dotCapture,dots,ratio:video.videoWidth/video.videoHeight,target,
              boxes:boxes.map(b=>[b.x,b.y,b.w,b.h,boxState(b,target)])}
          }
        }
      }catch(error){cameraEvent('Analysis error · '+error.name);trace('Camera analysis failed',{},error);stop('Camera analysis failed. Test stopped.')}
    },150)
  }catch(error){
    if(id!==session)return
    if(lab && cameraActive && !replay)pairTrace?.error(stage,error)
    trace('Startup failed',{stage,state:audio?.state},error)
    if(cameraActive)cameraEvent(stage+' · '+error.name)
    if(stage==='replay')return stop('Unable to play clip. Choose a supported video.')
    if(stage==='audio')return stop(error.name==='NotAllowedError'?
      'Audio blocked. Check site sound settings and try Play test taps.':'Audio unavailable. Check Audio diagnostics.')
    if(stage==='output'){
      sink=selectedLabel=''
      resetCheck()
      refreshDevices()
      return stop('Selected output unavailable. Check headphones before restarting.')
    }
    const reasons={
      NotAllowedError:'Camera permission denied. Allow camera access in site settings and try again.',
      NotFoundError:'No matching camera. Connect a camera or select Default camera / webcam.',
      OverconstrainedError:'Selected camera unavailable. Try Default camera / webcam.',
      NotReadableError:'Camera unavailable. Close other camera apps and retry.'
    }
    stop(reasons[error.name] || 'Camera failed to start. Select another camera and retry.')
  }
}
tests.forEach((button,i)=>button.onclick=()=>start(i))
$('#camera').onclick=()=>start(-1)
$('#stop').onclick=()=>stop()
// Switching to Point map can hide this tab. Allow a short window for the
// visible viewer to identify itself, then stop if it goes away or is hidden.
let hiddenCheck,closeHiddenLink
function checkHidden(){
  if(!document.hidden)return
  if(!sender && !replaying && (cameraActive || sharedPreview) && mapper?.watching()){
    hiddenCheck=setTimeout(checkHidden,1000)
    return
  }
  stop('Page hidden. Test stopped.')
  closeHiddenLink?.()
}
document.onvisibilitychange=()=>{
  clearTimeout(hiddenCheck)
  if(!document.hidden)return
  if(!sender && !replaying && (cameraActive || sharedPreview))
    hiddenCheck=setTimeout(checkHidden,2200)
  else checkHidden()
}
window.onpagehide=()=>stop()

const source=$('#source'), output=$('#output'), confirmAudio=$('#confirm')
const devices=navigator.mediaDevices
let cameraActive=false, sink='', selectedLabel='', generation=0
const heard=new Set()
function resetCheck(){
  heard.clear()
  $('#heard').textContent='Listening check pending'
  confirmAudio.disabled=true
}
confirmAudio.onclick=()=>{
  stop()
  $('#heard').textContent='Stereo confirmed by you at '+new Date().toLocaleTimeString()
  confirmAudio.disabled=true
}
async function refreshDevices(){
  if(params.has('review'))return
  const request=++generation
  let list=[]
  try{
    list=await devices.enumerateDevices()
    trace('Device list',{outputs:list.filter(d=>d.kind==='audiooutput').length})
  }catch(error){trace('Cannot list devices',{},error)}
  if(request!==generation)return
  const previous=source.value
  while(source.options.length>3)source.remove(3)
  for(const d of list.filter(d=>d.kind==='videoinput' && d.deviceId)){
    source.add(new Option(d.label || 'Camera '+(source.options.length-2),'id:'+d.deviceId))
  }
  source.value=previous
  if(!source.value)source.value='default'
  const route=list.find(d=>d.kind==='audiooutput' && d.deviceId===(sink||'default'))
  const label=route?.label || selectedLabel
  output.textContent=label ? (sink?'Selected output · ':'System default · ')+label :
    'System audio · Device name unavailable. Check Bluetooth settings and run the listening test.'
}
if(devices?.selectAudioOutput && window.AudioContext?.prototype.setSinkId){
  $('#choose').hidden=false
  $('#choose').onclick=async()=>{
    stop()
    resetCheck()
    try{
      const device=await devices.selectAudioOutput()
      trace('Audio output selected')
      sink=device.deviceId
      selectedLabel=device.label
      await refreshDevices()
    }catch(error){
      trace('Output selection failed',{},error)
      output.textContent='Output selection cancelled or unavailable. Check system settings.'
    }
  }
}
devices?.addEventListener?.('devicechange',()=>{
  trace('Device change detected')
  window.stopTapFile()
  if(audio)stop('Devices changed. Restart and check audio.')
  sink=selectedLabel=''
  resetCheck()
  refreshDevices()
})
source.onchange=()=>{if(cameraActive)start(-1)}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)resetCheck()
  else refreshDevices()
})
refreshDevices()
status.textContent='Ready for testing'

// Only transient image coordinates travel back to the verified phone.
const dotColours=['#ffffff','#ff9458','#68bdff','#50ffaf','#ff9458','#68bdff']
function paintDots(g,dots,ratio){
  if(!Array.isArray(dots) || dots.length>300 || !Number.isFinite(ratio) || ratio<=0)return
  // Cancel the stretch from the fixed analysis grid to the video rectangle.
  const aspect=Math.sqrt(W/(H*ratio))
  for(const row of dots){
    if(!Array.isArray(row) || row.length!==3 || !row.every(Number.isInteger))continue
    const [x,y,type]=row
    if(x<0 || y<0 || x>=W || y>=H || type<0 || type>=dotColours.length)continue
    g.beginPath()
    const radius=type>=3?1.05:.82
    g.ellipse(x,y,radius*aspect,radius/aspect,0,0,2*Math.PI)
    g.fillStyle=dotColours[type]
    g.fill()
    g.strokeStyle=type>3?'#50ffaf':'#061b25'
    g.lineWidth=type>3?.48:.32
    g.stroke()
  }
}
const dotCanvas=$('#pointOverlay').getContext('2d')
dotCanvas.scale(4,4)
let dotExpiry,dotAxes,dotCapture,dots=[]
function clearDots(){
  clearTimeout(dotExpiry)
  dots=[]
  dotAxes=dotCapture=null
  liveModel=null
  if(phoneFrame){phoneFrame.dots=[];phoneFrame.dotCapture=null}
  dotCanvas.clearRect(0,0,W,H)
  $('#pointStatus').textContent=''
}
const tierColour={2:'#7eb6ff',3:'#3dff9a',4:'#ffd15c',5:'#ff6ad5'}
let liveModel=null
function paintModel(target,model){
  if(!model)return
  target.save()
  target.lineJoin='round'
  for(const shape of model.shapes||[]){
    target.beginPath()
    shape.points.forEach((mark,index)=>{
      const x=mark.x*W,y=mark.y*H
      if(index)target.lineTo(x,y)
      else target.moveTo(x,y)
    })
    target.closePath()
    target.globalAlpha=.22
    target.fillStyle=tierColour[shape.tier]||'#7eb6ff'
    target.fill()
  }
  target.globalAlpha=1
  target.lineWidth=1.2
  for(const edge of model.lines||[]){
    target.strokeStyle=tierColour[edge.tier]||'#7eb6ff'
    target.beginPath()
    target.moveTo(edge.a.x*W,edge.a.y*H)
    target.lineTo(edge.b.x*W,edge.b.y*H)
    target.stroke()
  }
  target.font='bold 5px monospace'
  for(const mark of model.points||[]){
    if(!mark.structure || mark.structure<2)continue
    target.fillStyle=tierColour[mark.structure]
    target.fillText(String(mark.structure),mark.x*W+3,mark.y*H-3)
  }
  target.restore()
}
function paintPoints(){
  dotCanvas.clearRect(0,0,W,H)
  if(!$('#showPoints').checked || !$('#show').checked || !analysisLive || replaying)return
  if(dots.length)paintDots(dotCanvas,dots,video.videoWidth/video.videoHeight)
  paintModel(dotCanvas,liveModel)
}
function showDots(marks,state,model,start,axes,conflict,capture){
  clearTimeout(dotExpiry)
  const remaining=200-(performance.now()-start)
  if(remaining<=0 || (!lab && locationAPI?.turned(axes,sensorSample()?.attitude))){
    clearDots()
    $('#pointStatus').textContent='View changed · waiting for a fresh image.'
    return
  }
  dots=marks
  dotCapture=capture
  if(phoneFrame){phoneFrame.dots=dots;phoneFrame.dotCapture=dotCapture}
  liveModel=model
  dotAxes=axes??(!lab?sensorSample()?.attitude:null)
  paintPoints()
  const matched=marks.filter(m=>m[2]>=3).length
  const lines=liveModel?.lines.length||0
  const message=conflict?'Turn disagrees with image · map frozen':
    state==='lost'?'Tracking lost · return to a familiar view':
    matched?matched+' recent map matches'+(lines?' · '+lines+(lines===1?' line':' lines'):''):
    'Looking for matching features'
  $('#pointStatus').textContent=message+' · '+(axes?'Rotation aligned':'Visual only')
  dotExpiry=setTimeout(()=>{
    clearDots()
    $('#pointStatus').textContent='Waiting for a fresh image.'
  },remaining)
}
$('#showCandidates').onchange=$('#showPoints').onchange=$('#show').onchange=()=>{clearDots()}

const overlay=$('#overlay').getContext('2d')
overlay.scale(4,4)
const legend=$('#stats').textContent
const [leftMeter,approachMeter,rightMeter]=$('#meters').children
let tapReset
function peakPercent(side,level){
  return Math.round(tapCue(level,side).perEar*volume.value*(strong.checked?2:1))
}
function meters(side,level){
  // Digital peak per channel before system volume and Bluetooth.
  const amplitude=peakPercent(side,level)
  leftMeter.textContent='Left '+(side===0||side===1?amplitude:0)+'%'
  rightMeter.textContent='Right '+(side===2||side===1?amplitude:0)+'%'
}
const heat=document.createElement('canvas')
heat.width=W;heat.height=H
const heatCtx=heat.getContext('2d')
let worker,depthReady=false,nextDepth=0,heatTime=0,watchdog
function stopDepth(){
  worker?.terminate()
  worker=null
  clearTimeout(watchdog)
  depthReady=false;nextDepth=0;heatTime=0
  $('#depthState').textContent=$('#ai').checked?'Start the camera to load depth.':'Depth off'
}
function startDepth(){
  stopDepth()
  if(!$('#ai').checked || (!video.srcObject && !replaying))return
  function fail(){
    stopDepth()
    $('#depthState').textContent='Depth unavailable. Motion and edges still active.'
  }
  try{
    worker=new Worker(new URL('./motion.js?v=42',import.meta.url),{type:'module'})
    $('#depthState').textContent='Loading depth model and runtime…'
    watchdog=setTimeout(fail,90000)
    worker.onerror=fail
    worker.onmessage=({data})=>{
      clearTimeout(watchdog)
      if(data==='error')return fail()
      depthReady=true
      if(data==='ready'){
        $('#depthState').textContent='Depth loaded. Analysing the first frame…'
        return
      }
      const sorted=data.values.slice().sort()
      const low=sorted[Math.floor(sorted.length*.05)],high=sorted[Math.floor(sorted.length*.95)]
      if(!Number.isFinite(high-low)||high-low<.001){
        heatTime=0
        $('#depthState').textContent='No clear depth contrast'
        return
      }
      const image=heatCtx.createImageData(W,H)
      for(let i=0;i<data.values.length;i++){
        const t=Math.min(1,Math.max(0,(data.values[i]-low)/(high-low)))
        image.data.set([255*t,90+70*t,255*(1-t),115],4*i)
      }
      heatCtx.putImageData(image,0,0)
      heatTime=performance.now()
      $('#depthState').textContent='Relative depth active · '+data.ms+' ms per estimate'
    }
    worker.postMessage('init')
  }catch{fail()}
}
$('#ai').onchange=startDepth
const boxColours={new:'#ffffff',still:'#47ed94',moving:'#ffda33',approach:'#ff4049'}
function draw(points,boxes,peak,target,objects){
  overlay.clearRect(0,0,W,H)
  approachMeter.textContent='Approach '+Math.round(peak*100)+'%'
  $('#stats').textContent=objects?boxes.length+(boxes.length===1?' object box · ':' object boxes · ')+boxes.filter(b=>b.rate>0).length+' growing':points.length+' tracked points · '+boxes.length+' outlines'
  if(heatTime && performance.now()-heatTime<1600)overlay.drawImage(heat,0,0)
  if(!$('#show').checked)return
  overlay.fillStyle='#74ffbd'
  for(const p of points)overlay.fillRect(p.x+p.dx-.6,p.y+p.dy-.6,1.2,1.2)
  overlay.strokeStyle='#97eaff'
  overlay.lineWidth=.45
  overlay.setLineDash([2,2])
  overlay.strokeRect(W/3,0,W/3,H)
  overlay.setLineDash([])
  if(target>=0 && !objects){
    overlay.strokeStyle='#ff5961'
    overlay.lineWidth=1.1
    overlay.strokeRect(target*W/3+1,1,W/3-2,H-2)
  }
  for(const b of boxes){
    const left=b.x-b.w/2,top=b.y-b.h/2
    const state=boxState(b,target)
    overlay.strokeStyle=boxColours[state]
    overlay.lineWidth=state==='approach'?1.6:.8
    overlay.strokeRect(left,top,b.w,b.h)
    if(objects){
      if((lab && replaying) || b.named){
        overlay.font='bold 5px monospace'
        overlay.fillStyle='black'
        overlay.fillText(b.kind+'?',left+1,top+6)
        overlay.fillStyle=overlay.strokeStyle
        overlay.fillText(b.kind+'?',left+.6,top+5.6)
      }
      continue
    }
    overlay.font='bold 5px monospace'
    overlay.fillStyle='black'
    overlay.fillText('#'+b.id,left+1,top+6)
    overlay.fillStyle=overlay.strokeStyle
    overlay.fillText('#'+b.id,left+.6,top+5.6)
    if(Math.hypot(b.dx,b.dy)>=1){
      overlay.save()
      overlay.translate(b.x,b.y)
      overlay.rotate(Math.atan2(b.dy,b.dx))
      overlay.strokeStyle='#46baff'
      overlay.beginPath()
      overlay.moveTo(0,0);overlay.lineTo(7,0)
      overlay.moveTo(4,-2);overlay.lineTo(7,0);overlay.lineTo(4,2)
      overlay.stroke()
      overlay.restore()
    }
  }
}

function record(message){
  const list=$('#events'),item=document.createElement('li')
  item.textContent=new Date().toISOString().slice(11,23)+' · '+message
  list.prepend(item)
  if(list.children.length>100)list.lastChild.remove()
}
$('#clear').onclick=()=>$('#events').replaceChildren()


// Compare the loaded modules with this page, then check the live HTML.
// Leave any camera session running until the user chooses to reload.
const appBuild=42
async function checkBuild(){
  const version=$('#version')
  if(String(appBuild)!==document.documentElement.dataset.build || appBuild!==motionBuild){
    version.textContent='Versions differ · Reload required'
    return
  }
  const label='Build '+appBuild+' · '
  version.textContent=label+'Checking…'
  try{
    const response=await fetch('./index.html',{cache:'no-store'})
    if(!response.ok)throw Error('Version unavailable')
    const html=await response.text()
    const latest=html.match(/<html[^>]* data-build="(\d+)"/i)?.[1]
    if(!latest)throw Error('Missing version')
    version.textContent=label+(latest===String(appBuild)?'Current':'Build '+latest+' available')
  }catch{
    version.textContent=label+'Update check unavailable'
  }
}
if(!params.has('review') && !document.querySelector('main').hidden){
  window.addEventListener('pageshow',checkBuild)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkBuild()})
}

function download(blob,name){
  const anchor=document.createElement('a')
  anchor.href=URL.createObjectURL(blob)
  anchor.download=name
  anchor.click()
  setTimeout(()=>URL.revokeObjectURL(anchor.href),60000)
}
// Optional map code must never block the camera, tapping or review routes.
let rooms
if(!sender && !params.has('project') && !params.has('review')){
  import('./lab-map.js?v=42').then(({createLabMap})=>{
    mapper=createLabMap({mapFix,showDots,clearDots,attitude:attitudeForFrame,photoBoxes:async image=>detectObjects(await loadModel(),image),download})
    syncMap()
  }).catch(()=>{$('#sceneLink').textContent='Live map unavailable'})
  import('./room-map.js?v=42').then(({createRoomMap})=>{
    rooms=createRoomMap({download,video,W,H,floorProjection,lab,
      live:()=>cameraActive && !replaying,stop})
    for(const link of [$('#mapLink'),$('#surveyLink')]){
      link.onclick=()=>{$('#roomMap').open=true}
    }
    $('#surveyLink').hidden=lab
    if(location.hash==="#roomMap"){
      $("#roomMap").open=true
      $("#roomMap").scrollIntoView()
    }
  }).catch(()=>{
    $('#mapStorage').textContent='Map unavailable. Check that all Build 42 files are installed.'
    $('#roomMap').hidden=false
    $('#newRoom').hidden=$('#lookup').hidden=true
  })
}

// The two-device experiment shares the original installer and analysis pipeline.
if(params.has('review')){
  openSharedReview()
}else if((sender || lab) && !params.has('project')){
  setupLink()
  if(lab)studio=createStudio()
}
// The phone only draws the laptop's results over its local rear camera preview.
function phoneDisplay(preview){
  const panel=$('#phoneMonitor'),message=$('#phoneStatus')
  const ctx=$('#phoneOverlay').getContext('2d')
  const lanes=[...$('#phoneZones').children]
  const states=['','new','still','moving','approach']
  const labels=['—','New','Still','Moving','Approach']
  let expiry,pointExpiry,removePoints,phoneAxes
  ctx.scale(4,4)
  function showZones(values){
    lanes.forEach((lane,i)=>{
      if(lane.dataset.state===states[values[i]])return
      lane.dataset.state=states[values[i]]
      lane.querySelector('span').textContent=labels[values[i]]
    })
  }
  clearPhoneDots=axes=>{
    if(!phoneAxes || locationAPI?.turned(phoneAxes,axes))removePoints?.()
  }
  function clear(text){
    clearTimeout(pointExpiry)
    removePoints=null
    clearTimeout(expiry)
    ctx.clearRect(0,0,W,H)
    showZones([0,0,0])
    if(message.textContent!==text)message.textContent=text
  }
  function fit(){
    if(!preview.videoWidth || !preview.videoHeight)return
    panel.style.setProperty('--phone-width',(60*preview.videoWidth/preview.videoHeight)+'vh')
    clear($('#pair').classList.contains('sharing')?'Waiting for laptop tracking…':
      'Preview only. Confirm sharing to see laptop tracking.')
  }
  preview.addEventListener('resize',fit)
  function draw({boxes,target,ratio,dots},lifetime,pointAge){
    if(!preview.videoHeight || !Number.isFinite(ratio) || Math.abs(preview.videoWidth/preview.videoHeight-ratio)>.04 ||
       !Array.isArray(boxes) || boxes.length>24 || ![-1,0,1,2].includes(target))return
    clearTimeout(expiry)
    expiry=setTimeout(()=>clear('Tracking delayed · Waiting for a fresh frame.'),lifetime)
    ctx.clearRect(0,0,W,H)
    // Expire dots separately. Keep the decision and box overlay on its
    // original schedule and do not resurrect it after disconnect.
    clearTimeout(pointExpiry)
    removePoints=null
    if(dots?.length && pointAge>=0 && pointAge<200){
      phoneAxes=sensors?.at(performance.now()-pointAge)
      if(!locationAPI?.turned(phoneAxes,sensorSample()?.attitude)){
        paintDots(ctx,dots,ratio)
        const end=performance.now()+lifetime
        removePoints=()=>{
          const remaining=end-performance.now()
          if(remaining>0)draw({boxes,target,ratio},remaining)
          else clear('Waiting for a fresh frame.')
        }
        pointExpiry=setTimeout(removePoints,200-pointAge)
      }
    }
    const levels=[0,0,0]
    ctx.strokeStyle='#ffffffcc'
    ctx.setLineDash([2,2])
    ctx.lineWidth=.65
    ctx.strokeRect(W/3,0,W/3,H)
    ctx.setLineDash([])
    if(target>=0){
      levels[target]=4
      ctx.strokeStyle=boxColours.approach
      ctx.lineWidth=1.4
      ctx.strokeRect(target*W/3+1,1,W/3-2,H-2)
    }
    for(const box of boxes){
      if(!Array.isArray(box) || box.length!==5 || !box.slice(0,4).every(Number.isFinite))continue
      const [x,y,w,h,state]=box
      const level=states.indexOf(state)
      if(level<1 || w<=0 || h<=0)continue
      const zone=Math.min(2,Math.max(0,Math.floor(x*3/W)))
      levels[zone]=Math.max(levels[zone],level)
      ctx.strokeStyle=boxColours[state]
      ctx.lineWidth=level===4?1.8:1
      ctx.strokeRect(x-w/2,y-h/2,w,h)
    }
    showZones(levels)
    if(message.textContent!=='Live laptop tracking')message.textContent='Live laptop tracking'
  }
  return {clear,draw,
    show(){panel.hidden=false;clear('Preview only. Confirm sharing to see laptop tracking.')},
    hide(){clear('');panel.hidden=true;$('#pair').classList.remove('sharing')}
  }
}

// The laptop owns the recorder. Only its replies can enable controls or show a timer.
function phoneRecorder(){
  const panel=$('#phoneRecorder'),start=$('#phoneStart'),stop=$('#phoneStop')
  const status=$('#phoneRecState'),clock=$('#phoneClock')
  const messages={
    idle:'Analysis paused. Resume on the laptop.',
    ready:'Ready · Up to 3 minutes on the laptop.',
    recording:'● Recording on laptop',
    finishing:'Finishing on laptop…',
    saved:'Clip ready on laptop. Choose Save review ZIP or save to Admin, then Clear clip to record again.',
    occupied:'Clear the current clip on the laptop to record.',
    unsupported:'This laptop browser cannot record.',
    failed:'Recording failed. Check the laptop and retry.',
    busy:'Laptop busy. Please wait.',
    offline:'Recording status unknown. Check the laptop.',
    outdated:'Update both devices to control recording.',
    connecting:'Waiting for laptop…',
    start:'Asking laptop to start…',
    stop:'Asking laptop to stop…'
  }
  const impact=$('#phoneImpact')
  let latest,pending,serial=0,timer,received=0,rtt=0,markers=[],markerID=0,shownAt=null
  impactTarget($('#phoneFrame'),point=>{
    if(!latest || !['recording','ready','saved','occupied','failed'].includes(latest.state)){
      impact.textContent='Marker unavailable. Check live analysis on the laptop.'
      return
    }
    if(markers.length>=8){impact.textContent='Waiting for previous markers.';return}
    // Estimate laptop capture time from its last reply without trusting the phone wall clock.
    const sent=latest.issued+rtt/2+performance.now()-received
    markers.push({id:++markerID,revision:latest.revision,sent,point,shownAt,rtt})
    impact.textContent='Sending impact marker…'
  })
  function display(state,time=''){
    start.disabled=state!=='ready' && state!=='failed'
    stop.disabled=state!=='recording'
    panel.classList.toggle('recording',state==='recording')
    if(status.textContent!==messages[state])status.textContent=messages[state]
    clock.textContent=state==='recording'?time:''
  }
  function reset(state){
    clearTimeout(timer)
    latest=pending=null
    if(markers.length)impact.textContent='Impact not confirmed. Check the laptop.'
    if(!state)impact.textContent=''
    markers=[]
    shownAt=null
    panel.hidden=!state
    display(state||'offline')
  }
  function ask(action){
    if(!latest || pending)return
    pending={action,id:++serial,revision:latest.revision,issued:latest.issued}
    display(action)
  }
  start.onclick=()=>ask('start')
  stop.onclick=()=>ask('stop')
  return {
    reset,
    command:()=>pending,
    markers:()=>markers,
    shown:value=>{shownAt=value},
    update(snapshot,roundTrip){
      if(!snapshot || !Number.isFinite(snapshot.issued))return reset('outdated')
      clearTimeout(timer)
      timer=setTimeout(()=>reset('offline'),1800)
      received=performance.now()
      rtt=roundTrip
      if(snapshot.markerAck && markers.length && snapshot.markerAck>=markers[0].id){
        markers=markers.filter(m=>m.id>snapshot.markerAck)
        impact.textContent=snapshot.marked||'Marker missed. Check the laptop.'
      }else if(!markers.length && latest?.revision!==snapshot.revision){
        impact.textContent=snapshot.state==='recording'?'Tap the video to mark an impact.':
          snapshot.state==='ready'?'Start recording to save video with markers.':''
      }
      latest=snapshot
      if(pending && snapshot.ack<pending.id)return
      pending=null
      display(snapshot.state,snapshot.time)
    }
  }
}

function setupLink(){
  const pair=$('#pairButton'),leave=$('#unlink'),join=$('#joinCode'),quality=$('#quality')
  const state=$('#linkState'),code=$('#pairCode'),verify=$('#verify'),share=$('#sendVideo')
  const preview=document.createElement('video'),stats=$('#transport'),analyse=$('#labStart')
  preview.muted=true
  preview.playsInline=true
  preview.id='preview'
  preview.hidden=true
  if(sender)$('#phoneFrame').prepend(preview)
  else $('#previewSlot').append(preview)
  const monitorUI=sender?phoneDisplay(preview):null
  const controls=sender?phoneRecorder():null
  $('#pair').hidden=false
  $('#hostSetup').hidden=!lab
  $('#phoneSetup').hidden=!sender
  $('#localInfo').hidden=true
  $('#workbench').hidden=sender
  $('#links').children[lab?1:2].setAttribute('aria-current','page')
  document.title=(lab?'Laptop lab':'Phone camera')+' · Sight by Sound'
  if(lab){
    $('#aim').textContent='Aim the phone’s rear camera at the test area. Stop pauses analysis. Disconnect ends sharing.'
    $('#privacy').textContent='Sharing video starts mapping on this laptop automatically. Keep the phone and either this page or Point map visible.'
    source.hidden=$('label[for=source]').hidden=true
    $('#camera').textContent='Analyse phone'
    $('#camera').disabled=true
  }
  const action=lab?'Create code':'Pair camera'
  pair.textContent=action
  const findRoute=$('#findRoute')
  const noRoute='No direct video path. Use the same Wi-Fi, avoid guest networks and allow local network access. Try a fresh code.'
  let current=null,library
  function loadPeer(){
    if(!library)library=new Promise((resolve,reject)=>{
      const script=document.createElement('script')
      script.src='./assets/peerjs-1-5-5.js?v=42'
      script.integrity='sha384-s8kOP7fbSCH9X2zkoDXIeOjkPeBDaLGYf5hccNbdZ9F48NNyPLl+UhmvhzY/suG8'
      script.onload=()=>typeof window.Peer==='function'?resolve():script.onerror()
      script.onerror=()=>{library=null;script.remove();reject(new Error('Pairing library unavailable'))}
      document.head.append(script)
    })
    return library
  }
  function disconnect(message,reason="disconnected"){
    const link=current
    if(!link)return
    current=null
    endLocation()
    link.log?.emit('connection.closing',{visible:!document.hidden,online:navigator.onLine,state:link.call?.peerConnection?.connectionState})
    link.log?.finish(reason)
    pairTrace=null
    if(sender)$('#phoneSetup').append($('#placeOption'))
    $('#pair').classList.remove('connecting','sharing')
    $('#pairLogging').disabled=false
    clearInterval(link.meter)
    clearInterval(link.poll)
    clearTimeout(link.connectTimer)
    link.tracking?.close()
    controls?.reset()
    monitorUI?.hide()
    if(link.callback!=null)preview.cancelVideoFrameCallback?.(link.callback)
    clearTimeout(link.deadline)
    primedAudio?.close().catch(()=>{})
    primedAudio=null
    remoteStream=null
    sharedPreview=null
    syncMap()
    if(lab && cameraActive && !replaying){
      studio.error('Link closed',message)
      stop('Phone disconnected. Analysis stopped.')
    }
    studio?.network(null)
    link.outgoing?.stop()
    link.local?.getTracks().forEach(t=>t.stop())
    link.call?.close()
    link.peer?.destroy()
    preview.srcObject=null
    preview.hidden=verify.hidden=share.hidden=code.hidden=leave.hidden=stats.hidden=analyse.hidden=true
    if(lab)$('#camera').disabled=true
    findRoute.disabled=quality.disabled=join.disabled=pair.hidden=false
    code.textContent=$('#matchCode').textContent=join.value=''
    state.textContent=message
  }
  leave.onclick=()=>disconnect('Disconnected. Create a new code to reconnect.','user')
  window.addEventListener('pagehide',()=>disconnect('Disconnected.','page-exit'))
  closeHiddenLink=()=>disconnect('Page hidden. Pair again to resume.','page-hidden')
  function startShared(link){
    if(current!==link || !link.shared || !remoteStream?.active || link.started)return
    link.started=true
    link.log?.emit('analysis.start',{mode:mode.value})
    sharedPreview=preview
    syncMap()
    state.textContent='Video shared · Mapping and warning taps start automatically.'
    verify.hidden=true
    if(!replaying && !cameraActive)start(-1)
    studio.sync()
  }
  analyse.onclick=()=>{
    state.textContent='Direct connection · Disconnect here to end video sharing.'
    verify.hidden=true
    start(-1)
    $('#desk').scrollIntoView({block:'start'})
  }
  function deadline(link,ms,message,stage){
    link.log?.emit("waiting",{stage,delayMs:ms})
    clearTimeout(link.deadline)
    link.deadline=setTimeout(()=>{if(current===link)disconnect(message,stage+'-timeout')},ms)
  }
  // Compare the two negotiated DTLS identities before enabling camera pixels.
  async function showDigits(link,pc){
    const fingerprints=[pc.localDescription,pc.remoteDescription].map(d=>
      d.sdp.match(/^a=fingerprint:sha-256 ([0-9a-f:]+)/im)[1].toUpperCase()).sort()
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprints.join('|')))
    if(current!==link)return
    link.log?.emit('verification.shown')
    const digits=new DataView(hash).getUint32(0)%1000000
    $('#matchCode').textContent=String(digits).padStart(6,'0')
    verify.hidden=false
    share.hidden=!sender
    state.textContent=lab?'Confirm the digits on your phone. Sharing starts mapping and warning taps.':
      'Preview only. Check the digits before sharing.'
    if(lab){
      analyse.hidden=true
      studio.sync()
      clearTimeout(link.deadline)
    }else deadline(link,300000,'Confirmation expired. Pair again.','verification')
    link.meter=setInterval(async()=>{
      try{
        const report=await pc.getStats()
        if(current!==link)return
        let fps,ms,dropped
        for(const r of report.values()){
          if(r.type==='candidate-pair' && r.state==='succeeded' && r.nominated && r.currentRoundTripTime!=null)
            ms=Math.round(r.currentRoundTripTime*1000)
          if(r.type===(lab?'inbound-rtp':'outbound-rtp') && r.kind==='video'){
            fps=r.framesPerSecond
            dropped=r.framesDropped
          }
        }
        link.log?.stats(report)
        studio?.network({fps,rttMs:ms,framesDropped:dropped,width:preview.videoWidth,height:preview.videoHeight,
          previewDelayMs:performance.now()-link.sampled<1500?link.age:null})
        stats.hidden=false
        stats.textContent=[preview.videoWidth?preview.videoWidth+' × '+preview.videoHeight:'',
          fps!=null?fps+' fps '+(lab?'received':'sent'):'',
          ms!=null?ms+' ms network round trip':'',
          dropped!=null?dropped+' dropped':'',
          link.age!=null && performance.now()-link.sampled<1500?link.age+' ms estimated preview delay':''].filter(Boolean).join(' · ')
      }catch{} // Transport metrics are optional in some browsers.
    },1000)
  }
  share.onclick=()=>{
    if(!current?.outgoing || current.call.peerConnection?.connectionState!=='connected')return
    clearTimeout(current.deadline)
    current.outgoing.enabled=true
    state.after($('#placeOption'))
    startLocation()
    current.log?.emit('sharing.confirmed',{enabled:current.outgoing.enabled})
    verify.hidden=share.hidden=true
    state.textContent='Sharing rear camera · Keep this page visible.'
    $('#pair').classList.add('sharing')
    controls.reset('connecting')
    monitorUI.clear('Connecting to laptop tracking…')
    $('#pair').scrollIntoView({block:'start'})
    const link=current
    const unavailable=()=>{
      link.log?.emit('tracking.unavailable')
      controls.reset('offline')
      monitorUI.clear('Tracking link unavailable. Reload both pages and pair again.')
    }
    link.connectTimer=setTimeout(unavailable,10000)
    try{
      attachTracking(link,link.peer.connect(link.call.peer,{label:'tracking-v1',serialization:'json'}))
    }catch{unavailable()}
  }
  function attachTracking(link,channel){
    link.tracking=channel
    link.log?.emit('tracking.created')
    link.log?.watch(channel.peerConnection,'tracking')
    const active=()=>current===link && link.tracking===channel
    function closed(){
      if(!active())return
      link.log?.emit('tracking.closed')
      endLocation()
      link.tracking=null
      clearInterval(link.poll)
      clearTimeout(link.connectTimer)
      controls?.reset('offline')
      monitorUI?.clear('Tracking link unavailable. Reload both pages and pair again.')
    }
    channel.on('close',closed)
    channel.on('error',e=>{link.log?.error('tracking',e);closed()})
    channel.on('open',()=>{
      if(!active())return channel.close()
      link.log?.emit('tracking.open')
      // Only return tracking to the peer verified on the video call.
      const identity=pc=>pc?.remoteDescription?.sdp.match(/^a=fingerprint:sha-256 ([0-9a-f:]+)/im)?.[1].toUpperCase()
      const peer=identity(link.call.peerConnection)
      link.log?.emit('tracking.identity',{verified:!!peer && peer===identity(channel.peerConnection)})
      if(!peer || peer!==identity(channel.peerConnection)){
        closed()
        return channel.close()
      }
      clearTimeout(link.connectTimer)
      function send(packet){
        if(!channel.open || channel.bufferSize || channel.dataChannel?.bufferedAmount)return
        try{channel.send(packet)}catch{closed()}
      }
      const clock=lab?locationAPI?.peerClock():null
      if(lab){
        // The phone opens this verified return link only after Share video.
        link.log?.emit('tracking.verified')
        link.shared=true
        startLocation()
        startShared(link)
        // Polls may be repeated or arrive out of order. Apply each command at most once.
        let ack=0,markerAck=0,marked
        channel.on('data',request=>{
          if(!active() || !Number.isFinite(request?.time))return
          if(request.time>(link.lastFixTime??-1)){
            link.lastFixTime=request.time
            const fix=locationAPI?.readFix(request.mapFix)
            const status=locationAPI?.readStatus(request.mapStatus)
            const attitude=status?.tilt==='ready'?locationAPI?.readAttitude(request.attitude):null
            const received=performance.now()
            const sent=clock?.align(request.poseEcho,request.time,received)
            const samples=attitude?locationAPI.readTurns(request.turns,sent):[]
            remoteSensors={attitude,fix:status==='off'?null:fix,status,received,samples}
          }
          if(Array.isArray(request.markers)){
            for(const m of request.markers.slice(0,8)){
              if(!Number.isSafeInteger(m?.id) || m.id<=markerAck)continue
              markerAck=m.id
              marked=studio.mark(m)
            }
          }
          const cmd=request.command
          if(Number.isSafeInteger(cmd?.id) && cmd.id>ack){
            ack=cmd.id
            studio.command(cmd)
          }
          const recording={...studio.recording(),ack,markerAck,marked}
          const frame=phoneFrame
          if(!frame || !cameraActive || replaying || video.srcObject?.getVideoTracks()[0]?.muted){
            send({time:request.time,recording,waiting:true,posePing:clock?.ping(performance.now())})
            return
          }
          const {at,dotCapture,dots,...tracking}=frame
          const now=performance.now()
          const age=dotCapture==null?Infinity:now-dotCapture
          send({...tracking,time:request.time,recording,shownAt:at,age:now-at,posePing:clock?.ping(now),
            ...(age>=0 && age<200?{dots,dotAge:age}:{})})
        })
      }else{
        let last=-1,poseEcho
        channel.on('data',packet=>{
          if(!active() || !Number.isFinite(packet?.time) || packet.time<=last)return
          const elapsed=performance.now()-packet.time
          if(!link.firstReply){link.firstReply=true;link.log?.emit('tracking.firstReply',{roundTripMs:Math.round(elapsed)})}
          if(elapsed<0 || elapsed>600)return
          last=packet.time
          poseEcho=Number.isFinite(packet.posePing)?[packet.posePing,performance.now()]:undefined
          controls.update(packet.recording,elapsed)
          controls.shown(null)
          if(packet.waiting)return monitorUI.clear('Waiting for live laptop analysis.')
          // The phone clock measures the round trip. No clock synchronisation needed.
          const age=packet.age+elapsed
          if(Number.isFinite(age) && age>=0 && age<600){
            if(!link.firstOverlay){link.firstOverlay=true;link.log?.emit('tracking.firstOverlay',{delayMs:Math.round(age)})}
            const pointAge=Number.isFinite(packet.dotAge) && packet.dotAge>=0?packet.dotAge+elapsed:Infinity
            monitorUI.draw(packet,600-age,pointAge)
            controls.shown(packet.shownAt)
          }
        })
        const poll=()=>{
          if(!active())return
          const sample=sensorSample()
          const time=performance.now()
          send({time,poseEcho,turns:sample?.attitude?sensors?.recent(time):undefined,command:controls.command(),markers:controls.markers(),
            mapStatus:sample?.status,attitude:sample?.attitude,...(sample?.fix?{mapFix:sample.fix}:{})})
        }
        link.poll=setInterval(poll,150)
        monitorUI.clear('Waiting for laptop tracking…')
        poll()
      }
    })
  }
  function monitor(link,call){
    link.call=call
    const pc=call.peerConnection
    link.log?.watch(pc,'video')
    const end=()=>{if(current===link)disconnect(link.connected?'Connection ended. Pair again.':noRoute,
      link.connected?'link-ended':'direct-failed')}
    call.on('close',end)
    call.on('error',error=>{link.log?.error('call',error);end()})
    call.on('stream',stream=>{
      if(current!==link || !lab || remoteStream)return
      if(stream.getAudioTracks().length || stream.getVideoTracks().length!==1)return end()
      link.log?.track(stream.getVideoTracks()[0],'received')
      remoteStream=stream
      preview.srcObject=stream
      preview.hidden=false
      preview.play().catch(error=>{link.log?.error('remote-preview',error);end()})
      if(preview.requestVideoFrameCallback){
        const sample=(_,frame)=>{
          if(current!==link)return
          if(Number.isFinite(frame.captureTime)){
            const age=Math.round(frame.expectedDisplayTime-frame.captureTime)
            link.age=age>=0?age:null
            link.sampled=performance.now()
          }
          link.callback=preview.requestVideoFrameCallback(sample)
        }
        link.callback=preview.requestVideoFrameCallback(sample)
      }
      stream.getVideoTracks()[0].addEventListener('ended',end)
      startShared(link)
    })
    function change(){
      if(current!==link)return
      if(['failed','closed','disconnected'].includes(pc.connectionState))return end()
      if(pc.connectionState==='connected' && !link.connected){
        link.connected=true
        link.log?.emit('video.connected')
        showDigits(link,pc).catch(error=>{link.log?.error('verification',error);end()})
      }
    }
    pc.addEventListener('connectionstatechange',change)
    code.hidden=true
    state.textContent='Connecting directly…'
    deadline(link,30000,noRoute,'direct')
    change()
  }
  async function rearCamera(link,height){
    const video={facingMode:{exact:'environment'},height:{ideal:height},
      width:{ideal:height===480?640:height*16/9},frameRate:{ideal:height===480?15:height===360?12:20}}
    try{return await navigator.mediaDevices.getUserMedia({audio:false,video})}
    catch(error){
      link.log?.error('camera-exact',error)
      if(current!==link || !['OverconstrainedError','NotFoundError'].includes(error.name))throw error
      // Some mobile providers reject exact constraints even with a back lens.
      // A relaxed request must still prove which way the camera points.
      link.log?.emit('camera.relaxed')
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}})
      if(stream.getVideoTracks()[0]?.getSettings?.().facingMode==='environment')return stream
      stream.getTracks().forEach(t=>t.stop())
      throw error
    }
  }
  function startupError(stage,error){
    if(stage==='camera'){
      if(['NotAllowedError','SecurityError'].includes(error.name))
        return 'Camera permission blocked. Allow Camera for this site in browser settings, then try again.'
      if(['NotFoundError','OverconstrainedError'].includes(error.name))
        return 'Rear camera unavailable. Open this page directly in Safari or Chrome on a phone with a back camera.'
      if(['NotReadableError','AbortError'].includes(error.name))
        return 'Camera could not start. Close other camera apps and video calls, then try again.'
      return 'Camera unavailable. Try the phone browser outside any in-app window.'
    }
    if(stage==='preview')return 'Camera preview could not play. Keep this page visible and try again.'
    if(stage==='library')return 'Pairing software did not load. Reload this page and check the site update.'
    return 'Pairing service unavailable. Check internet access on both devices and create a new code.'
  }
  function peerFailure(type){
    if(type==='peer-unavailable')return 'Laptop code unavailable. Keep Laptop lab visible and create a new code.'
    if(type==='unavailable-id')return 'Code already in use. Create a new code.'
    if(type==='browser-incompatible')return 'Video pairing needs WebRTC. Open in an up-to-date Safari, Chrome or Firefox browser.'
    if(type==='webrtc')return noRoute
    return 'Cannot reach PeerJS pairing service. Check internet access on both devices and try a new code.'
  }
  pair.onclick=async()=>{
    if(current)return
    const log=window.sbsPairLog?.begin(lab?'lab':'phone',appBuild,motionBuild,
      {route:findRoute.checked,quality:sender?Number(quality.value):undefined,mode:lab?mode.value:undefined},download)
    if(!log)$('#logState').textContent='Connection logging unavailable. Check the site update.'
    const pin=lab?String(crypto.getRandomValues(new Uint32Array(1))[0]%1000).padStart(3,'0'):
      join.value.replace(/\s/g,'')
    if(!/^\d{3}$/.test(pin)){
      log?.finish('invalid-code-length')
      state.textContent='Enter all three digits shown on the laptop.'
      join.focus()
      return
    }
    if(!window.isSecureContext || !window.RTCPeerConnection || !crypto.subtle){
      log?.finish('unsupported-browser')
      state.textContent='Open the HTTPS site directly in Safari, Chrome or Firefox with WebRTC enabled.'
      return
    }
    if(sender && !navigator.mediaDevices?.getUserMedia){
      log?.finish('camera-api-unavailable')
      state.textContent='Camera access unavailable in this browser. Open the site directly in Safari or Chrome.'
      return
    }
    const link=current={log}
    pairTrace=log
    $('#pairLogging').disabled=true
    $('#pair').classList.add('connecting')
    // Unlock audio on the existing laptop gesture. Nothing plays during pairing.
    if(lab)try{
      primedAudio=new (window.AudioContext || window.webkitAudioContext)()
      primedAudio.resume().then(()=>log?.emit('audio.primed')).catch(e=>log?.error('audio',e))
    }catch{} // The normal start path reports unavailable audio.
    pair.hidden=findRoute.disabled=quality.disabled=join.disabled=true
    leave.hidden=false
    let stage='camera'
    try{
      if(sender){
        // Request the camera within the original gesture, before loading any script.
        state.textContent='Allow access to your rear camera.'
        deadline(link,120000,'Camera permission timed out. Allow Camera for this site and try again.','camera')
        const stream=await rearCamera(link,Number(quality.value))
        if(current!==link){stream.getTracks().forEach(t=>t.stop());return}
        link.local=stream
        stage='preview'
        state.textContent='Starting the rear camera preview…'
        deadline(link,15000,'Camera preview timed out. Close other camera apps and try again.','preview')
        const track=stream.getVideoTracks()[0]
        log?.track(track,'camera')
        track.onended=()=>{if(current===link)disconnect('Camera stopped. Pair again.','camera-ended')}
        preview.srcObject=stream
        preview.hidden=false
        monitorUI.show()
        // WebKit can stall a live preview that starts below the visible area.
        // Expose the camera before play(), even with the keyboard still open.
        const rect=preview.getBoundingClientRect()
        const limit=window.visualViewport?.height || innerHeight
        if(rect.top>limit-100 || rect.bottom<100)preview.scrollIntoView({block:'center',behavior:'instant'})
        const top=preview.getBoundingClientRect().top
        log?.emit('preview.layout',{height:Math.round(limit),visible:top<limit && top+rect.height>0})
        await preview.play()
        if(current!==link)return
        link.outgoing=track.clone()
        link.outgoing.enabled=false
        log?.track(link.outgoing,'outgoing')
      }
      stage='library'
      state.textContent='Loading pairing software…'
      deadline(link,15000,'Pairing software timed out. Check your connection and reload the page.','library')
      await loadPeer()
      if(current!==link)return
      log?.emit('library.ready')
      stage='service'
      state.textContent='Contacting pairing service…'
      deadline(link,25000,'PeerJS pairing service timed out. Check internet access on both devices.','service')
      const room='sbs-lab-test-'+pin
      // Both WebRTC connections use the same temporary identity for this pairing.
      // STUN discovers a network address. No relay credentials or media server.
      const config={iceServers:findRoute.checked?[{urls:'stun:stun.cloudflare.com:3478'}]:[]}
      try{
        config.certificates=[await RTCPeerConnection.generateCertificate({name:'ECDSA',namedCurve:'P-256'})]
      }catch(error){log?.error('certificate',error)}
      log?.emit('rtc.config',{route:findRoute.checked,verified:!!config.certificates})
      if(current!==link)return
      const cameraId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
      const peer=link.peer=new window.Peer(lab?room:'sbs-cam-'+cameraId(),{
        host:'0.peerjs.com',port:443,secure:true,config,debug:0
      })
      log?.signal(peer)
      log?.emit('service.connect')
      peer.on('disconnected',()=>log?.emit('service.disconnected'))
      peer.on('close',()=>log?.emit('service.closed'))
      peer.on('error',error=>{
        log?.emit('service.error',{peerType:error.type})
        if(current!==link || link.connected)return
        disconnect(peerFailure(error.type),'service-error')
      })
      peer.on('connection',channel=>{
        if(!lab || current!==link || !link.connected || channel.peer!==link.call.peer ||
           channel.label!=='tracking-v1' || channel.serialization!=='json' || link.tracking)return channel.close()
        attachTracking(link,channel)
      })
      peer.on('call',call=>{
        if(current!==link || !lab || link.call){call.close();return}
        log?.partner(call.metadata?.attempt)
        log?.emit('call.incoming')
        try{
          call.answer()
          log?.emit('call.answered')
          monitor(link,call)
        }catch(error){log?.error('answer',error);disconnect('Video connection failed. Pair again.','answer-failed')}
      })
      peer.on('open',()=>{
        log?.emit('service.open')
        if(current!==link)return
        if(lab){
          code.textContent=pin
          code.hidden=false
          state.textContent='Waiting for the phone…'
          deadline(link,300000,'Code expired. Create a new code.','code')
        }else{
          log?.emit('call.outgoing')
          try{monitor(link,peer.call(room,new MediaStream([link.outgoing]),log?.id?{metadata:{attempt:log.id}}:{}))}
          catch(error){log?.error('call',error);disconnect('Video connection failed. Pair again.','call-failed')}
        }
      })
    }catch(error){
      log?.error(stage,error)
      if(current===link)disconnect(startupError(stage,error),stage+'-failed')
    }
  }
}

// One local clip and the latest analysis run. Upload only by explicit admin action.
function createStudio(){
  const desk=$('#desk'),recordButton=$('#recordClip'),finish=$('#finishClip')
  const info=$('#clipInfo'),inputFile=$('#clipInput'),play=$('#playClip')
  const save=$('#saveClip'),discard=$('#discardClip'),include=$('#withVideo')
  const exportButton=$('#exportRun'),exportStatus=$('#exportState'),flag=$('#captureFlag')
  const replayBar=$('#replayBar'),pause=$('#pauseReplay'),summary=$('#diagSummary')
  const review=$('#reviewClip'),saveReview=$('#saveReview'),openReview=$('#openReview')
  const reviewState=$('#reviewState'),note=$('#reviewNote')
  const history=createHistory()
  const impactStatus=$('#impactStatus')
  impactTarget(field,point=>mark({point},true))
  inputFile.type=openReview.type='file'
  const canRecord=typeof MediaRecorder!=='undefined'
  let clip=null,recorder=null,clock,run=null,active=false,ready=false,net=null,startTime=0
  let sequence=0,latestErrors=[],exporting=false,revision=0,recordFailed=false
  const library=createLibrary(history,download,()=>exportZip(true,true),()=>!active && !recorder && !exporting)
  document.querySelector('main').classList.add('labPage')
  desk.hidden=false
  desk.append(document.querySelector('#workbench section'))
  $('#reportInfo').textContent='Video-only recording is optional. Clips and logs stay here until you choose to share or upload them.'
  const capabilities={
    webGPUAPI:!!navigator.gpu,hardwareConcurrency:navigator.hardwareConcurrency,
    deviceMemoryGB:navigator.deviceMemory,mediaRecorder:canRecord
  }
  const directions=['Left','Centre','Right']
  const round=n=>Math.round(n*100)/100
  const elapsed=()=>Math.round(performance.now()-startTime)
  const at=()=>({elapsedMs:elapsed(),videoMs:replaying?Math.round(video.currentTime*1000):
    recorder?.state==='recording'?elapsed()-run.recordingStartMs:null})
  const put=(id,n,unit='')=>{$(id).textContent=Number.isFinite(n)?n+unit:'—'}
  const stamp=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
  function settings(){
    return {frequencyHz:Number(frequency.value),volume:Number(volume.value),sustained:strong.checked,
      durationMs:Number(duration.value),spacingPercent:Number(spacing.value)}
  }
  function updateHardware(){
    const heap=performance.memory?.usedJSHeapSize
    $('#deviceStats').textContent='WebGPU API '+(capabilities.webGPUAPI?'available':'unavailable')+
      ' · Detector acceleration unverified'+(heap?' · JS heap '+Math.round(heap/1048576)+' MB':' · Heap size unavailable')
  }
  function mark(event,local=false){
    if(!active || !ready || (!local && (replaying || event.revision!==revision)))return
    const point=event.point
    if(point!==null && ![point?.x,point?.y].every(v=>Number.isFinite(v) && v>=0 && v<=1))return
    const now=performance.now()
    const delay=local?0:Math.round(now-event.sent)
    if(!Number.isFinite(delay) || delay>2000 || delay< -500)return
    const time=at()
    time.elapsedMs=Math.max(0,time.elapsedMs-Math.max(0,delay))
    if(!replaying && time.videoMs!==null)time.videoMs=Math.max(0,time.elapsedMs-run.recordingStartMs)
    const marker=makeImpact(run,time,local?(replaying?'reanalysis':'laptop'):'phone',point)
    if(!local){
      marker.receiptDelayMs=delay
      marker.roundTripMs=Math.round(event.rtt)
      if(Number.isFinite(event.shownAt) && event.sent-event.shownAt<600 && event.sent>=event.shownAt){
        marker.displayedFrameElapsedMs=Math.round(event.shownAt-startTime)
        const shown=run.tracking.findLast(f=>f.elapsedMs===marker.displayedFrameElapsedMs)
        marker.displayedFrameMs=shown?.videoMs??null
        marker.displayedSide=shown?.side??null
      }
    }
    if(run.impacts.length>=500)return 'Marker limit reached.'
    run.impacts.push(marker)
    run.impacts.sort((a,b)=>a.elapsedMs-b.elapsedMs)
    const text='Impact '+run.impacts.length+' · '+((time.videoMs??time.elapsedMs)/1000).toFixed(3)+' s'+
      (time.videoMs==null?' · Log only, no video':'')
    impactStatus.textContent=text
    return text
  }
  function recording(){
    let state='idle'
    if(recorder)state=recorder.state==='recording'?'recording':'finishing'
    else if(exporting)state='busy'
    else if(clip)state=clip.recorded?'saved':'occupied'
    else if(!canRecord)state='unsupported'
    else if(!recordButton.disabled)state=recordFailed?'failed':'ready'
    return {state,revision,issued:performance.now(),
      time:state==='recording'?stamp((elapsed()-run.recordingStartMs)/1000):''}
  }
  function command({action,revision:expected,issued}){
    // Do not apply an old request to a new clip, run or recording.
    const age=performance.now()-issued
    if(expected!==revision || !Number.isFinite(age) || age<0 || age>2000)return
    if(action==='start' && !recordButton.disabled)startRecording()
    if(action==='stop' && !finish.disabled)finishRecording()
  }
  function sync(){
    const busy=!!recorder || exporting
    recordButton.disabled=busy || !ready || replaying || !remoteStream?.active || !canRecord || !!clip
    finish.disabled=recorder?.state!=='recording'
    play.disabled=save.disabled=discard.disabled=!clip || busy || replaying
    inputFile.disabled=openReview.disabled=busy || replaying || !!clip
    review.disabled=saveReview.disabled=busy || replaying || !clip?.recorded
    library.sync(!!clip?.recorded,review.disabled)
    include.disabled=!clip || clip.id!==run?.clipId || busy
    if(!clip || clip.id!==run?.clipId)include.checked=false
    exportButton.disabled=busy || !run
    $('#labStart').hidden=active || !sharedPreview
    $('#labStart').disabled=active || busy || !sharedPreview
    $('#camera').disabled=busy || !sharedPreview || !remoteStream?.active || replaying
    mode.disabled=busy || replaying
    $('#runType').textContent=active?(replaying?'Replay':'Live'):run?'Last run':'Idle'
  }
  function error(event,detail){
    const item={utc:new Date().toISOString(),event,detail}
    if(active){
      run.errors.push({...at(),...item})
      if(run.errors.length>200)run.errors.shift()
    }else{
      latestErrors.push(item)
      if(latestErrors.length>20)latestErrors.shift()
    }
  }
  function attach(blob,recorded=null){
    const ext=blob.type.includes('mp4')?'mp4':blob.type.includes('webm')?'webm':'video'
    clip={id:++sequence,blob,ext,url:URL.createObjectURL(blob),recorded}
    library.clearLink()
    if(recorded){
      recorded.clipId=clip.id
      if(recorded.reviewNote)note.value=recorded.reviewNote
    }
    info.textContent=(recorded?'Recorded':'Loaded')+' · '+(blob.size/1048576).toFixed(2)+' MB · Clear to replace'
    sync()
  }
  function finishRecording(){
    if(recorder?.state!=='recording')return
    clearInterval(clock)
    run.recordingEndMs=elapsed()
    revision++
    recorder.stop()
    flag.hidden=true
    info.textContent='Finalising recording…'
    sync()
  }
  function startRecording(){
    if(recordButton.disabled)return
    recordFailed=false
    revision++
    const chunks=[],recorded=run
    let size=0
    try{
      const type=['video/webm;codecs=vp8','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))
      const stream=new MediaStream(remoteStream.getVideoTracks())
      const rec=new MediaRecorder(stream,{videoBitsPerSecond:2000000,...(type?{mimeType:type}:{})})
      rec.ondataavailable=({data})=>{
        if(data.size){chunks.push(data);size+=data.size}
        if(size>=96*1024*1024)finishRecording()
      }
      rec.onerror=e=>{
        error('Recording failed',e.error?.name)
        finishRecording()
      }
      rec.onstop=()=>{
        clearInterval(clock)
        flag.hidden=true
        recorder=null
        recorded.recordingEndMs??=elapsed()
        if(size){
          // Freeze only this clip. Subsequent live frames must never evict its evidence.
          const snapshot={...recorded,clipId:sequence+1,
            impacts:recorded.impacts.filter(m=>m.videoMs!==null && m.elapsedMs>=recorded.recordingStartMs)}
          snapshot.impacts.sort((a,b)=>a.videoMs-b.videoMs)
          for(const key of ['tracking','performance','tapping','errors']){
            snapshot[key]=recorded[key].filter(item=>Number.isFinite(item.videoMs) && item.elapsedMs>=recorded.recordingStartMs)
          }
          snapshot.durationMs=recorded.recordingEndMs-recorded.recordingStartMs
          snapshot.stopReason='Recording finished'
          snapshot.ended=new Date().toISOString()
          const sample=mapper?.geometry?.()
          if(sample?.samples)sample.samples=sample.samples.filter(row=>Number.isSafeInteger(row.videoMs))
          if(sample && (sample.final || sample.samples?.length || sample.schema==='sbs.estimate/1'))snapshot.geometry=sample
          recorded.clipId=snapshot.clipId
          attach(new Blob(chunks,{type:chunks[0].type || rec.mimeType}),snapshot)
          reviewState.textContent='Saving the recording and creating the link…'
          library.publish()
        }
        else{
          recordFailed=true
          info.textContent='No video received. Check the phone feed and retry.'
        }
        sync()
      }
      rec.start(1000)
      recorder=rec
      // A live run can supply several successive clips.
      for(const key of ['tracking','performance','tapping','errors']){
        for(const item of run[key])if(Number.isFinite(item.videoMs))item.videoMs=null
      }
      for(const marker of run.impacts)marker.videoMs=null
      run.recordingStartMs=elapsed()
      impactStatus.textContent='Click the video to mark an impact.'
      delete run.recordingEndMs
      run.recordingSettings=settings()
      flag.hidden=false
      reviewState.textContent='This recording is saved when you stop. The link appears here if Admin is signed in.'
      library.prime()
      const tick=()=>{
        const seconds=(elapsed()-recorded.recordingStartMs)/1000
        flag.textContent='● Recording '+stamp(seconds)
        info.textContent=flag.textContent+' / 3:00 · '+(size/1048576).toFixed(1)+' MB'
        if(seconds>=180)finishRecording()
      }
      clock=setInterval(tick,250)
      tick()
      sync()
    }catch(e){
      recordFailed=true
      error('Recording unavailable',e.name)
      info.textContent='Cannot start recording. Try a current version of Edge or Chrome.'
    }
  }
  recordButton.onclick=startRecording
  finish.onclick=finishRecording
  save.onclick=()=>download(clip.blob,'sight-by-sound.'+clip.ext)
  discard.onclick=()=>{
    revision++
    URL.revokeObjectURL(clip.url)
    clip=null
    inputFile.value=openReview.value=note.value=reviewState.textContent=''
    info.textContent='Clip cleared.'
    sync()
  }
  inputFile.onchange=()=>{
    const file=inputFile.files[0]
    if(!file)return
    if(!file.type.startsWith('video/')){
      info.textContent='Choose a video file.'
      inputFile.value=''
      return
    }
    attach(file)
  }
  play.onclick=()=>{
    if(!clip || recorder)return
    cameraNotice('')
    start(-1,false,true)
    desk.scrollIntoView({block:'start'})
  }
  pause.onclick=async()=>{
    if(!replaying)return
    if(!video.paused){
      video.pause()
      pause.textContent='Resume'
      status.textContent='Replay paused'
    }else{
      const id=session
      try{await video.play();pause.textContent='Pause'}
      catch{if(id===session)stop('Cannot resume replay.')}
    }
  }
  function showOriginal(){
    if(!clip?.recorded || recorder)return
    stop('Reviewing recorded decisions. Live analysis stopped.')
    history.open(clip)
  }
  review.onclick=showOriginal
  openReview.onchange=async()=>{
    const file=openReview.files[0]
    if(!file || clip || recorder)return
    exporting=true
    sync()
    reviewState.textContent='Checking review ZIP…'
    try{
      const {blob,recorded}=await readReview(file)
      note.value=''
      attach(blob,recorded)
      reviewState.textContent='Loaded locally. Reanalyse video to test the current detector.'
      showOriginal()
    }catch(e){
      openReview.value=''
      reviewState.textContent=e.message
    }finally{exporting=false;sync()}
  }
  saveReview.onclick=()=>exportZip(true)
  exportButton.onclick=()=>exportZip(false)
  async function exportZip(original,upload=false){
    if(upload && (saveReview.disabled || !clip?.recorded))throw Error('Finish recording first.')
    if(upload && !clip.recorded.tracking.length)throw Error('No tracking samples. Record again after analysis starts.')
    const withClip=original || (include.checked && !include.disabled)
    const current=original?clip.recorded:run,selected=withClip?clip:null
    const output=original?reviewState:exportStatus
    if(selected?.recorded)selected.recorded.reviewNote=note.value.trim().slice(0,1200)
    exporting=true
    sync()
    output.textContent='Preparing ZIP…'
    try{
      const files=[]
      function addLogs(data,prefix=''){
        const {performance,tracking,tapping,errors,geometry,...sessionInfo}=data
        for(const [key,part] of Object.entries({session:sessionInfo,performance,tracking,tapping,errors})){
          files.push([prefix+key+'.json',new Blob([JSON.stringify(part,null,2)])])
        }
      }
      addLogs(selected?.recorded && current.source==='phone'?selected.recorded:current)
      const sample=original?current.geometry:mapper?.geometry?.()
      if(sample)files.push(['geometry.json',new Blob([JSON.stringify(sample)])])
      if(selected){
        if(selected.blob.size>128*1024*1024)throw Error('Clip exceeds 128 MB. Export logs separately.')
        files.push(['video.'+selected.ext,selected.blob])
        if(selected.recorded && current.source==='replay' && !original)addLogs(selected.recorded,'original/')
      }
      const {diagnosticZip}=await import('./review-zip.js?v=42')
      const zip=await diagnosticZip(files)
      if(upload){
        output.textContent='Review prepared for Admin.'
        return zip
      }
      download(zip,'sight-by-sound-'+(original?'review-':'')+new Date().toISOString().replace(/[:.]/g,'-')+'.zip')
      const structure=files.some(([name])=>name==='geometry.json')
      output.textContent=withClip?(structure?'ZIP prepared with video, logs and the timed structure trail.':'ZIP prepared with video.'):
        (structure?'ZIP prepared with logs and the timed structure trail.':'ZIP prepared with logs only.')
    }catch(e){
      output.textContent=e.message
      error('Export failed',e.name)
      if(upload)throw e
    }
    finally{exporting=false;sync()}
  }
  function displayNetwork(){
    const sample=replaying?null:net
    put('#inFPS',sample?.fps)
    put('#rtt',sample?.rttMs,' ms')
    put('#lost',sample?.framesDropped)
  }
  updateHardware()
  if(!canRecord)info.textContent='Recording unavailable here. Open a local video to replay.'
  sync()
  return {
    sync,recording,command,mark,
    timestamp:now=>({...at(),elapsedMs:Math.round(now-startTime)}),
    url:()=>clip.url,
    begin(replay){
      revision++
      recordFailed=false
      startTime=performance.now()
      run={build:appBuild,impacts:[],started:new Date().toISOString(),source:replay?'replay':'phone',
        clipId:replay?clip.id:null,requestedMode:mode.value,capabilities,
        initialSettings:settings(),
        coordinates:{width:W,height:H,origin:'top left',position:'box centre'},
        timing:'Milliseconds from analysis request. videoMs is approximate clip time, null outside recording or replay.',
        performance:[],tracking:[],tapping:[],errors:latestErrors,truncated:false}
      latestErrors=[]
      active=true
      summary.textContent=replay?'Preparing replay…':'Starting phone analysis…'
      exportStatus.textContent=''
      put('#outFPS',null);put('#cost',null);put('#notesCount',0)
      displayNetwork()
      sync()
    },
    ready(){
      ready=true
      impactStatus.hidden=false
      impactStatus.textContent=replaying?'Click to mark this reanalysis.':'Record to include video with impact markers.'
      if(replaying){
        replayBar.hidden=false
        pause.textContent='Pause'
        const update=()=>{$('#playTime').textContent='Replay · '+stamp(video.currentTime)+
          (Number.isFinite(video.duration)?' / '+stamp(video.duration):'')}
        video.ontimeupdate=update
        update()
      }else if(!clip && canRecord)info.textContent='Phone feed ready. Recording is off.'
      sync()
      if(!viewer.classList.contains('expanded'))viewer.scrollIntoView({block:'nearest'})
    },
    end(message){
      if(replaying)mapper?.end()
      rooms?.reset()
      revision++
      finishRecording()
      run.ended=new Date().toISOString()
      run.stopReason=message
      run.durationMs=elapsed()
      active=ready=false
      impactStatus.hidden=true
      replayBar.hidden=true
      summary.textContent=message+' · '+run.tracking.length+' logged frames · '+run.tapping.length+' taps'
      if(!clip && !recorder && canRecord)info.textContent='Start phone analysis to record.'
      sync()
    },
    network(sample){net=sample;displayNetwork()},
    error,
    speed(fps,cost){
      put('#outFPS',round(fps));put('#cost',Math.round(cost),' ms')
      updateHardware()
      run.performance.push({...at(),detector:mode.value,analysisFPS:round(fps),processingMs:round(cost),
        network:replaying?null:net,jsHeapBytes:performance.memory?.usedJSHeapSize??null})
      if(run.performance.length>600){run.performance.shift();run.truncated=true}
    },
    frame(objects,points,boxes,decision,ms,timestamp,now,capture){
      const side=directions[decision?.zone]||'Quiet'
      const tracked=boxes.map(b=>({id:b.id,name:objects?b.kind:undefined,
        confidence:objects?round(b.score):undefined,x:round(b.x),y:round(b.y),w:round(b.w),h:round(b.h),
        dx:round(b.dx||0),dy:round(b.dy||0),growthPerSecond:b.rate??null,state:boxState(b,decision?.zone??-1)}))
      if(objects && !replaying){
        try{rooms?.observe(tracked.filter((_,i)=>boxes[i].named))}
        catch{
          $('#rememberItems').checked=false
          $('#mapStorage').textContent='Room memory stopped. Live detection is still running.'
        }
      }
      // Use the exact pixels sent to object detection, including on replay.
      mapper?.note?.(timestamp)
      mapper?.offer(objects?input:canvas,objects?boxes:[],video.videoWidth/video.videoHeight,replaying?'replay':'live',false,now,capture)
      run.tracking.push({...timestamp,mode:mode.value,processingMs:round(ms),points:points.length,
        sourceWidth:video.videoWidth,sourceHeight:video.videoHeight,overlayShown:$('#show').checked,
        marks:timestamp.videoMs==null?undefined:points.map(p=>[round(p.x+p.dx),round(p.y+p.dy)]),
        boxes:tracked,side,level:decision?.level||0,reason:decision?.reason||'Initial frame'})
      if(run.tracking.length>2400){run.tracking.shift();run.truncated=true}
      summary.textContent=(objects?'Objects':'Motion')+' · '+boxes.length+(objects?' boxes':' outlines')+
        ' · '+side+' · '+run.errors.length+' errors'
    },
    tap(side,level,reason,peak,length,interval){
      const trigger=run.tracking.at(-1)
      run.tapping.push({...at(),side:directions[side],level,reason,frequencyHz:Number(frequency.value),
        triggerFrameMs:trigger?.videoMs??null,triggerElapsedMs:trigger?.elapsedMs??null,
        gain:peak,sustained:strong.checked,durationMs:length,periodMs:Math.round(length+gapMs(interval)),volume:Number(volume.value)})
      if(run.tapping.length>2400){run.tapping.shift();run.truncated=true}
      put('#notesCount',tapCount)
    }
  }
}

async function readReview(file){
  const archive=await import('./review-zip.js?v=42')
  return archive.readReview(file,{W,H,boxColours})
}

function createHistory(){
  const panel=$('#history'),media=$('#historyImage video'),scrub=$('#historySeek')
  const ctx=$('#historyOverlay').getContext('2d'),play=$('#historyPlay'),hear=$('#historyAudio')
  const lanes=[...document.querySelectorAll('#historyZones span')],sides=['Left','Centre','Right']
  const warning=$('#historyWarning'),speed=$('#historyRate')
  let frames=[],taps=[],clock,context,previous=0,duration=0,data,readOnly=false,temporaryURL,modelOf
  function geometryAt(time){
    if(!modelOf || !data?.geometry)return null
    const pack=data.geometry,rows=Array.isArray(pack.samples)?pack.samples:[]
    let best=null
    for(const row of rows){
      if(!row?.estimate || !Number.isFinite(row.videoMs) || row.videoMs>time)continue
      if(!best || row.videoMs>=best.videoMs)best=row
    }
    if(best && time-best.videoMs>1500)best=null
    const scene=best?.estimate || (!rows.length && (pack.final || (pack.schema==='sbs.estimate/1'?pack:null)))
    return scene?modelOf(scene):null
  }
  const list=$('#impactList')
  function listMarkers(){
    list.replaceChildren(...data.impacts.map((m,i)=>new Option((i+1)+' · '+format(m.videoMs)+' · '+m.source,i)))
    $('#historyImpacts').hidden=!data.impacts.length
  }
  $('#goImpact').onclick=()=>seek(data.impacts[list.selectedIndex].videoMs)
  $('#beforeImpact').onclick=()=>seek(data.impacts[list.selectedIndex].videoMs-3000)
  impactTarget($('#historyImage'),point=>{
    if(!data || readOnly || data.impacts.length>=500)return
    media.pause()
    const videoMs=Math.round(media.currentTime*1000)
    const marker=makeImpact(data,{videoMs,elapsedMs:(data.recordingStartMs||0)+videoMs},'review',point)
    data.impacts.push(marker)
    data.impacts.sort((a,b)=>a.videoMs-b.videoMs)
    listMarkers()
    list.selectedIndex=data.impacts.indexOf(marker)
    render(videoMs)
    warning.textContent='Review marker added. Save review ZIP on the laptop to keep it.'
  })
  const format=ms=>(ms/1000).toFixed(3)+' s'
  ctx.scale(4,4)
  function indexAt(rows,time){
    let lo=0,hi=rows.length
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(rows[mid].videoMs<=time)lo=mid+1
      else hi=mid
    }
    return lo-1
  }
  function paint(frame){
    ctx.clearRect(0,0,W,H)
    lanes.forEach((el,i)=>el.classList.toggle('warning',frame?.side===sides[i]))
    if(!frame)return
    ctx.fillStyle='#74ffbd'
    for(const [x,y] of frame.marks||[])ctx.fillRect(x-.6,y-.6,1.2,1.2)
    ctx.strokeStyle='#97eaff'
    ctx.lineWidth=.5
    ctx.setLineDash([2,2])
    ctx.strokeRect(W/3,0,W/3,H)
    ctx.setLineDash([])
    const zone=sides.indexOf(frame.side)
    if(zone>=0){
      ctx.strokeStyle=boxColours.approach
      ctx.lineWidth=1
      ctx.strokeRect(zone*W/3+1,1,W/3-2,H-2)
    }
    for(const b of frame.boxes){
      ctx.strokeStyle=boxColours[b.state]
      ctx.lineWidth=b.state==='approach'?1.6:.8
      ctx.strokeRect(b.x-b.w/2,b.y-b.h/2,b.w,b.h)
      if(Number.isInteger(b.id)){
        ctx.fillStyle=ctx.strokeStyle
        ctx.font='bold 5px monospace'
        ctx.fillText('#'+b.id,b.x-b.w/2+1,b.y-b.h/2+6)
      }
      if(Math.hypot(b.dx,b.dy)>=1){
        ctx.strokeStyle='#46baff'
        ctx.beginPath()
        ctx.moveTo(b.x,b.y);ctx.lineTo(b.x+b.dx,b.y+b.dy);ctx.stroke()
      }
    }
  }
  function sound(t){
    if(!context || !hear.checked || !Number(volume.value))return
    const now=context.currentTime,end=now+t.durationMs/1000
    const tone=context.createOscillator(),gain=context.createGain(),pan=context.createStereoPanner()
    tone.frequency.value=t.frequencyHz
    pan.pan.value=sides.indexOf(t.side)-1
    const level=Math.min(.15,t.gain*.2)*Number(volume.value)/100
    gain.gain.setValueAtTime(0,now).linearRampToValueAtTime(level,now+.006)
      .setValueAtTime(level,Math.max(now+.006,end-.012)).linearRampToValueAtTime(0,end)
    tone.connect(gain).connect(pan).connect(context.destination)
    tone.start(now);tone.stop(end)
  }
  function render(time,playing=false){
    const i=indexAt(frames,time),j=indexAt(taps,time),tap=taps[j]
    // Leave a gap when tracking stalls instead of holding a stale warning indefinitely.
    const f=i>=0 && time-frames[i].videoMs<=500?frames[i]:null
    paint(f)
    paintModel(ctx,geometryAt(time))
    const impact=data.impacts.find(m=>time>=m.videoMs && time-m.videoMs<250)
    $('#historyImpact').textContent=impact?'Impact marker · '+format(impact.videoMs)+' · '+impact.source+
      ' · '+impact.tapCount+' taps in preceding 3 s'+(impact.displayedSide?' · Phone showed '+impact.displayedSide:''):''
    if(impact?.point && [impact.point.x,impact.point.y].every(n=>Number.isFinite(n) && n>=0 && n<=1)){
      ctx.strokeStyle='#ff79ff';ctx.lineWidth=1.5;ctx.beginPath()
      ctx.arc(impact.point.x*W,impact.point.y*H,5,0,2*Math.PI);ctx.stroke()
    }
    $('#historyObjects').textContent=f?.boxes.filter(b=>typeof b.name==='string').map(b=>
      b.name+' · '+(sides[Math.floor(b.x*3/W)]||'edge')+' · '+Math.round(b.confidence*100)+'%').join(' / ')||''
    scrub.value=time
    $('#historyTime').textContent=format(time)+' / '+format(duration)
    $('#historyDecision').textContent=f?f.side+' · '+f.boxes.length+(f.boxes.length===1?' box · ':' boxes · ')+format(f.videoMs):'No tracking sample here'
    $('#historyReason').textContent=f?f.reason+(f.overlayShown===false?' · Overlay was hidden':''):''
    $('#historyTap').textContent=tap?(time-tap.videoMs<tap.durationMs?'Tap · ':'Last tap · ')+
      format(tap.videoMs)+' · '+tap.side+' · '+tap.frequencyHz+' Hz · '+tap.durationMs+' ms · '+(tap.reason||''):'No tap yet'
    for(const [rows,n,prev,next] of [[frames,i,'#prevFrame','#nextFrame'],[taps,j,'#prevTap','#nextTap']]){
      $(prev).disabled=n<0 || (n===0 && rows[n].videoMs>=time)
      $(next).disabled=n+1>=rows.length
    }
    if(playing && tap && tap.videoMs>previous && time-tap.videoMs<120)sound(tap)
    previous=time
  }
  function tick(){
    if(media.paused || !panel.open)return
    if(!media.seeking)render(Math.round(media.currentTime*1000),true)
    clock=requestAnimationFrame(tick)
  }
  function seek(ms){
    media.pause()
    const time=Math.max(0,Math.min(duration,ms))
    media.currentTime=time/1000
    render(time)
  }
  function step(rows,forward){
    const t=Number(scrub.value)
    const index=forward?indexAt(rows,t)+1:indexAt(rows,t-1)
    if(rows[index])seek(rows[index].videoMs)
  }
  $('#prevFrame').onclick=()=>step(frames,false)
  $('#nextFrame').onclick=()=>step(frames,true)
  $('#prevTap').onclick=()=>step(taps,false)
  $('#nextTap').onclick=()=>step(taps,true)
  scrub.oninput=()=>seek(Number(scrub.value))
  speed.onchange=()=>{media.playbackRate=Number(speed.value)}
  async function enableAudio(){
    if(!hear.checked)return
    try{
      context??=new (window.AudioContext||window.webkitAudioContext)()
      if(sink && context.setSinkId)await context.setSinkId(sink)
      await context.resume()
    }catch{hear.checked=false;warning.textContent='Tap preview unavailable. Check browser audio.'}
  }
  hear.onchange=enableAudio
  play.onclick=async()=>{
    if(!media.paused)return media.pause()
    if(media.ended)seek(0)
    if(!media.currentTime)previous=-1
    await enableAudio()
    try{await media.play()}catch{warning.textContent='Unable to play this recording.'}
  }
  media.onplay=()=>{
    play.textContent='Pause'
    cancelAnimationFrame(clock)
    tick()
  }
  media.onpause=()=>{play.textContent='Play';cancelAnimationFrame(clock)}
  media.onresize=()=>{
    if(!media.videoHeight)return
    const width='min(100%, '+(41*media.videoWidth/media.videoHeight)+'vh)'
    $('#historyImage').style.width=width
    $('#historyZones').style.width='min(100%,max(210px,'+width+'))'
  }
  media.onloadeddata=()=>{play.disabled=false;media.onresize();render(0)}
  media.onerror=()=>{warning.textContent='Browser cannot decode this video. Try another browser.'}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)media.pause()})
  $('#closeHistory').onclick=()=>panel.close()
  panel.onclose=()=>{
    cancelAnimationFrame(clock)
    media.pause()
    media.removeAttribute('src')
    media.load()
    context?.close().catch(()=>{})
    context=null
    frames=taps=[]
    data=null
    if(temporaryURL)URL.revokeObjectURL(temporaryURL)
    temporaryURL=null
  }
  return {open(clip,locked=false){
    readOnly=locked
    if(locked)temporaryURL=clip.url
    $('#historyHelp').hidden=locked
    $('#historyImage').style.cursor=locked?'default':'crosshair'
    $('#historyImage').tabIndex=locked?-1:0
    $('#historyImage').setAttribute('aria-label',locked?'Recorded video':'Mark impact on video')
    $('#historyImage').setAttribute('role',locked?'img':'button')
    data=clip.recorded
    if(data.geometry)import('./reconstruction.js?v=42').then(module=>{
      modelOf=module.overlayModel
      if(panel.open)render(Math.round((media.currentTime||0)*1000))
    }).catch(()=>{})
    listMarkers()
    frames=data.tracking
    taps=data.tapping
    duration=Math.max(data.recordingEndMs-data.recordingStartMs||0,data.impacts.at(-1)?.videoMs||0,frames.at(-1)?.videoMs||0,taps.at(-1)?.videoMs||0,1)
    scrub.max=duration
    speed.value='1'
    hear.checked=false
    play.disabled=true
    play.textContent='Play'
    $('#historyInfo').textContent='Build '+data.build+' · '+(data.source==='phone'?'Original live run':'Saved reanalysis')+
      ' · '+frames.length+' samples · '+taps.length+(taps.length===1?' tap':' taps')
    warning.textContent=data.truncated?'Log limits reached. Some entries may be missing.':''
    panel.showModal()
    media.src=clip.url
    media.playbackRate=1
    render(0)
  }}
}

function impactTarget(element,callback){
  element.dataset.impact=''
  element.tabIndex=0
  element.setAttribute('role','button')
  element.setAttribute('aria-label','Mark impact on video')
  element.addEventListener('keydown',e=>{
    if((e.key==='Enter'||e.key===' ') && !e.repeat){e.preventDefault();callback(null)}
  })
  element.addEventListener('click',e=>{
    if(!e.detail)return callback(null)
    const rect=element.getBoundingClientRect()
    const normal=n=>Math.max(0,Math.min(1,Math.round(n*10000)/10000))
    callback({x:normal((e.clientX-rect.left)/rect.width),y:normal((e.clientY-rect.top)/rect.height)})
  })
}

function makeImpact(run,time,source,point){
  const key=time.videoMs===null?'elapsedMs':'videoMs'
  const near=row=>Number.isFinite(row[key]) && row[key]<=time[key] && row[key]>=time[key]-3000
  const frame=run.tracking.findLast(near)
  const taps=run.tapping.filter(near)
  return {...time,source,point,markedAt:new Date().toISOString(),
    leadInMs:3000,frameMs:frame?.[key]??null,side:frame?.side??null,reason:frame?.reason??null,
    tapCount:taps.length,lastTapMs:taps.at(-1)?.[key]??null,lastTapSide:taps.at(-1)?.side??null}
}


// The admin session and a single-recording link use separate credentials.
async function reviewRequest(op,query={},headers={},body){
  const response=await fetch('./reviews.php?'+new URLSearchParams({op,...query}),{
    method:op==='status'?'GET':'POST',headers,body,cache:'no-store',redirect:'error',
    credentials:op==='shared'?'omit':'same-origin',referrerPolicy:'no-referrer'
  })
  const type=response.headers.get('content-type')||''
  if(response.ok && ['download','shared'].includes(op) && type.startsWith('application/zip')){
    if(Number(response.headers.get('content-length'))>180*1048576)throw Error('Recording too large.')
    return response.blob()
  }
  if(!type.startsWith('application/json')){
    if(op==='status')throw Error('Server setup needed. Upload reviews.php beside loader.php, then choose Check server again.')
    throw Error('Review server unavailable ('+response.status+').')
  }
  const data=await response.json()
  if(!response.ok)throw Object.assign(Error(data.error||'Review request failed.'),{status:response.status})
  return data
}
function createLibrary(history,download,prepare,canWatch){
  const panel=$('#library'),form=$('#adminLogin'),pin=$('#adminPin'),message=$('#adminMessage')
  const result=$('#shareResult'),link=$('#reviewURL'),list=$('#savedReviews'),retry=$('#retryLibrary')
  let csrf='',signed=false,busy=false,available=false,disabled=true,rows=[],idleTimer,armed=false
  const date=seconds=>new Date(seconds*1000).toLocaleString()
  function say(text,problem=false){
    message.textContent=text
    message.classList.toggle('problem',problem)
  }
  function clearLink(){
    result.hidden=true
    link.value=''
  }
  function sync(hasRecording=available,blocked=disabled){
    available=hasRecording
    disabled=blocked
    $('#uploadReview').disabled=busy || disabled
    $('#savePanel').hidden=!available
    panel.querySelectorAll('button').forEach(button=>button.disabled=busy)
    $('#savePrivate').disabled=$('#saveAndShare').disabled=busy || disabled || !signed
    pin.disabled=busy
  }
  const post=(op,query,body)=>reviewRequest(op,query,{'X-SBS-CSRF':csrf},body)
  function warn(event){event.preventDefault();event.returnValue=''}
  async function run(action){
    if(busy)return
    busy=true
    clearTimeout(idleTimer)
    sync()
    window.addEventListener('beforeunload',warn)
    try{await action()}
    catch(e){
      if(e.status===403 || (signed && e.status===401))state({})
      say(e.message,true)
      retry.hidden=!!csrf
    }finally{
      window.removeEventListener('beforeunload',warn)
      busy=false
      sync()
      clearTimeout(idleTimer)
      if(signed)idleTimer=setTimeout(()=>{
        state({})
        say('Admin session timed out. Choose Check server again to sign in.')
      },30*60*1000)
    }
  }
  const reports=window.sbsPairLog?.admin(post,run,download)
  function state(data){
    clearTimeout(idleTimer)
    signed=!!data.signedIn
    csrf=data.csrf||''
    rows=data.reviews||[]
    reports?.(signed)
    form.hidden=signed || !csrf
    $('#adminSigned').hidden=$('#adminList').hidden=!signed
    retry.hidden=!!csrf
    clearLink()
    render()
    say(signed?'View connection reports or manage recordings.':'Sign in to manage recordings.')
  }
  async function refresh(){
    state({})
    say('Checking review server…')
    state(await reviewRequest('status'))
  }
  function open(){
    if(busy)return
    panel.hidden=false
    $('#libraryTitle').focus()
    panel.scrollIntoView({block:'start'})
    run(refresh)
  }
  $('#adminTab').onclick=e=>{e.preventDefault();open()}
  $('#uploadReview').onclick=open
  $('#closeLibrary').onclick=()=>{
    pin.value=''
    panel.hidden=true
    state({})
    $('#adminTab').focus()
  }
  retry.onclick=$('#adminRefresh').onclick=()=>run(refresh)
  async function prime(){
    if(csrf || busy)return
    try{state(await reviewRequest('status'))}catch{}
  }
  function publish(){
    if(!available || busy)return
    const send=async()=>{
      if(!csrf){
        try{state(await reviewRequest('status'))}catch(e){say(e.message,true);return}
      }
      if(!signed){
        armed=true
        panel.hidden=false
        say('Sign in. The link is created as soon as you do.')
        panel.scrollIntoView({block:'nearest'})
        return
      }
      armed=false
      await save(true)
    }
    return run(send)
  }
  form.onsubmit=e=>{
    e.preventDefault()
    const body=new URLSearchParams({pin:pin.value})
    pin.value=''
    run(async()=>{
      state(await post('login',{},body))
      if(armed && signed && available){
        armed=false
        await save(true)
      }
    })
  }
  $('#adminLogout').onclick=()=>run(async()=>{
    await post('logout')
    await refresh()
    say('Signed out.')
  })
  function render(){
    list.replaceChildren()
    if(!rows.length)list.textContent='No recordings saved yet.'
    for(const row of rows){
      const {id}=row,shared=row.expires>Date.now()/1000
      const article=document.createElement('article'),title=document.createElement('strong')
      const info=document.createElement('p'),actions=document.createElement('div')
      article.dataset.recording=id
      title.textContent=date(row.saved)+' · Build '+row.build+' · '+(row.source==='phone'?'Phone':'Replay')
      info.textContent=(row.size/1048576).toFixed(2)+' MB · Impact markers '+row.impacts+
        (shared?' · Link expires '+date(row.expires):' · Private')
      actions.className='row'
      function button(text,action,remove=false){
        const el=document.createElement('button')
        el.textContent=text
        if(remove)el.className='remove'
        el.onclick=()=>run(action)
        actions.append(el)
      }
      const fetchZip=()=>post('download',{id})
      button('Review',async()=>{
        if(!canWatch())throw Error('Stop live analysis and recording before reviewing.')
        say('Loading recording…')
        const {blob,recorded}=await readReview(await fetchZip())
        if(!canWatch())throw Error('Stop analysis before reviewing.')
        say(recorded.reviewNote?'Saved note — '+recorded.reviewNote:'Viewing saved recording.')
        history.open({recorded,url:URL.createObjectURL(blob)},true)
      })
      button('Download ZIP',async()=>download(await fetchZip(),'sight-by-sound-'+id+'.zip'))
      button(shared?'Replace link':'Create link',async()=>{
        if(!shared || confirm('Replace the current link? The old one will stop working.'))await share(row)
      })
      if(shared)button('Revoke link',async()=>{
        await post('revoke',{id})
        row.expires=0
        clearLink()
        render()
        say('Link revoked. This recording is private.')
      })
      button('Delete recording',async()=>{
        if(!confirm('Delete this recording and its logs from the server? Its link will stop working.'))return
        await post('delete',{id})
        rows=rows.filter(item=>item.id!==id)
        clearLink()
        render()
        say('Recording deleted.')
      },true)
      article.append(title,info,actions)
      list.append(article)
    }
  }
  async function share(row){
    clearLink()
    const {token,expires}=await post('share',{id:row.id})
    row.expires=expires
    render()
    const url=new URL('./index.html?review&v='+appBuild,location.href)
    url.hash=row.id+'.'+token
    link.value=url.href
    $('#shareExpiry').textContent='Stays until you press Delete recording. Unused links expire '+date(expires)+'.'
    result.hidden=false
    panel.hidden=false
    say('Copy this link. The recording stays on the server until you delete it here.')
    result.scrollIntoView({block:'nearest'})
  }
  $('#copyReviewLink').onclick=async()=>{
    try{
      await navigator.clipboard.writeText(link.value)
      say('Link copied. Delete the recording in Admin when the review is finished.')
    }catch{
      link.focus()
      link.select()
      say('Copy the selected link and paste it into the chat.')
    }
  }
  async function save(createLink){
    clearLink()
    say('Preparing video and logs…')
    const zip=await prepare()
    const {id}=await post('begin',{size:zip.size})
    let row
    try{
      for(let offset=0;offset<zip.size;){
        say('Uploading video and logs · '+Math.floor(offset*100/zip.size)+'%')
        const chunk=zip.slice(offset,offset+1048576,'application/octet-stream')
        const reply=await post('chunk',{id,offset},chunk)
        if(reply.offset!==offset+chunk.size)throw Error('Incomplete upload.')
        offset=reply.offset
      }
      say('Checking uploaded recording…')
      row=(await post('finish',{id})).review
    }catch(e){
      await post('cancel',{id}).catch(()=>{})
      throw e
    }
    rows.unshift(row)
    render()
    if(createLink)await share(row)
    else say('Saved privately. Press Delete recording when you are finished with it.')
  }
  $('#savePrivate').onclick=()=>run(()=>save(false))
  $('#saveAndShare').onclick=()=>run(()=>save(true))
  if(params.has('admin'))queueMicrotask(open)
  if(lab)queueMicrotask(prime)
  return {sync,clearLink,publish,prime}
}

async function openSharedReview(){
  document.querySelector('main').hidden=true
  $('#sharedView').hidden=false
  document.title='Sight by Sound · Shared recording'
  window.addEventListener('hashchange',()=>location.reload())
  const message=$('#shareMessage')
  try{
    const key=/^#([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(location.hash)
    if(!key)throw Error('Incomplete link. Ask the sender for the full review link.')
    const zip=await reviewRequest('shared',{id:key[1]},{'X-SBS-Link':key[2]})
    const {blob,recorded}=await readReview(zip)
    const history=createHistory()
    function watch(){history.open({recorded,url:URL.createObjectURL(blob)},true)}
    $('#watchShared').onclick=watch
    $('#downloadShared').onclick=()=>{
      const anchor=document.createElement('a')
      anchor.href=URL.createObjectURL(zip)
      anchor.download='sight-by-sound-review.zip'
      anchor.click()
      setTimeout(()=>URL.revokeObjectURL(anchor.href),60000)
    }
    message.textContent='Build '+recorded.build+' · '+recorded.tracking.length+' samples · '+
      recorded.impacts.length+' impact markers · '+recorded.tapping.length+' scheduled taps.\n'+
      'Lines and shapes are drawn when this recording contains them.\n'+
      'Timing is approximate. Scheduled taps cannot confirm headphone delivery.'+
      (recorded.reviewNote?'\nSaved note — '+recorded.reviewNote:'')
    $('#sharedActions').hidden=false
    watch()
  }catch(e){message.textContent=e.message}
}
