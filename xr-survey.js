// WebXR owns camera and inertial tracking. Only metric surface hits leave this adapter.
import {schema,alignment,readSurvey} from './world-map.js?v=31'

const xyz = p => [p.x,p.y,p.z]

// A vertical surface could also be a cupboard or window. Keep it provisional.
export function surfaceSegment(plane, matrix) {
  if (plane.orientation !== 'vertical' || plane.polygon.length < 3) return null
  const points = Array.from(plane.polygon, p => [0,1,2].map(i =>
    matrix[i]*p.x + matrix[4+i]*p.y + matrix[8+i]*p.z + matrix[12+i]))
  const range = i => Math.max(...points.map(p=>p[i])) - Math.min(...points.map(p=>p[i]))
  if (range(1)<.6 || Math.max(range(0),range(2))<.5) return null
  const axis = range(0)>range(2)?0:2
  points.sort((a,b)=>a[axis]-b[axis])
  const point=points[0],end=points.at(-1)
  // Retain high boundary points even when the footprint endpoints are near the floor.
  const vertices=points.slice(1,-1).sort((a,b)=>b[1]-a[1]).slice(0,12)
  return {point,end,vertices}
}

export async function scanRoom(room, overlay, {sweep=false}={}) {
  const get = id => overlay.querySelector('#'+id)
  const status = get('xrStatus'), capture = get('xrCapture'), finish = get('xrFinish')
  const kind = get('xrKind'), name = get('xrName')
  const session = await navigator.xr.requestSession('immersive-ar',{
    requiredFeatures:['hit-test','dom-overlay'],optionalFeatures:['plane-detection'],
    domOverlay:{root:overlay}
  })
  let ended=false, source, resolve
  const done = new Promise(r=>resolve=r)
  const end = () => resolve(null)
  session.addEventListener('end',()=>{ended=true;end()})
  window.addEventListener('pagehide',end)
  try {
    const gl = document.createElement('canvas').getContext('webgl',{xrCompatible:true,alpha:true})
    if(!gl) throw Error('WebGL unavailable.')
    const layer = new XRWebGLLayer(session,gl)
    session.updateRenderState({baseLayer:layer})
    const local = await session.requestReferenceSpace('local')
    const viewer = await session.requestReferenceSpace('viewer')
    local.addEventListener('reset',end)
    source = await session.requestHitTestSource({space:viewer})
    session.addEventListener('visibilitychange',()=>{if(session.visibilityState!=='visible')end()})
    if(ended) return null

    const data = {schema,room,samples:[]}, surfaces = new Map()
    // Only collect opt-in, tracked centre-ray hits. Never infer a point from a pixel.
    const cloud=new Map()
    let lastHit=-Infinity
    let hit, stamp, start, project, lastCheck = -Infinity, message=''
    const planes=get('xrPlanes')
    const planeSupport=session.enabledFeatures?.includes('plane-detection')??true
    planes.parentElement.hidden=!planeSupport
    overlay.hidden=false
    kind.value='item'
    name.value=''
    get('xrCancel').onclick=end
    function controls() {
      const aligned = Boolean(project)
      get('xrFields').hidden=!aligned
      capture.textContent=!data.origin?'Mark top left':!aligned?'Mark top right':
        kind.value==='item'?'Mark item':start?'Mark wall end':'Mark wall start'
      finish.disabled=!!start || !(data.samples.length || (planes.checked && surfaces.size))
      kind.disabled=name.disabled=!!start
      get('xrUndo').disabled=!start && !data.origin
      get('xrCount').textContent=data.samples.length+' manual · '+surfaces.size+' possible walls'+
        (sweep?' · '+cloud.size+'/1,000 surface points':'')
    }
    kind.onchange=planes.onchange=controls
    controls()
    get('xrUndo').onclick=()=>{
      if(start) start=null
      else if(data.samples.length) data.samples.pop()
      else {
        surfaces.clear()
        cloud.clear()
        if(project){project=null;delete data.right}
        else delete data.origin
      }
      message=''
      controls()
    }
    capture.disabled=true
    capture.onclick=()=>{
      if(!hit || performance.now()-stamp>250){message='Wait for a fresh surface.';return}
      try {
        if(!data.origin) data.origin=hit
        else if(!project){
          project=alignment(room,data.origin,hit)
          data.right=hit
        } else {
          project(hit)
          if(!name.value.trim()) throw Error('Enter a distinct name.')
          if(kind.value==='wall' && !start) start=hit
          else {
            const sample={kind:kind.value,name:name.value,time:Date.now(),point:start||hit}
            if(start)sample.end=hit
            readSurvey({...data,samples:[...data.samples,sample]},room)
            data.samples.push(sample)
            name.value=''
            start=null
          }
        }
        message=''
        controls()
      } catch(error){message=error.message}
    }
    finish.onclick=()=>{
      if(start)return
      const samples=[...data.samples]
      if(planes.checked) samples.push(...Array.from(surfaces.values()).slice(0,200-samples.length))
      if(!samples.length){message='Mark an item or wall first.';return}
      if(cloud.size)data.cloud=[...cloud.values()]
      resolve(readSurvey({...data,samples},room))
    }
    function frameLoop(now,frame) {
      if(ended)return
      try {
        gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer)
        gl.clear(gl.COLOR_BUFFER_BIT)
        const pose=frame.getViewerPose(local)
        const tracked=pose && !pose.emulatedPosition && session.visibilityState==='visible'
        const result=tracked && frame.getHitTestResults(source)[0]?.getPose(local)
        hit=result && !result.emulatedPosition ? xyz(result.transform.position) : null
        stamp=performance.now()
        capture.disabled=!hit
        const text=(!hit?'Aim at a tracked surface. ':'Surface found. ')+message
        if(text!==status.textContent)status.textContent=text
        if(sweep && project && hit && now-lastHit>=160 && cloud.size<1000){
          lastHit=now
          try {
            const measured=hit.map(n=>Math.round(n*1000)/1000)
            const cell=project(measured).map(n=>Math.floor(n/.08)).join(',')
            if(!cloud.has(cell)){
              cloud.set(cell,[...measured,Date.now()])
              controls()
            }
          } catch {/* Surface lies outside the aligned room. */}
        }
        if(tracked && project && planeSupport && planes.checked && now-lastCheck>500){
          lastCheck=now
          for(const plane of frame.detectedPlanes??[]){
            if(!surfaces.has(plane) && surfaces.size>=50)continue
            const pose=frame.getPose(plane.planeSpace,local)
            if(!pose || pose.emulatedPosition)continue
            const segment=surfaceSegment(plane,pose.transform.matrix)
            if(!segment)continue
            if(!sweep)delete segment.vertices
            else segment.vertices=segment.vertices.filter(point=>{
              try{project(point);return true}catch{return false}
            })
            const time=Date.now()
            const name=surfaces.get(plane)?.name ?? 'Surface '+time+'-'+(surfaces.size+1)
            const sample={...segment,time,name,kind:'wall'}
            try{readSurvey({...data,samples:[sample]},room);surfaces.set(plane,sample)}
            catch{/* Ignore surfaces outside the selected room. */}
          }
          controls()
        }
        session.requestAnimationFrame(frameLoop)
      } catch {end()}
    }
    session.requestAnimationFrame(frameLoop)
    return await done
  } finally {
    window.removeEventListener('pagehide',end)
    for(const button of overlay.querySelectorAll('button'))button.onclick=null
    overlay.hidden=true
    kind.onchange=get('xrPlanes').onchange=null
    if(!ended)source?.cancel()
    if(!ended)await session.end().catch(()=>{})
  }
}
