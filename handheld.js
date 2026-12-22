// Standalone WebXR producer. Positions stay in one gravity-aligned local frame.
const xyz=p=>[p.x,p.y,p.z]
const rounded=n=>n===0?0:Math.round(n*1000)/1000

// WebXR depth is axial distance from the view plane in metres.
// Unproject top-left normalised view coordinates, then apply this frame's camera pose.
export function unproject(view,u,v,d){
  if(!Number.isFinite(d) || d<.25 || d>6)return null
  const p=view.projectionMatrix,m=view.transform.matrix
  const x=(2*u-1+p[8])*d/p[0],y=(1-2*v+p[9])*d/p[5]
  return [0,1,2].map(i=>m[i]*x+m[4+i]*y-m[8+i]*d+m[12+i])
}

export function collector(start,limit=60000,matrix){
  // Rotate once about gravity. Even when the phone points down, its horizontal
  // right axis usually provides a stable reference for the beginning of a walk.
  const norm=matrix?Math.hypot(matrix[0],matrix[2]):0
  const c=norm>.1?matrix[0]/norm:1,s=norm>.1?matrix[2]/norm:0
  const points=[],cells=new Set()
  function add(position,source,time){
    if(!position || points.length>=limit)return
    const relative=position.map((n,i)=>rounded(n-start[i]))
    if(relative.some(n=>!Number.isFinite(n) || Math.abs(n)>1000))return
    const key=relative.map(n=>Math.floor(n/.12)).join(',')
    if(cells.has(key))return
    cells.add(key)
    const [a,height,b]=relative
    const x=rounded(c*a+s*b),y=rounded(c*b-s*a)
    if(Math.max(Math.abs(x),Math.abs(y))>1000)return
    points.push({x,y,height,time,source,name:source==='depth'?'Depth return':'Surface hit',survey:1})
  }
  return {points,add}
}

export async function walk(overlay){
  const get=id=>overlay.querySelector('#'+id)
  const status=get('walkStatus'), count=get('walkCount'), finish=get('walkFinish')
  const session=await navigator.xr.requestSession('immersive-ar',{
    requiredFeatures:['dom-overlay'],optionalFeatures:['depth-sensing','hit-test'],
    depthSensing:{usagePreference:['cpu-optimized'],dataFormatPreference:['luminance-alpha','float32']},
    domOverlay:{root:overlay}
  })
  let end,ended=false,closing=false,hits,cloud,last=-Infinity,paused=false,sequence=0
  const done=new Promise(resolve=>{end=resolve})
  function stop(reason){
    if(closing)return
    closing=true
    end(reason)
  }
  const interrupted=()=>stop('Tracking interrupted. Start a new scan.')
  session.addEventListener('end',()=>{ended=true;interrupted()})
  window.addEventListener('pagehide',interrupted)
  try {
    const gl=document.createElement('canvas').getContext('webgl',{xrCompatible:true,alpha:true})
    if(!gl)throw Error('WebGL is unavailable.')
    const layer=new XRWebGLLayer(session,gl)
    session.updateRenderState({baseLayer:layer})
    const local=await session.requestReferenceSpace('local')
    local.addEventListener('reset',interrupted)
    session.addEventListener('visibilitychange',()=>{if(session.visibilityState!=='visible')interrupted()})
    let depth=false
    try{depth=session.depthUsage==='cpu-optimized'}catch{/* Optional API absent. */}
    try{hits=await session.requestHitTestSource({space:await session.requestReferenceSpace('viewer')})}
    catch{/* Depth can work independently of hit testing. */}
    if(!hits && !depth)throw Error('This device offers neither CPU depth nor tracked surface hits.')
    if(closing)return null
    overlay.hidden=false
    count.textContent='0 points'
    status.textContent='Waiting for tracking…'
    finish.disabled=true
    finish.onclick=()=>stop('save')
    get('walkDiscard').onclick=()=>stop('discard')
    const pause=get('walkPause')
    pause.textContent='Pause'
    pause.onclick=()=>{
      paused=!paused
      pause.textContent=paused?'Resume':'Pause'
    }
    function sample(frame,pose){
      const time=Date.now()
      cloud??=collector(xyz(pose.transform.position),60000,pose.transform.matrix)
      const view=pose.views[0]
      let found=false
      if(depth && view){
        try {
          const info=frame.getDepthInformation(view)
          if(info){
            const cols=20,rows=14
            for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
              const u=(i+.25+.5*(sequence%2))/cols,v=(j+.25+.5*((sequence>>1)%2))/rows
              const point=unproject(view,u,v,info.getDepthInMeters(u,v))
              if(point){cloud.add(point,'depth',time);found=true}
            }
            sequence++
          }
        } catch {/* Transient depth loss may leave hit testing available. */}
      }
      if(found)return 'Depth scan · Move slowly'
      if(hits){
        const hit=frame.getHitTestResults(hits)[0]?.getPose(local)
        if(hit && !hit.emulatedPosition){
          cloud.add(xyz(hit.transform.position),'surface',time)
          return 'Sparse scan · Aim the cross at surfaces'
        }
      }
      return 'No surface measured · Aim at a textured surface'
    }
    function tick(now,frame){
      if(closing)return
      try{
        gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer)
        gl.clear(gl.COLOR_BUFFER_BIT)
        if(now-last>=180){
          last=now
          const pose=frame.getViewerPose(local)
          const message=paused?'Paused':cloud?.points.length>=60000?'Point limit reached · Finish to save':
            !pose || pose.emulatedPosition || session.visibilityState!=='visible'?'Tracking lost · Collection paused':
            sample(frame,pose)
          if(status.textContent!==message)status.textContent=message
          count.textContent=(cloud?.points.length??0).toLocaleString()+' points'
          finish.disabled=!cloud?.points.length
        }
        session.requestAnimationFrame(tick)
      }catch{interrupted()}
    }
    session.requestAnimationFrame(tick)
    const result=await done
    if(result==='discard')return null
    if(result!=='save')throw Error(result+' Unsaved points were discarded.')
    return {schema:'sbs.points/1',frame:'local',name:'Scan '+new Date().toLocaleString(),points:cloud.points}
  }finally{
    window.removeEventListener('pagehide',interrupted)
    overlay.hidden=true
    for(const button of overlay.querySelectorAll('button'))button.onclick=null
    if(!ended){
      try{hits?.cancel()}catch{}
      await session.end().catch(()=>{})
    }
  }
}
