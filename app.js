import {W,H,tracks,expansion,cue,directionFor} from './motion.js?v=2'
const $=s=>document.querySelector(s)
const video=$('video'), status=$('#status'), volume=$('#volume'), growth=$('#growth')
const zones=[...document.querySelectorAll('.zone')]
const tests=[...document.querySelectorAll('#tests button')]
const canvas=document.createElement('canvas')
canvas.width=W; canvas.height=H
const ctx=canvas.getContext('2d',{willReadFrequently:true})
let audio, timer, pulseTimer, session=0, last=0, direction=-1
function labels(){
  $('#vol').value=volume.value+'%'
  $('#speed').value=growth.value+'%'
}
volume.oninput=growth.oninput=labels
labels()

function stop(message='Stopped'){
  cameraActive=false
  $('#actual').textContent='Camera off'
  video.style.transform=''
  session++
  clearInterval(timer)
  clearInterval(pulseTimer)
  video.srcObject?.getTracks().forEach(track=>track.stop())
  video.srcObject=null
  audio?.close()
  audio=null
  direction=-1
  tests.forEach(b=>b.setAttribute('aria-pressed','false'))
  zones.forEach(z=>z.classList.remove('active'))
  status.textContent=message
}
function signal(side,level){
  zones.forEach((z,i)=>z.classList.toggle('active',i===side))
  if(side<0){direction=-1;return}
  const {interval,gain}=cue(level)
  const now=audio.currentTime
  if(now-last<(direction===side?interval/1000:.15) && direction!==-1)return
  if(!cameraActive && Number(volume.value)>0){
    heard.add(side)
    confirmAudio.disabled=!(heard.has(0) && heard.has(2))
  }
  last=now
  direction=side
  const tone=audio.createOscillator(), envelope=audio.createGain(), pan=audio.createStereoPanner()
  tone.frequency.value=330
  pan.pan.value=side-1
  envelope.gain.setValueAtTime(0,now)
    .linearRampToValueAtTime(gain*volume.value/100,now+.015)
    .linearRampToValueAtTime(0,now+.105)
  tone.connect(envelope).connect(pan).connect(audio.destination)
  tone.start(now);tone.stop(now+.11)
}
async function start(side){
  stop('Starting audio…')
  const id=session
  cameraActive=side<0
  let stage='audio'
  try{
    audio=new AudioContext()
    await audio.resume()
    if(id!==session)return
    if(sink){
      stage='output'
      await audio.setSinkId(sink)
      if(id!==session)return
    }
    audio.onstatechange=()=>{
      if(id===session && audio.state!=='running')stop('Audio interrupted. Test stopped.')
    }
    if(side>=0){
      tests[side].setAttribute('aria-pressed','true')
      status.textContent='Testing '+tests[side].textContent.toLowerCase()
      const end=performance.now()+10000
      timer=setInterval(()=>performance.now()>=end?stop('Test complete'):signal(side,growth.value/100),25)
      return
    }
    stage='camera'
    if(!devices?.getUserMedia)return stop('Camera unavailable. Open this page over HTTPS in Safari or Chrome.')
    const choice=source.value
    const constraints=choice==='default'?true:choice.startsWith('id:')?
      {deviceId:{exact:choice.slice(3)}}:{facingMode:{exact:choice}}
    status.textContent='Waiting for camera permission…'
    const stream=await devices.getUserMedia({video:constraints,audio:false})
    if(id!==session){stream.getTracks().forEach(t=>t.stop());return}
    video.srcObject=stream
    const track=stream.getVideoTracks()[0]
    const facing=track.getSettings().facingMode || choice
    const mirror=facing==='user'
    video.style.transform=mirror?'scaleX(-1)':''
    $('#actual').textContent=(track.label || source.selectedOptions[0].textContent)+
      (mirror?' · Mirrored':' · Unmirrored')
    refreshDevices()
    track.onended=()=>{if(id===session)stop('Camera disconnected. Test stopped.')}
    track.onmute=()=>{if(id===session)stop('Camera interrupted. Test stopped.')}
    await video.play()
    if(id!==session)return
    let target=-1, intensity=0
    pulseTimer=setInterval(()=>signal(target,intensity),20)
    let previous, stamp, updated=performance.now(), time=-1, levels=[0,0,0]
    timer=setInterval(()=>{
      try{
        const now=performance.now()
        if(now-updated>1200)return stop('Camera stalled. Test stopped.')
        if(video.currentTime===time || video.readyState<2){
          if(now-updated>350)target=-1
          return
        }
        updated=now;time=video.currentTime
        ctx.setTransform(mirror?-1:1,0,0,1,mirror?W:0,0)
        ctx.drawImage(video,0,0,W,H)
        const rgba=ctx.getImageData(0,0,W,H).data
        const frame=new Uint8Array(W*H)
        for(let i=0;i<frame.length;i++)frame[i]=(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])/4
        if(previous){
          const points=tracks(previous,frame)
          const raw=expansion(points,(now-stamp)/1000)
          levels=raw.map((v,i)=>v*.65+levels[i]*.35)
          const peak=Math.max(...levels)
          const zone=directionFor(levels)
          const state=zone>=0?'Growth on screen · '+tests[zone].textContent:
            points.length<15?'Few features to track':'Watching for growth'
          if(status.textContent!==state)status.textContent=state
          target=zone; intensity=peak
        }
        previous=frame;stamp=now
      }catch{stop('Camera analysis failed. Test stopped.')}
    },150)
  }catch(error){
    if(id!==session)return
    if(stage==='audio')return stop('Audio unavailable. Check your browser audio settings.')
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
  try{ list=await devices.enumerateDevices() }catch{}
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
      sink=device.deviceId
      selectedLabel=device.label
      await refreshDevices()
    }catch{
      output.textContent='Output selection cancelled or unavailable. Check system settings.'
    }
  }
}
devices?.addEventListener?.('devicechange',()=>{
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
