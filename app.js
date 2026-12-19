import {boxState,motionBuild,W,H,tracks,cue,contours,createDetector,createBoxTracker} from './motion.js?v=16'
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
const trace=window.tapTrace
const params=new URLSearchParams(location.search)
const lab=params.has('laboratory'),sender=!lab && params.has('camera')
let remoteStream=null
let comparing=false
function modeLabel(){
  return frequency.value+' Hz · '+(strong.checked?'Sustained':'Original')
}
let resumeTimer, tapCount=0, muteTimer
const liveTaps=$('#liveTaps')
function showLiveSettings(){
  liveTaps.textContent=modeLabel()+' · '+(Number(volume.value)?volume.value+'% volume':'Muted')+
    ' · Live taps scheduled: '+tapCount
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
  if(!viewer.classList.contains('expanded') || !video.videoHeight)return
  const ratio=video.videoWidth/video.videoHeight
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
video.addEventListener('resize',fitCamera)
new ResizeObserver(fitCamera).observe(stageArea)

function stop(message='Stopped'){
  comparing=false
  toneState.textContent=modeLabel()
  clearTimeout(tapReset)
  clearTimeout(muteTimer)
  if(cameraActive){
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
  $('#processing').hidden=true
  if(lab){
    $('#labStart').disabled=false
    $('#preview').hidden=!remoteStream
  }
  cameraActive=false
  $('#actual').textContent='Camera off'
  video.style.transform=''
  session++
  clearInterval(timer)
  clearInterval(tapTimer)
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
  if(cameraActive)showLiveSettings()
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
  if(cameraActive)start(-1)
}
updateMode()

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
function objectBoxes(model,mirror){
  // Bound inference textures even when a phone supplies a high-resolution feed.
  const scale=Math.min(1,480/Math.max(video.videoWidth,video.videoHeight))
  const width=Math.round(video.videoWidth*scale),height=Math.round(video.videoHeight*scale)
  if(input.width!==width || input.height!==height){input.width=width;input.height=height}
  inputCtx.drawImage(video,0,0,width,height)
  const sx=W/width,sy=H/height
  return model.detect(input).detections.map(({boundingBox:b,categories})=>{
    const x=(b.originX+b.width/2)*sx
    return {kind:categories[0].categoryName,x:mirror?W-x:x,
      y:(b.originY+b.height/2)*sy,w:b.width*sx,h:b.height*sy}
  })
}

async function start(side,compare=false){
  stop('Starting audio…')
  comparing=compare
  if(compare)toneState.textContent='Starting '+modeLabel()
  const id=session
  cameraActive=side<0
  if(cameraActive)cameraEvent('Build '+appBuild+' · Starting '+mode.value+' · '+navigator.userAgent.slice(0,180))
  let stage='audio'
  try{
    trace('Web Audio requested',{mode:cameraActive?'camera':tests[side].textContent,
      gesture:navigator.userActivation?.isActive,route:sink?'selected':'system',volume:volume.value})
    const Context=window.AudioContext || window.webkitAudioContext
    audio=new Context()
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
    if(lab && !remoteStream?.active)return stop('Pair the phone first.')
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
    const mirror=facing==='user'
    video.style.transform=mirror?'scaleX(-1)':''
    $('#actual').textContent=lab?'Phone camera · Direct video':(track.label || source.selectedOptions[0].textContent)+
      (mirror?' · Mirrored':' · Unmirrored')
    refreshDevices()
    track.onended=()=>{if(id===session)stop('Camera disconnected. Test stopped.')}
    let interrupted=false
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
    if(id!==session)return
    field.classList.add('live')
    expand.disabled=false
    cameraEvent('Video playing '+video.videoWidth+'x'+video.videoHeight)
    let objects=mode.value==='objects'
    let model,slowFrames=0,target=-1,intensity=0
    function fallback(message,error){
      objects=false
      target=-1
      intensity=0
      signal(-1,0)
      overlay.clearRect(0,0,W,H)
      approachMeter.textContent='Approach 0%'
      mode.value='motion'
      updateMode()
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
        cameraEvent('Detector ready · Waiting for first inference')
      }catch(error){
        if(id!==session)return
        fallback('Object detector could not start.',error)
      }
      clearTimeout(resumeTimer)
    }else startDepth()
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
    let previous, stamp, updated=performance.now(), time=-1
    tapTimer=setInterval(()=>{
      if(id!==session)return
      if(interrupted){target=-1;resetTracking=true}
      signal(performance.now()-updated>350?-1:target,intensity,reason)
    },20)
    timer=setInterval(()=>{
      try{
        const now=performance.now()
        if(id!==session)return
        if(interrupted)return
        if(resetTracking || now-updated>500){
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
        updated=now;time=video.currentTime
        let points=[],boxes,decision
        if(objects){
          try{boxes=objectBoxes(model,mirror)}
          catch(error){return fallback('Object detection failed.',error)}
          if(performance.now()-now>500){
            if(++slowFrames>=3)return fallback('Object detection too slow.')
            target=-1
            $('#decision').textContent='Quiet · Late frame discarded'
            approachMeter.textContent='Approach 0%'
            $('#stats').textContent='Waiting for a fresh frame'
            updated=performance.now()
            status.textContent='Waiting for faster detection. Try Motion and outlines if this continues.'
            overlay.clearRect(0,0,W,H)
            return
          }
          slowFrames=0
          decision=trackBoxes(boxes,now)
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
        if(lab){
          frames++
          work+=performance.now()-now
          if(now-batchStart>=1000){
            $('#processing').textContent=(objects?'Object boxes':'Motion')+' · '+(1000*frames/(now-batchStart)).toFixed(1)+
              ' fps analysed · '+Math.round(work/frames)+' ms/frame'
            frames=work=0
            batchStart=now
          }
        }
        if(decision){
          if(firstFrame){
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
        }
      }catch(error){cameraEvent('Analysis error · '+error.name);trace('Camera analysis failed',{},error);stop('Camera analysis failed. Test stopped.')}
    },150)
  }catch(error){
    if(id!==session)return
    trace('Startup failed',{stage,state:audio?.state},error)
    if(cameraActive)cameraEvent(stage+' · '+error.name)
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
document.onvisibilitychange=()=>{if(document.hidden)stop('Page hidden. Test stopped.')}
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
  if(!$('#ai').checked || !video.srcObject)return
  function fail(){
    stopDepth()
    $('#depthState').textContent='Depth unavailable. Motion and edges still active.'
  }
  try{
    worker=new Worker(new URL('./motion.js?v=16',import.meta.url),{type:'module'})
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
    if(objects)continue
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
const appBuild=16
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
if(!document.querySelector('main').hidden){
  window.addEventListener('pageshow',checkBuild)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkBuild()})
}

// The two-device experiment shares the original installer and analysis pipeline.
if((sender || lab) && !params.has('project'))setupLink()
function setupLink(){
  const pair=$('#pairButton'),leave=$('#unlink'),join=$('#joinCode'),quality=$('#quality')
  const state=$('#linkState'),code=$('#pairCode'),verify=$('#verify'),share=$('#sendVideo')
  const preview=document.createElement('video'),stats=$('#transport'),analyse=$('#labStart')
  preview.muted=true
  preview.playsInline=true
  preview.id='preview'
  preview.hidden=true
  $('#previewSlot').append(preview)
  $('#pair').hidden=false
  $('#hostSetup').hidden=!lab
  $('#phoneSetup').hidden=!sender
  $('#localInfo').hidden=true
  $('#workbench').hidden=sender
  $('#links').children[lab?1:2].setAttribute('aria-current','page')
  document.title=(lab?'Laptop lab':'Phone camera')+' · Sight by Sound'
  if(lab){
    $('#aim').textContent='Aim the phone’s rear camera at the test area. Stop pauses analysis. Disconnect ends sharing.'
    $('#privacy').textContent='The phone sends video directly to this browser for processing. Keep both pages visible.'
    source.hidden=$('label[for=source]').hidden=true
    $('#camera').textContent='Analyse phone'
    $('#camera').disabled=true
  }
  const action=lab?'Create code':'Pair camera'
  pair.textContent=action
  let current=null,library
  function loadPeer(){
    if(!library)library=new Promise((resolve,reject)=>{
      const script=document.createElement('script')
      script.src='https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js'
      script.integrity='sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu'
      script.crossOrigin='anonymous'
      script.onload=resolve
      script.onerror=()=>{library=null;reject(new Error('Cannot load pairing software. Check internet access.'))}
      document.head.append(script)
    })
    return library
  }
  function disconnect(message){
    const link=current
    if(!link)return
    current=null
    clearInterval(link.meter)
    if(link.callback!=null)preview.cancelVideoFrameCallback?.(link.callback)
    clearTimeout(link.deadline)
    remoteStream=null
    if(lab && cameraActive)stop('Phone disconnected. Analysis stopped.')
    link.outgoing?.stop()
    link.local?.getTracks().forEach(t=>t.stop())
    link.call?.close()
    link.peer?.destroy()
    preview.srcObject=null
    preview.hidden=verify.hidden=share.hidden=code.hidden=leave.hidden=stats.hidden=analyse.hidden=true
    if(lab)$('#camera').disabled=true
    quality.disabled=join.disabled=pair.hidden=false
    code.textContent=$('#matchCode').textContent=join.value=''
    state.textContent=message
  }
  leave.onclick=()=>disconnect('Disconnected. Create a new code to reconnect.')
  window.addEventListener('pagehide',()=>disconnect('Disconnected.'))
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)disconnect('Page hidden. Pair again to resume.')
  })
  analyse.onclick=()=>{
    state.textContent='Direct connection · Disconnect here to end video sharing.'
    verify.hidden=true
    start(-1)
    $('#viewer').scrollIntoView({block:'center'})
  }
  function deadline(link,ms,message){
    clearTimeout(link.deadline)
    link.deadline=setTimeout(()=>{if(current===link)disconnect(message)},ms)
  }
  // Compare the two negotiated DTLS identities before enabling camera pixels.
  async function showDigits(link,pc){
    const fingerprints=[pc.localDescription,pc.remoteDescription].map(d=>
      d.sdp.match(/^a=fingerprint:sha-256 ([0-9a-f:]+)/im)[1].toUpperCase()).sort()
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprints.join('|')))
    if(current!==link)return
    const digits=new DataView(hash).getUint32(0)%1000000
    $('#matchCode').textContent=String(digits).padStart(6,'0')
    verify.hidden=false
    share.hidden=!sender
    state.textContent=lab?'Connected. Confirm the digits on your phone, then start analysis when video appears.':
      'Preview only. Check the digits before sharing.'
    if(lab){
      analyse.hidden=$('#camera').disabled=!remoteStream
      clearTimeout(link.deadline)
    }else deadline(link,300000,'Confirmation expired. Pair again.')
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
    verify.hidden=share.hidden=true
    state.textContent='Sharing rear camera · Keep this page visible.'
  }
  function monitor(link,call){
    link.call=call
    const pc=call.peerConnection
    const end=()=>{if(current===link)disconnect('Connection ended. Pair again.')}
    call.on('close',end)
    call.on('error',end)
    call.on('stream',stream=>{
      if(current!==link || !lab || remoteStream)return
      if(stream.getAudioTracks().length || stream.getVideoTracks().length!==1)return end()
      remoteStream=stream
      preview.srcObject=stream
      preview.hidden=false
      preview.play().catch(end)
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
      if(!verify.hidden)analyse.hidden=$('#camera').disabled=false
    })
    function change(){
      if(current!==link)return
      if(['failed','closed','disconnected'].includes(pc.connectionState))return end()
      if(pc.connectionState==='connected' && !link.connected){
        link.connected=true
        showDigits(link,pc).catch(end)
      }
    }
    pc.addEventListener('connectionstatechange',change)
    change()
    code.hidden=true
    state.textContent='Connecting directly…'
    deadline(link,30000,'No direct video path. Check the hotspot or try the same Wi-Fi network on both devices.')
  }
  pair.onclick=async()=>{
    if(current)return
    const pin=lab?String(crypto.getRandomValues(new Uint32Array(1))[0]%1000).padStart(3,'0'):
      join.value.replace(/\s/g,'')
    if(!/^\d{3}$/.test(pin)){
      state.textContent='Enter all three digits shown on the laptop.'
      join.focus()
      return
    }
    const link=current={}
    pair.hidden=quality.disabled=join.disabled=true
    leave.hidden=false
    state.textContent='Contacting pairing service…'
    deadline(link,25000,'Pairing timed out. Check internet access and try again.')
    try{
      await loadPeer()
      if(current!==link)return
      if(sender){
        state.textContent='Allow access to your rear camera.'
        const height=Number(quality.value)
        const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
          facingMode:{exact:'environment'},height:{ideal:height},width:{ideal:height===480?640:height*16/9},
          frameRate:{ideal:height===480?15:height===360?12:20}}})
        if(current!==link){stream.getTracks().forEach(t=>t.stop());return}
        link.local=stream
        const track=stream.getVideoTracks()[0]
        track.onended=()=>{if(current===link)disconnect('Camera stopped. Pair again.')}
        preview.srcObject=stream
        preview.hidden=false
        await preview.play()
        if(current!==link)return
        link.outgoing=track.clone()
        link.outgoing.enabled=false
      }
      const room='sbs-lab-test-'+pin
      const peer=link.peer=new window.Peer(lab?room:'sbs-cam-'+crypto.randomUUID(),{
        host:'0.peerjs.com',port:443,secure:true,config:{iceServers:[]},debug:0
      })
      peer.on('error',error=>{
        if(current!==link || link.connected)return
        if(lab && error.type==='unavailable-id')return disconnect('Code already in use. Choose Create code to try another.')
        disconnect(error.type==='peer-unavailable'?'Laptop code unavailable. Check the digits or create a new code.':
          'Pairing failed. Check the network and create a fresh code.')
      })
      peer.on('connection',channel=>channel.close())
      peer.on('call',call=>{
        if(current!==link || !lab || link.call){call.close();return}
        try{
          call.answer()
          monitor(link,call)
        }catch{disconnect('Video connection failed. Pair again.')}
      })
      peer.on('open',()=>{
        if(current!==link)return
        if(lab){
          code.textContent=pin
          code.hidden=false
          state.textContent='Waiting for the phone…'
          deadline(link,300000,'Code expired. Create a new code.')
        }else{
          try{monitor(link,peer.call(room,new MediaStream([link.outgoing])))}
          catch{disconnect('Video connection failed. Pair again.')}
        }
      })
    }catch(error){
      if(current===link)disconnect(error.name==='NotAllowedError'?'Camera access denied. Allow it in site settings.':
        'Could not start pairing. Check rear camera access and the internet connection.')
    }
  }
}
