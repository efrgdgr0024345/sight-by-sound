// Optional, per-camera permission. Position and compass readings are never
// included in diagnostics, review recordings or downloaded point snapshots.
import {attitudeAt} from './pose-time.js?v=43'
export {attitudeAt,peerClock,watchVideo,turned} from './pose-time.js?v=43'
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

// Tilt is usable without a north reference. The optical axis points down
// when the screen faces the ceiling. A vertical axis has no useful azimuth.
function tiltOf(e){
  if(!range(e.beta,-180,180) || !range(e.gamma,-90,90))return null
  const rad=Math.PI/180
  return Math.asin(Math.cos(e.beta*rad)*Math.cos(e.gamma*rad))/rad
}

// Only transfer fresh, finite angles. A relative reference is useful for
// frame-to-frame turns without a compass fix or GPS.
export function readAttitude(value){
  if(!Array.isArray(value) || value.length!==5)return null
  const [a,b,g,s,absolute]=value
  return range(a,0,360) && range(b,-180,180) && range(g,-90,90) &&
    [0,90,180,270].includes(s) && typeof absolute==='boolean'?[a,b,g,s,absolute]:null
}

export function readTurns(rows,sent){
  if(!Number.isFinite(sent) || !Array.isArray(rows) || rows.length>24)return []
  const samples=[]
  for(const row of rows){
    if(!Array.isArray(row) || row.length!==2 || !range(row[0],0,600))return []
    const axes=readAttitude(row[1]),time=sent-row[0]
    if(!axes || (samples.length && time<=samples.at(-1).time))return []
    samples.push({time,axes})
  }
  return samples
}

export function observeLocation(useGPS=true,onTurn=()=>{}){
  const samples=[]
  const started=performance.now(),types=['deviceorientationabsolute','deviceorientation']
  let watch,stopped=false,position,gpsError,orientationError
  let tilt,tiltTime,angle,angleTime,attitude,attitudeTime
  function onAngle(e){
    const screenAngle=window.screen?.orientation?.angle??window.orientation??0
    const axes=readAttitude([e.alpha,e.beta,e.gamma,(screenAngle+360)%360,!!e.absolute])
    if(axes && (!attitude?.[4] || axes[4] || performance.now()-attitudeTime>600)){
      const now=performance.now()
      // Browsers with epoch timestamps fall back to the event arrival time.
      const time=range(e.timeStamp,0,now+1)?Math.min(e.timeStamp,now):now
      if(now-time>600 || time<=attitudeTime)return
      attitude=axes
      attitudeTime=time
      samples.push({time,axes})
      while(samples.length>120 || time-samples[0].time>1000)samples.shift()
      onTurn(axes)
    }
    const value=tiltOf(e)
    if(value!==null){
      tilt=value
      tiltTime=performance.now()
    }
    // Relative samples often arrive alongside absolute ones. They cannot
    // supply or refresh a compass heading.
    if(e.absolute || e.webkitCompassHeading!=null){
      angle=bearing(e)
      angleTime=performance.now()
    }
  }
  function listen(result){
    if(stopped)return
    if(result!=='granted'){orientationError='blocked';return}
    for(const type of types)window.addEventListener(type,onAngle)
  }
  try{
    const api=window.DeviceOrientationEvent
    if(!api)orientationError='unsupported'
    else if(api.requestPermission)api.requestPermission(useGPS).then(listen,()=>listen('denied'))
    else listen('granted')
  }catch{orientationError='blocked'}
  try{
    if(!useGPS)gpsError='off'
    else if(!navigator.geolocation)gpsError='unsupported'
    else watch=navigator.geolocation.watchPosition(p=>{
      if(stopped)return
      const {latitude:lat,longitude:lon,accuracy}=p.coords
      position={lat,lon,accuracy,time:p.timestamp}
      gpsError=null
    },error=>{
      if(stopped)return
      position=null
      gpsError=error.code===1?'blocked':error.code===3?'timeout':'missing'
    },{enableHighAccuracy:true,maximumAge:2000,timeout:12000})
  }catch{gpsError='blocked'}
  return {
    at:time=>attitudeAt(samples,time),
    recent(now){
      // Downsample high-rate devices and cap the verified data channel payload.
      const rows=[]
      for(let i=samples.length-1;i>=0 && rows.length<24;i--){
        const age=now-samples[i].time
        if(age>600)break
        if(age>=0 && (!rows.length || age-rows[0][0]>=20))rows.unshift([age,samples[i].axes])
      }
      return rows
    },
    sample(rear){
      if(stopped)return null
      const now=performance.now(),waiting=now-started<5000
      const tiltState=orientationError || (tiltTime===undefined?(waiting?'waiting':'missing'):
        now-tiltTime>=1500?'stale':'ready')
      const vertical=tiltState==='ready' && Math.cos(tilt*Math.PI/180)<.32
      const direction=!useGPS?'off':rear===null?'waiting':!rear?'lens':orientationError || (vertical?'vertical':
        angleTime===undefined?(waiting?'waiting':'missing'):
        now-angleTime>=1500?'stale':angle===null?'weak':'ready')
      const heading=direction==='ready'?angle:null
      const age=position && Date.now()-position.time
      const fix=position?readFix({...position,age,heading}):null
      const gps=gpsError || (!position?(now-started<12000?'waiting':'timeout'):
        !range(age,0,8000)?'stale':!fix?'poor':fix.accuracy>25?'coarse':'ready')
      return {fix,attitude:rear && now-attitudeTime<600?attitude:null,status:{gps,direction,tilt:tiltState},heading,
        tilt:tiltState==='ready' && rear?tilt:null}
    },
    stop(){
      stopped=true
      samples.length=0
      for(const type of types)window.removeEventListener(type,onAngle)
      if(watch!=null)try{navigator.geolocation.clearWatch(watch)}catch{}
      position=null
    }
  }
}

// Only these state codes travel alongside mapFix. Never render peer text.
const labels={
  gps:{off:'GPS off',ready:'GPS ready',waiting:'Waiting for GPS',coarse:'GPS approximate',poor:'GPS too imprecise',
    blocked:'GPS permission blocked',unsupported:'Location unavailable in this browser',
    missing:'GPS unavailable',stale:'GPS reading expired',timeout:'GPS timed out'},
  direction:{off:'Compass off',ready:'Compass ready',waiting:'Checking compass',blocked:'Compass permission blocked',
    unsupported:'Compass unsupported',missing:'No compass direction',weak:'Compass unreliable',
    stale:'Compass reading expired',vertical:'No direction at this angle',lens:'Rear camera required for direction'},
  tilt:{ready:'Tilt ready',waiting:'Checking tilt',blocked:'Tilt blocked',unsupported:'Tilt unsupported',
    missing:'No tilt reading',stale:'Tilt reading expired'}
}
export function readStatus(value){
  if(value==='off')return value
  const result={}
  for(const key of Object.keys(labels)){
    const code=value?.[key]
    if(typeof code!=='string' || !Object.hasOwn(labels[key],code))return null
    result[key]=code
  }
  return result
}

export function sensorMessage(sample,lab){
  const state=readStatus(sample?.status)
  if(!state)return 'Phone sensor status unavailable. Check the phone camera page.'
  if(state==='off')return 'GPS, compass and tilt off for mapping. '+(lab?'Enable location and compass on the phone.':'Visual mapping can still run.')
  const {gps,direction,tilt}=state
  const parts=[labels.gps[gps],labels.direction[direction],labels.tilt[tilt]]
  const tips=[]
  if(gps==='blocked')tips.push('Allow location for this site in phone settings.')
  if(['coarse','poor','missing','timeout','stale'].includes(gps))
    tips.push('Check Location Services and precise location on the phone.')
  if(direction==='vertical')tips.push('Angle the back camera a little more forward.')
  if(tilt==='blocked')tips.push('Allow motion and orientation for this site.')
  else if(direction==='weak')tips.push('Keep the phone away from magnets.')
  else if(direction==='missing' || tilt==='missing' || tilt==='stale' || direction==='stale')
    tips.push('Check motion access and keep the camera page visible.')
  if(gps==='blocked' || tilt==='blocked')tips.push('Toggle the map setting on the camera device to retry.')
  if(direction==='ready' && !sample.fix)tips.push('Saving direction needs a location fix.')
  return [parts.join(' · ')+'.',...tips].join(' ')
}

export function sensorNumbers(sample){
  const values=[]
  if(sample?.fix)values.push('Location ±'+Math.ceil(sample.fix.accuracy)+' m')
  if(sample?.attitude)values.push('Rotation active')
  const heading=sample?.heading??sample?.fix?.heading
  if(Number.isFinite(heading))values.push('Direction '+Math.round(heading)%360+'°')
  if(Number.isFinite(sample?.tilt)){
    const deg=Math.round(sample.tilt)
    values.push(deg?'Tilt '+Math.abs(deg)+'° '+(deg>0?'down':'up'):'Level')
  }
  return values.join(' · ')
}
