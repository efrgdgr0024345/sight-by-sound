import {W,H,tracks,expansion,cue} from './motion.js'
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
  try{
    audio=new AudioContext()
    await audio.resume()
    if(id!==session)return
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
    status.textContent='Waiting for rear camera…'
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{exact:'environment'}},audio:false})
    if(id!==session){stream.getTracks().forEach(t=>t.stop());return}
    video.srcObject=stream
    stream.getVideoTracks()[0].onended=()=>{if(id===session)stop('Camera disconnected. Test stopped.')}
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
        ctx.drawImage(video,0,0,W,H)
        const rgba=ctx.getImageData(0,0,W,H).data
        const frame=new Uint8Array(W*H)
        for(let i=0;i<frame.length;i++)frame[i]=rgba[i*4+1]
        if(previous){
          const points=tracks(previous,frame)
          const raw=expansion(points,(now-stamp)/1000)
          levels=raw.map((v,i)=>v*.65+levels[i]*.35)
          const peak=Math.max(...levels)
          const zone=peak>.08?levels.indexOf(peak):-1
          const state=zone>=0?'Growth on screen · '+tests[zone].textContent:
            points.length<15?'Few features to track':'Watching for growth'
          if(status.textContent!==state)status.textContent=state
          target=zone; intensity=peak
        }
        previous=frame;stamp=now
      }catch{stop('Camera analysis failed. Test stopped.')}
    },150)
  }catch{
    if(id===session)stop(side<0?'Start failed. Check HTTPS, rear camera, permissions and audio.':'Audio unavailable.')
  }
}
tests.forEach((button,i)=>button.onclick=()=>start(i))
$('#camera').onclick=()=>start(-1)
$('#stop').onclick=()=>stop()
document.onvisibilitychange=()=>{if(document.hidden)stop('Page hidden. Test stopped.')}
window.onpagehide=()=>stop()
