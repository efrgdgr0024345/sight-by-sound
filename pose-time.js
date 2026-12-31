// Transient, monotonic milliseconds only. No location, wall time or stored sensor history.
const wrap=angle=>((angle+540)%360)-180
export function turned(a,b,limit=3){
  if(!a || !b)return false
  return a[3]!==b[3] || a[4]!==b[4] ||
    Math.hypot(wrap(b[0]-a[0]),wrap(b[1]-a[1]),b[2]-a[2])>limit
}

// Samples are oldest first. Never blend across a screen change, reference
// switch, discontinuity or long sensor gap. Angles can straddle north.
export function attitudeAt(samples,time){
  if(!Number.isFinite(time))return null
  let left
  for(const right of samples){
    if(right.time<time){left=right;continue}
    if(right.time===time)return right.axes
    if(!left)return right.time-time<=60?right.axes:null
    const gap=right.time-left.time
    if(gap>160 || turned(left.axes,right.axes,35)){
      if(time-left.time<=20)return left.axes
      if(right.time-time<=20)return right.axes
      return null
    }
    const a=left.axes,b=right.axes,t=(time-left.time)/gap
    return [(a[0]+t*wrap(b[0]-a[0])+360)%360,wrap(a[1]+t*wrap(b[1]-a[1])),
      a[2]+t*(b[2]-a[2]),a[3],a[4]]
  }
  return left && time-left.time<=75?left.axes:null
}

// A verified lab replies to a poll with its local send time. The phone
// echoes that value and its own receipt time on the next poll. Subtract
// time spent waiting for that poll, then use the lowest-delay recent pair.
export function peerClock(){
  let sent=[],offsets=[]
  return {
    ping(now){
      sent=sent.filter(t=>now-t<1000).slice(-7)
      sent.push(now)
      return now
    },
    align(echo,phone,now){
      offsets=offsets.filter(s=>now-s.time<3000)
      if(Array.isArray(echo) && echo.length===2 && echo.every(Number.isFinite)){
        const [send,receive]=echo,index=sent.indexOf(send)
        if(index>=0){
          sent.splice(0,index+1)
          const wait=phone-receive,rtt=now-send-wait
          if(wait>=0 && wait<700 && rtt>=0 && rtt<=100)
            offsets.push({time:now,rtt,offset:(send-receive+now-phone)/2})
        }
      }
      const best=offsets.reduce((a,b)=>!a||b.rtt<=a.rtt?b:a,null)
      if(!best)return null
      const aligned=phone+best.offset
      return aligned<=now+50 && now-aligned<200?aligned:null
    }
  }
}

// captureTime on a received WebRTC frame is estimated by the browser in
// the receiver's time domain. Never substitute receipt time for remote capture.
export function frameTime(meta,now,remote){
  if(meta && Number.isFinite(meta.seen) && now>=meta.seen && now-meta.seen<=180){
    if(Number.isFinite(meta.capture) && meta.capture<=now && now-meta.capture<750)return meta.capture
    if(!remote && meta.capture==null)return meta.seen
  }
  return remote || meta?null:now
}

export function watchVideo(video,onFrame){
  let current,handle,stopped=false
  function sample(now,meta){
    if(stopped)return
    current={seen:now,capture:meta.captureTime}
    schedule()
    onFrame?.(now)
  }
  function schedule(){
    try{handle=video.requestVideoFrameCallback(sample)}
    catch{current=handle=null}
  }
  if(video.requestVideoFrameCallback)schedule()
  return {
    at:(now,remote)=>frameTime(current,now,remote),
    stop(){
      stopped=true
      if(handle!=null)try{video.cancelVideoFrameCallback?.(handle)}catch{}
      current=null
    }
  }
}
