// Optional, per-camera permission. Position and compass readings are never
// included in diagnostics, review recordings or downloaded point snapshots.
const range=(x,lo,hi)=>Number.isFinite(x) && x>=lo && x<=hi
export function readFix(value){
  if(!value || !range(value.lat,-90,90) || !range(value.lon,-180,180) ||
     !range(value.accuracy,.01,100) || !range(value.age,0,8000))return null
  const {lat,lon,accuracy,age,heading}=value
  return {lat,lon,accuracy,age,heading:range(heading,0,359.999999)?heading:null}
}

// Horizontal projection of the rear optical axis (-device Z) in east/north
// coordinates. Course over ground is not the direction a camera faces.
export function bearing(event){
  const rad=Math.PI/180
  if(!range(event.beta,-180,180) || !range(event.gamma,-90,90))return null
  const b=event.beta*rad,g=event.gamma*rad
  const e=-Math.sin(g),n=Math.sin(b)*Math.cos(g)
  if(Math.hypot(e,n)<.32)return null
  if(event.webkitCompassHeading!=null)
    return range(event.webkitCompassHeading,0,360) && range(event.webkitCompassAccuracy,0,30)?event.webkitCompassHeading%360:null
  if(!event.absolute || !range(event.alpha,0,360))return null
  return (Math.atan2(e,n)/rad-event.alpha+720)%360
}

export function observeLocation(status){
  let watch,stopped=false,position,angle,seen
  const notify=text=>{if(!stopped && status.textContent!==text)status.textContent=text}
  const onAngle=e=>{
    const value=bearing(e)
    if(value!==null || e.absolute || 'webkitCompassHeading' in e){
      angle=value
      seen=performance.now()
    }
  }
  function listen(){
    if(stopped)return
    for(const type of ['deviceorientationabsolute','deviceorientation'])window.addEventListener(type,onAngle)
  }
  notify('Waiting for location. Visual mapping continues.')
  try{
    const api=window.DeviceOrientationEvent
    if(api?.requestPermission)api.requestPermission(true).then(v=>{if(v==='granted')listen()}).catch(()=>{})
    else listen()
  }catch{}
  try{
    watch=navigator.geolocation.watchPosition(p=>{
      if(stopped)return
      const {latitude:lat,longitude:lon,accuracy}=p.coords
      position={lat,lon,accuracy,time:p.timestamp}
    },()=>{position=null;notify('Location unavailable. Visual mapping continues.')},
    {enableHighAccuracy:true,maximumAge:2000,timeout:12000})
  }catch{notify('Location unavailable. Visual mapping continues.')}
  return {
    sample(rear){
      if(stopped || !position)return null
      const fix=readFix({...position,age:Date.now()-position.time,
        heading:rear && performance.now()-seen<1500?angle:null})
      notify(fix?'Location ±'+Math.ceil(fix.accuracy)+' m · '+(fix.heading===null?'Heading unknown':Math.round(fix.heading)%360+'°'):
        'Waiting for a fresh location. Visual mapping continues.')
      return fix
    },
    stop(){
      stopped=true
      for(const type of ['deviceorientationabsolute','deviceorientation'])window.removeEventListener(type,onAngle)
      if(watch!=null)try{navigator.geolocation.clearWatch(watch)}catch{}
      position=null
      status.textContent=''
    }
  }
}
