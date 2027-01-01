import {combine} from './world-layout.js?v=43'
import {mostlyPlanar,floorSpacing,readEstimate,openMaps,readPoints,roomPoints,sources} from './point-map.js?v=43'

const $=id=>document.getElementById(id)
const canvas=$('plot'),ctx=canvas.getContext('2d')
const embedded=window.parent!==window && new URLSearchParams(location.search).has('estimate')
const isEstimate=data=>data?.schema==='sbs.estimate/1'
const palette={
  corner:['Corners','#ff9767'],edge:['Edges','#75beff'],
  object:['Object estimates','#ffc975'],feature:['Visual features','#76edde'],camera:['Camera estimate','#ff86b7'],
  depth:['Depth returns','#7ce6d2'],surface:['Surface hits','#66cfff'],
  wall:['Wall observations','#ffc975'],item:['Survey items','#fa98cd'],
  floor:['Floor estimates','#b6a1ff'],manual:['Manual plan','#e0ee9b']
}
const tierColour=['#9aa8b5','#9aa8b5','#7eb6ff','#5dce8a','#ffb454','#f0c93a']
const tierName=['','corner','line','face','joined sides','sealed']
let following=false,liveStream,liveRun,liveArea,liveSeq=0,history=new Map()
const world=import('./world-store.js?v=43').catch(()=>null)
let map,visible=[],hits=[],selected=0,view,zoom=1,bounds,yaw=32,pitch=30
let epoch=0,handled=0
let rooms=[],scans=[],previews=[],volatile,loading=0,example=false
const layers=new Map()
let connections=[]
const modelLines=$('modelLines'),wireOnly=$('wireOnly')
modelLines.onchange=()=>{
  if(!modelLines.checked)wireOnly.checked=false
  filter(true)
}
wireOnly.onchange=()=>filter(true)
const isolated=()=>isEstimate(map) && modelLines.checked && wireOnly.checked
const fmt=n=>Number(n.toFixed(2))+(isEstimate(map)?' u':' m')
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const report=text=>{$('message').textContent=text}
const key='sbs.rooms.v1'

const layerFor=p=>p.kind??p.source
for(const source of [...sources,'object','corner','edge','feature','camera']){
  const row=document.createElement('label'), input=document.createElement('input')
  input.type='checkbox'
  input.checked=true
  input.onchange=filter
  const symbol=document.createElement('span'),num=document.createElement('span')
  symbol.className='mark'
  symbol.style.background=palette[source][1]
  if(['manual','floor'].includes(source))symbol.style.borderRadius='2px'
  if(source==='corner'){symbol.style.borderRadius='1px';symbol.style.transform='rotate(45deg)'}
  if(source==='edge')symbol.style.borderRadius='1px'
  row.append(input,symbol,palette[source][0],num)
  $('layers').append(row)
  layers.set(source,{input,num,row})
}

function extents(data){
  let x0=0,x1=data.room?.width??0,y0=0,y1=data.room?.length??0,z0=0,z1=0
  for(const p of data.points){
    x0=Math.min(x0,p.x);x1=Math.max(x1,p.x)
    y0=Math.min(y0,p.y);y1=Math.max(y1,p.y)
    z0=Math.min(z0,p.height??0);z1=Math.max(z1,p.height??0)
  }
  if(isEstimate(data)){
    x0=Math.floor(x0*4-.2)/4;x1=Math.ceil(x1*4+.2)/4
    y0=Math.floor(y0*4-.2)/4;y1=Math.ceil(y1*4+.2)/4
  }else if(!data.room){
    x0=Math.floor(x0-.1);x1=Math.ceil(x1+.1)
    y0=Math.floor(y0-.1);y1=Math.ceil(y1+.1)
  }
  return {x0,x1,y0,y1,z0,z1}
}

function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio,2)
  canvas.width=w*dpr;canvas.height=h*dpr
  ctx.scale(dpr,dpr)
  hits=[]
  if(!isEstimate(map)){
    connections=[]
    $('wireLayer').hidden=true
  }
  if(!map || !visible.length)return
  const {x0,x1,y0,y1,z0,z1}=isolated()?extents({...map,points:visible}):bounds
  const a=yaw*Math.PI/180,b=pitch*Math.PI/180
  const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b)
  const dx=x1-x0,dy=y1-y0,dz=z1-z0
  const across=Math.abs(ca)*dx+Math.abs(sa)*dy
  const tall=sb*(Math.abs(sa)*dx+Math.abs(ca)*dy)+cb*dz
  const scale=zoom*Math.min((w-60)/Math.max(.5,across),(h-168)/Math.max(.5,tall))
  const mid=zoom>1?visible[selected]:null
  const cx=mid?.x??(x0+x1)/2,cy=mid?.y??(y0+y1)/2,cz=mid?(mid.height??0):(z0+z1)/2
  function project(x,y,z){
    const u=x-cx,v=y-cy
    return [w/2+scale*(ca*u-sa*v),h/2+12+scale*(sb*(sa*u+ca*v)-cb*(z-cz))]
  }
  const step=isEstimate(map)?Math.max(.25,Math.ceil(Math.max(dx,dy,dz)/5)/4):Math.max(1,Math.ceil(Math.max(dx,dy)/20))
  function line(from,to,colour){
    ctx.beginPath();ctx.moveTo(...from);ctx.lineTo(...to);ctx.strokeStyle=colour;ctx.stroke()
  }
  if(map.floor){
    // Orthogonal axes on the tilted plane keep the grid spacing uniform.
    const n=map.floor.normal,base=n.map(v=>v*map.floor.offset)
    const ref=Math.abs(n[0])<.9?[1,0,0]:[0,1,0]
    const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
    const tangent=ref.map((v,i)=>v-n[i]*dot(n,ref))
    const u=tangent.map(v=>v/Math.hypot(...tangent))
    const v=n.map((_,i)=>u[(i+1)%3]*n[(i+2)%3]-u[(i+2)%3]*n[(i+1)%3])
    const grid=(a,b)=>project(...base.map((t,i)=>t+step*(a*u[i]+b*v[i])))
    const span=axis=>{
      const values=map.points.map(p=>dot([p.x,p.y,p.height],axis)/step)
      return [Math.floor(Math.min(...values)),Math.ceil(Math.max(...values))]
    }
    const [a,b]=span(u),[c,d]=span(v)
    for(let i=a;i<=b;i++)line(grid(i,c),grid(i,d),'#695991')
    for(let j=c;j<=d;j++)line(grid(a,j),grid(b,j),'#695991')
  }else{
    for(let x=x0;x<x1;x+=step)line(project(x,y0,0),project(x,y1,0),'#30515a')
    for(let y=y0;y<y1;y+=step)line(project(x0,y,0),project(x1,y,0),'#30515a')
    line(project(x1,y0,0),project(x1,y1,0),'#46676c')
    line(project(x0,y1,0),project(x1,y1,0),'#46676c')
    const origin=project(0,0,0)
    ctx.font='bold 13px system-ui'
    const axis=(p,label,colour)=>{
      line(origin,p,colour);ctx.fillStyle=colour;ctx.fillText(label,p[0]+5,p[1]-5)
    }
    axis(project(x1,0,0),'X','#91dacc')
    axis(project(0,y1,0),'Y','#a2ceff')
    if(pitch<85 && z1>0)axis(project(0,0,z1),'H','#ffd591')
  }
  if(isEstimate(map) && modelLines.checked){
    ctx.save()
    ctx.lineCap='round'
    for(const {a,b,tier,refined} of connections){
      const focus=a===visible[selected] || b===visible[selected]
      ctx.lineWidth=focus?3:2
      ctx.globalAlpha=focus || refined?1:.78
      ctx.setLineDash(refined?[]:[4,3])
      line(project(a.x,a.y,a.height),project(b.x,b.y,b.height),tierColour[tier])
    }
    ctx.restore()
  }
  const radius=visible.length>3000?1.5:visible.length>200?2.5:5
  visible.forEach((p,i)=>{
    const [x,y]=project(p.x,p.y,p.height??0)
    if(x<0 || x>w || y<0 || y>h)return
    hits.push({x,y,i})
    if(isolated())return
    ctx.fillStyle=palette[layerFor(p)][1]
    if(p.source==='camera' || p.source==='object'){
      const r=p.source==='camera'?7:6
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
      if(p.source==='camera' && map.direction){
        const d=map.direction
        ctx.lineWidth=3
        line([x,y],project(p.x+d.x*.22,p.y+d.y*.22,p.height+d.height*.22),'#ff86b7')
        ctx.lineWidth=1
      }else{
        ctx.font='bold 13px system-ui'
        ctx.fillText((p.score<.5?'? ':'')+p.name+' #'+p.id+(p.structure?' · '+p.structure:''),x+9,y-8)
      }
    }else if(p.source==='feature'){
      ctx.globalAlpha=p.views>1?1:(p.kind ? .8 : .5)
      if(p.kind==='corner'){
        ctx.beginPath();ctx.moveTo(x,y-4);ctx.lineTo(x+4,y);ctx.lineTo(x,y+4);ctx.lineTo(x-4,y);ctx.fill()
      }else if(p.kind==='edge')ctx.fillRect(x-2,y-2,4,4)
      else {ctx.beginPath();ctx.arc(x,y,p.views>1?3:2,0,Math.PI*2);ctx.fill()}
      ctx.globalAlpha=1
    }else if(p.height===null)ctx.fillRect(x-4,y-4,8,8)
    else if(radius<2)ctx.fillRect(x-1,y-1,2,2)
    else {ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI);ctx.fill()}
    if(p.kind==='corner' && p.structure>=2){
      ctx.font='bold 11px system-ui'
      ctx.fillStyle=tierColour[p.structure]
      ctx.fillText(String(p.structure),x+6,y-6)
    }
  })
  const p=visible[selected]
  const [x,y]=project(p.x,p.y,p.height??0)
  if(map.floor){
    const {base,origin}=floorSpacing(map.floor,p,map.points.find(q=>q.source==='camera'))
    ctx.setLineDash([4,4])
    line([x,y],project(...base),'#e8d5ff')
    if(origin && p.source!=='camera')line(project(...base),project(...origin),'#e8d5ff')
    ctx.setLineDash([])
  }else if(p.height){
    ctx.setLineDash([4,4]);line([x,y],project(p.x,p.y,0),'#ccffec');ctx.setLineDash([])
  }
  ctx.strokeStyle='white';ctx.lineWidth=2
  ctx.beginPath();ctx.arc(x,y,10,0,2*Math.PI);ctx.stroke()
  const label=p.name.slice(0,24),size=Math.min(w-24,ctx.measureText(label).width+22)
  const left=clamp(x+14,10,w-10-size),top=y<112?y+16:y-38
  ctx.fillStyle='#e2fff3';ctx.beginPath();ctx.roundRect(left,top,size,27,6);ctx.fill()
  ctx.fillStyle='#132f32';ctx.fillText(label,left+11,top+18,size-20)
  ctx.fillStyle='#aac4c8';ctx.font='12px system-ui'
  ctx.fillText('Grid '+fmt(step)+' · '+(map.floor?'Estimated floor':isEstimate(map)?'Local map axes':map.room?'Plan level':'Starting phone level')+
    (map.structure?.tier? ' · Structure '+map.structure.tier+'/5'+(map.structure.sealed?' sealed':map.structure.faces?' · '+map.structure.faces+' faces':''):''),20,h-49)
}

function inspect(i){
  const p=visible[selected=i]
  $('position').textContent=p?(i+1)+' / '+visible.length:''
  $('prev').disabled=$('next').disabled=visible.length<2
  const box=$('detail')
  box.replaceChildren()
  if(p){
    const name=document.createElement('strong'),meta=document.createElement('small')
    name.textContent=p.source==='feature'?p.name+' #'+p.id:p.name+' · '+palette[layerFor(p)][0]
    if(isEstimate(map)){
      if(p.source==='object'){
        name.textContent+=' #'+p.id+(p.visible?'':' · last seen')
        if(p.score<.5)name.textContent='Tentative '+name.textContent
      }
      if(p.source!=='camera')name.textContent+=' · '+(p.views>1?p.views+' views':'provisional')
      if(p.source==='feature' && modelLines.checked){
        const neighbours=connections.filter(e=>e.a===p || e.b===p).map(e=>'#'+(p===e.a?e.b:e.a).id)
        if(neighbours.length)name.textContent+=' · linked to '+neighbours.join(', ')
      }
      if(p.structure)name.textContent+=' · structure '+p.structure+'/5 '+tierName[p.structure]
      if(p.width && p.size)name.textContent+=' · '+fmt(p.width)+' × '+fmt(p.size)
    }
    meta.textContent=(p.survey && map.room?'Survey '+p.survey+' · ':'')+new Date(p.time).toLocaleString()
    if(map.floor){
      const {height,distance}=floorSpacing(map.floor,p,map.points.find(q=>q.source==='camera'))
      const spacing=document.createElement('small')
      spacing.textContent='Estimated '+fmt(Math.abs(height))+(height<0?' below':' above')+' floor'+
        (distance!==null && p.source!=='camera'?' · '+fmt(distance)+' along floor from camera':'')
      box.append(name,spacing)
    }else box.append(name)
    box.append('X '+fmt(p.x)+' · Y '+fmt(p.y)+' · Height '+(p.height===null?'unknown':fmt(p.height)),meta)
  }
  draw()
}
function filter(keep){
  if(!map)return
  const before=keep===true?visible[selected]:null
  const search=$('search').value.toLowerCase().trim()
  const scope=Number($('scope').value)
  const counts=new Map()
  visible=map.points.filter(p=>{
    if((scope && p.survey!==scope) || !p.name.toLowerCase().includes(search))return false
    const layer=layerFor(p)
    counts.set(layer,(counts.get(layer)??0)+1)
    return layers.get(layer).input.checked
  })
  for(const [source,{num,row}] of layers){
    num.textContent=counts.get(source)??0
    row.hidden=!map.points.some(p=>layerFor(p)===source)
  }
  // A line follows both endpoint filters and never supplies missing geometry.
  connections=[]
  $('wireLayer').hidden=!isEstimate(map)
  if(isEstimate(map)){
    const features=new Map(visible.filter(p=>p.source==='feature').map(p=>[p.id,p]))
    for(const {a:left,b:right,tier} of map.edges){
      const a=features.get(left),b=features.get(right)
      if(a && b)connections.push({a,b,tier,refined:a.views>1 && b.views>1})
    }
    wireOnly.disabled=!modelLines.checked
    if(isolated()){
      const endpoints=new Set(connections.flatMap(({a,b})=>[a,b]))
      visible=visible.filter(p=>endpoints.has(p))
    }
    const solid=connections.filter(e=>e.refined).length
    $('lineCount').textContent=(modelLines.checked?connections.length:0)+' / '+map.edges.length
    $('lineHint').textContent=!map.edges.length?'No recorded lines in this view.':
      !modelLines.checked?'Lines hidden. Turn on Model lines to inspect connections.':
      solid+' solid with both ends refined · '+(connections.length-solid)+' dashed with provisional ends. Lines are estimates.'
  }
  $('count').textContent=isolated()?connections.length+' lines · '+visible.length+' endpoints':
    visible.length.toLocaleString()+' of '+map.points.length.toLocaleString()+' points'
  $('floorStatus').hidden=!isEstimate(map)
  $('floorStatus').textContent=map.floor?'Purple grid · Estimated floor from '+map.floor.views+' frames. Spacing in relative units, not metres.':'Floor unknown · Grid follows the local map axes.'
  $('flatHint').hidden=!map.points.some(p=>p.height===null)
  $('empty').hidden=!!visible.length
  $('empty').textContent=isolated()?'No lines match this view. Show all layers or turn off Lines only.':map.points.length?'No matching points. Check layers or search.':isEstimate(map)?'No depth estimates yet.':'No measured points in this room yet.'
  inspect(before?Math.max(0,visible.findIndex(p=>p.region===before.region && p.source===before.source && p.id===before.id)):0)
}
function all(){
  modelLines.checked=true
  wireOnly.checked=false
  $('search').value=''
  $('scope').value=''
  for(const layer of layers.values())layer.input.checked=true
  filter()
}
$('all').onclick=all
$('search').oninput=filter
$('scope').onchange=filter
$('prev').onclick=()=>inspect((selected+visible.length-1)%visible.length)
$('next').onclick=()=>inspect((selected+1)%visible.length)

function angles(type){
  view=type
  for(const id of ['orbit','top','front'])$(id).setAttribute('aria-pressed',id===type)
}
function reset(type='orbit'){
  angles(type)
  yaw=type==='orbit'?32:0
  pitch=type==='top'?90:type==='front'?0:30
  zoom=1
  draw()
}
function rotate(dx,dy){
  angles('orbit')
  yaw+=dx;pitch=clamp(pitch+dy,0,90);draw()
}
for(const id of ['orbit','top','front'])$(id).onclick=()=>reset(id)
$('reset').onclick=()=>reset()
function magnify(factor){zoom=clamp(zoom*factor,.6,12);draw()}
$('in').onclick=()=>magnify(1.3)
$('out').onclick=()=>magnify(1/1.3)
canvas.onkeydown=e=>{
  const action={ArrowLeft:()=>rotate(-10,0),ArrowRight:()=>rotate(10,0),ArrowUp:()=>rotate(0,10),
    ArrowDown:()=>rotate(0,-10),'+':()=>magnify(1.3),'-':()=>magnify(1/1.3),Home:()=>reset()}[e.key]
  if(action){e.preventDefault();action()}
}
let drag
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,moved:false}
}
canvas.onpointermove=e=>{
  if(!drag)return
  const x=e.clientX-drag.x,y=e.clientY-drag.y
  if(!drag.moved && Math.hypot(x,y)<4)return
  drag={x:e.clientX,y:e.clientY,moved:true}
  rotate(x*.45,-y*.4)
}
canvas.onpointercancel=()=>{drag=null}
canvas.onpointerup=e=>{
  if(drag && !drag.moved){
    let best=18,i=-1
    for(const hit of hits){
      const d=Math.hypot(e.offsetX-hit.x,e.offsetY-hit.y)
      if(d<best){best=d;i=hit.i}
    }
    if(i>=0)inspect(i)
  }
  drag=null
}
new ResizeObserver(draw).observe(canvas)

// Scans are independent of the room editor's localStorage quota.
function store(action){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('sbs.point-maps',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('scans',{autoIncrement:true})
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction('scans',action?'readwrite':'readonly')
      const table=tx.objectStore('scans')
      const result=action?action(table):table.getAllKeys()
      tx.oncomplete=()=>{db.close();resolve(result.result)}
      tx.onabort=()=>{db.close();reject(tx.error)}
    }
  })
}

async function load(preferred){
  const token=++loading
  const pick=$('room')
  let warning=''
  try{
    const data=JSON.parse(localStorage.getItem(key)||'[]')
    if(!Array.isArray(data))throw Error()
    rooms=data
  }catch{rooms=[];warning='Cannot read local rooms.'}
  let ids=[],areas=[],storage=await world
  try{
    if(storage){
      const data=await storage.library()
      if(token!==loading)return
      epoch=data.epoch
      areas=data.list
      $('worldActions').hidden=false
    }
  }catch{warning+=' Saved world areas unavailable.'}
  try{ids=await store()}catch{warning+=' Scan storage unavailable.'}
  if(token!==loading)return
  scans=ids.reverse()
  pick.replaceChildren()
  const add=(text,id)=>pick.add(new Option(text,id))
  if(volatile)add('Unsaved scan','volatile')
  previews.forEach((m,i)=>add('File · '+(m.room?.name??m.name),'file'+i))
  if(areas.length || epoch){
    add(areas.some(a=>(a.epoch??0)===epoch)?'World map':'World map · Empty','world')
    const seen=new Set([epoch])
    for(const a of areas){
      const n=a.epoch??0
      if(seen.has(n))continue
      seen.add(n)
      add('Archived world '+(n+1)+' · '+new Date(a.updated).toLocaleString(),'archive'+n)
    }
  }
  rooms.forEach((r,i)=>add(r.name,'room'+i))
  scans.forEach(id=>add('Handheld scan '+id,'scan'+id))
  if(!pick.length)add('No saved maps','')
  if(Array.from(pick.options).some(o=>o.value===preferred))pick.value=preferred
  await choose()
  if(warning)report(warning)
}

async function choose(){
  const token=++loading
  paintLive=null
  $('worldPanel').hidden=true
  report('')
  const id=$('room').value,idx=Number(id.slice(4))
  const scan=id.startsWith('scan'),file=id.startsWith('file')
  $('delete').hidden=!scan
  $('local').hidden=!previews.length
  $('notice').hidden=true
  $('save').disabled=true
  $('mode').textContent=$('roomSize').textContent=''
  $('detail').replaceChildren()
  $('position').textContent=$('count').textContent=''
  $('prev').disabled=$('next').disabled=true
  $('scope').hidden=true
  for(const layer of layers.values())layer.row.hidden=true
  $('depthHint').hidden=$('flatHint').hidden=true
  $('floorStatus').hidden=true
  map=null;visible=[];reset()
  $('empty').hidden=false
  $('empty').textContent=id?'Loading points…':'No saved points yet. Start a handheld scan, open a survey file or add a room in the editor.'
  try{
    if(id==='world' || id.startsWith('archive')){
      const result=await refreshWorld(id==='world'?undefined:Number(id.slice(7)))
      if(token!==loading)return
      if(result.groups.length)showWorld()
      else $('empty').textContent='Empty world. Start or resume live mapping to add points.'
      return
    }
    const data=scan?await store(t=>t.get(idx)):file?previews[idx]:id==='volatile'?volatile:
      id?roomPoints(rooms,idx):null
    if(token!==loading || !data)return
    if(isEstimate(data))return showEstimate(data)
    map=readPoints(data)
    bounds=extents(map)
    $('save').disabled=!map.points.length || (file && example)
    $('mode').textContent=file?'File preview':id==='volatile'?'Unsaved':scan?'Handheld · Local':'Room · Local'
    $('roomSize').textContent=map.room?map.room.width+' × '+map.room.length+' m · Heights above plan':
      map.name+' · Heights relative to starting phone'
    if(!map.room || file){
      $('notice').hidden=false
      $('notice').textContent=(file?'File preview only. ':'')+(!map.room?
        'This scan starts at the phone’s initial position. X runs right, Y runs toward you at the start and height runs up. Tracking can drift.':
        'This file has not changed any saved rooms.')
    }
    if(map.frame==='local' && map.points.length===2){
      const [a,b]=map.points
      const distance=Math.hypot(a.x-b.x,a.y-b.y,a.height-b.height)
      $('notice').textContent='Approximate straight-line distance '+distance.toFixed(2)+' m. '+$('notice').textContent
    }
    if(file && example){
      $('notice').textContent='Synthetic demonstration. These points are generated for practice and are separate from your saved maps.'
      $('mode').textContent='Synthetic example'
    }
    const nums=[...new Set(map.points.map(p=>p.survey).filter(Boolean))]
    $('scope').replaceChildren(new Option('All observations',''),...nums.map(n=>new Option('Survey '+n,n)))
    $('scope').hidden=!map.room || !nums.length
    all()
  }catch{
    $('empty').textContent='Map unavailable. Select another map.'
    report('Could not read these observations. Check the file format or browser storage.')
  }
}
$('room').onchange=()=>{browse();choose()}
$('local').onclick=()=>{previews=[];load()}
$('delete').onclick=async()=>{
  const id=$('room').value
  if(!id.startsWith('scan') || !confirm('Delete this handheld scan from this browser?'))return
  try{await store(t=>t.delete(Number(id.slice(4))));await load()}
  catch{report('Could not delete this scan.')}
}
// Explicitly selected, deterministic demonstration. Never written to user storage.
$('example').onclick=()=>{
  const points=[]
  function patch(name,source,origin,u,v){
    const steps=axis=>Math.max(1,Math.ceil(Math.hypot(...axis)*10))
    const nx=steps(u),ny=steps(v)
    for(let i=0;i<=nx;i++)for(let j=0;j<=ny;j++){
      const [x,y,height]=origin.map((a,k)=>a+i*u[k]/nx+j*v[k]/ny)
      points.push({x,y,height,time:1700000000000,source,name,survey:1})
    }
  }
  patch('Desk','surface',[1,1,.8],[2,0,0],[0,1,0])
  for(const x of [1,3])for(const y of [1,2])patch('Desk leg','surface',[x,y,0],[0,0,.8],[0,0,0])
  patch('Back wall','wall',[0,0,0],[6,0,0],[0,0,2.7])
  patch('Side wall','wall',[0,0,0],[0,4,0],[0,0,2.7])
  patch('Cabinet','depth',[4,.7,0],[1.6,0,0],[0,0,1.4])
  patch('Cabinet top','surface',[4,0,1.4],[1.6,0,0],[0,.7,0])
  browse()
  example=true
  previews=[{schema:'sbs.points/1',frame:'room',room:{name:'Synthetic studio',width:6,length:4},points}]
  load('file0')
}
$('open').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  try{
    if(file.size>24*1024*1024)throw Error('File exceeds 24 MiB.')
    const documentData=JSON.parse(await file.text())
    previews=isEstimate(documentData)?[readEstimate(documentData)]:openMaps(documentData)
    browse()
    example=false
    await load('file0')
  }catch(error){report(error instanceof SyntaxError?'Invalid JSON file.':error.message)}
}
$('save').onclick=()=>{
  if(!map)return
  const link=document.createElement('a')
  link.download='sbs-points.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(map)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
window.addEventListener('storage',event=>{
  if(!following && !embedded && (event.key===key || event.key===null))load($('room').value)
})
const initial=location.hash.match(/^#room=(\d+)$/)
function depthStatus(scene){
  const hint=$('depthHint')
  const state={loading:'Depth model loading.',weak:'Little depth contrast in this frame.',
    unavailable:'Depth model unavailable. Retrying automatically.'}
  const reason=scene?.depth===false?(state[scene.depthState]??'No model depth for this view.'):''
  const thin=mostlyPlanar(map.points)
  const message=[reason,thin?'Most features lie on one thin surface.':'',
    reason || thin?'For more depth, capture overlapping views from different positions. Turning in place is insufficient.':''].filter(Boolean).join(' ')
  if(message!==hint.textContent)hint.textContent=message
  hint.hidden=!message
}
function showEstimate(data,local=false,scene=data){
  const first=!isEstimate(map)
  map=readEstimate(data,local?30000:1100)
  depthStatus(scene)
  const next=extents(map)
  if(first || !bounds)bounds=next
  else for(const k of Object.keys(next))bounds[k]=(k.endsWith('0')?Math.min:Math.max)(bounds[k],next[k])
  $('mode').textContent=map.state==='lost'?'Tracking lost':'Estimate · relative units'
  $('notice').hidden=embedded
  if(!following)$('notice').textContent='Laptop estimate · Scene units (u) have no measured scale. Camera axes refer to the first image. Dim points are provisional.'
  $('roomSize').textContent=map.name+' · u is a relative unit. Dim points need another angle.'
  if(first)all()
  else filter(true)
}
// The worker can be shared across refreshes without copying image descriptors
// into UI messages. A failed background update leaves the last view intact.
let atlas,worker,inFlight,lastRead=0,paintLive,focusRegion,readingEpoch,cancelRead
function invalidateWorld(){
  worker?.terminate()
  worker=null
  cancelRead?.(Error('World changed'))
  cancelRead=inFlight=atlas=null
  lastRead=0
}
function refreshWorld(target){
  if(readingEpoch!==target){
    invalidateWorld()
    readingEpoch=target
  }
  if(inFlight)return inFlight
  lastRead=Date.now()
  const request=new Promise((resolve,reject)=>{
    cancelRead=reject
    worker??=new Worker(new URL('./world-worker.js?v=43',import.meta.url),{type:'module'})
    worker.onerror=()=>{worker.terminate();worker=null;reject(Error('World worker unavailable'))}
    worker.onmessage=({data})=>{
      if(data.error)return reject(Error('World storage unavailable'))
      atlas=data
      resolve(data)
    }
    worker.postMessage({epoch:target})
  }).finally(()=>{if(inFlight===request)cancelRead=inFlight=null})
  inFlight=request
  return request
}
const contains=(group,id)=>group.parts.some(p=>p.id===id)
function gpsPlot(pins){
  const plot=$('pins')
  plot.hidden=!pins.length
  if(!pins.length)return
  const w=340,h=150,g=plot.getContext('2d')
  plot.width=2*w;plot.height=2*h;g.scale(2,2)
  const xs=pins.map(p=>p.east),ys=pins.map(p=>p.north)
  const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2
  const scale=Math.min(...pins.map(p=>Math.min(135/(Math.abs(p.east-cx)+p.accuracy),52/(Math.abs(p.north-cy)+p.accuracy))))
  g.font='bold 12px system-ui'
  g.fillStyle='#e7fff7';g.fillText('↑ N',12,20)
  const m=10**Math.floor(Math.log10(90/scale))
  g.fillRect(12,132,m*scale,2)
  g.fillText(m>=1000?m/1000+' km':m+' m',12,128)
  for(const p of pins){
    const x=w/2+(p.east-cx)*scale,y=h/2-(p.north-cy)*scale
    const colour=p.current?'#ffbc72':'#78ecdb'
    g.strokeStyle=colour;g.fillStyle=colour
    g.beginPath();g.arc(x,y,p.accuracy*scale,0,2*Math.PI)
    g.globalAlpha=.13;g.fill();g.globalAlpha=.65;g.stroke();g.globalAlpha=1
    g.beginPath();g.arc(x,y,4,0,2*Math.PI);g.fill()
    if(p.heading!=null){
      g.save();g.translate(x,y);g.rotate(p.heading*Math.PI/180)
      g.beginPath();g.moveTo(0,-21);g.lineTo(-5,-7);g.lineTo(5,-7);g.fill();g.restore()
    }
    g.fillText(String(p.number),x+9,y-7)
  }
}
function overview(focus){
  if(!atlas?.groups.length || !focus){$('worldPanel').hidden=true;return}
  const {groups,total}=atlas
  const parts=groups.reduce((s,g)=>s+g.parts.length,0)
  $('worldPanel').hidden=false
  const joins=parts-groups.length
  $('worldTotal').textContent=total.toLocaleString()+' saved point observations · '+joins+(joins===1?' visual join':' visual joins')
  const pins=[],regions=$('regions'),nodes=[]
  for(const [i,group] of groups.entries()){
    const current=group===focus
    const anchors=group.parts.filter(p=>p.pin).map(p=>p.pin)
    for(const pin of anchors)pins.push({...pin,current,number:i+1})
    if(groups.length===1 && !anchors.length)continue
    const button=document.createElement('button'),mini=document.createElement('canvas')
    button.setAttribute('aria-pressed',String(current))
    mini.width=260;mini.height=124;mini.setAttribute('aria-hidden','true')
    const g=mini.getContext('2d'),b=extents(group)
    const s=Math.min(236/(b.x1-b.x0),104/(b.y1-b.y0))
    for(const p of group.points){
      g.fillStyle=palette[layerFor(p)]?.[1]??'#76edde'
      g.fillRect(130+(p.x-(b.x0+b.x1)/2)*s,62+(p.y-(b.y0+b.y1)/2)*s,3,3)
    }
    const label=document.createElement('small'),pin=anchors.sort((a,b)=>a.accuracy-b.accuracy)[0]
    label.textContent=pin?'±'+Math.ceil(pin.accuracy)+' m · '+(pin.heading==null?'No heading':Math.round(pin.heading)%360+'°'):'Awaiting overlap'
    button.append(mini,(i+1)+' · '+group.parts.length+(group.parts.length===1?' section':' joined sections'),label)
    if(embedded)button.disabled=true
    button.onclick=()=>{
      if(current)return
      focusRegion=group.parts[0].id
      if(following){browse();load('world')}
      else showWorld(true)
    }
    nodes.push(button)
  }
  const scroll=regions.scrollLeft
  regions.replaceChildren(...nodes)
  regions.scrollLeft=scroll
  regions.hidden=!nodes.length
  gpsPlot(pins)
  $('worldHint').textContent=(focus.oriented?'Top view faces approximate north. ':'')+(groups.length>1?'Unjoined views stay separate until landmarks match. ':'')+
    (pins.length?'The location inset shows camera headings and uncertainty circles.':
     groups.length>1?'View the same corners from both sides to connect them.':'Matched features update as the camera moves.')
}
function showWorld(explicit=false){
  let group=atlas.groups.find(g=>contains(g,focusRegion))??atlas.groups[0]
  // A restart just before stopping can leave an empty, provisional area.
  // Open the most recent populated model unless the user chose that area.
  if(!explicit && !group?.points.length)group=atlas.groups.find(g=>g.points.length)??group
  if(!group)throw Error('No saved geometry')
  focusRegion=group.parts[0].id
  bounds=null
  showEstimate(combine(group),true)
  overview(group)
  $('mode').textContent=($('room').value.startsWith('archive')?'Archived world':'World map')+' · relative units'
  $('notice').textContent='Saved geometry · Camera position unknown. Distances within the point cloud use relative units.'
  $('roomSize').textContent='Saved in this browser. Matched points are combined. Large maps show a sample.'
}

// Both viewers retain retired landmarks. A bounded, deterministic sample
// keeps older parts visible instead of dropping a whole section at once.
let frameKey,previousArea,lastTracked
function showFrame(scene,key){
  if(readingEpoch!==undefined){invalidateWorld();readingEpoch=undefined}
  const current=readEstimate(scene)
  const changed=frameKey!==key
  if(changed){
    previousArea=frameKey
    frameKey=key
    lastTracked=null
    history=new Map()
    bounds=null
  }
  // Loss carries no new boundary evidence. Freeze the last accepted
  // connections in this area while the camera marker disappears.
  if(current.state!=='lost')lastTracked=current
  else if(lastTracked){
    current.edges=lastTracked.edges
    current.structure=lastTracked.structure
  }
  const prior=history
  const remember=p=>prior.set(p.source+p.id,p.source==='object'?{...p,visible:false}:p)
  function trim(){
    if(prior.size<=4096)return
    const rank=p=>Math.imul(p.id,2654435761)>>>0
    const features=[...prior.values()].filter(p=>p.source==='feature').sort((a,b)=>rank(b)-rank(a))
    for(const p of features.slice(0,prior.size-4000))prior.delete(p.source+p.id)
  }
  for(const p of current.points)if(p.source!=='camera')remember(p)
  trim()
  const persistent=scene.source==='live' && typeof scene.area==='string'
  function paint(){
    const points=new Map(prior)
    for(const p of current.points)points.set(p.source+p.id,p)
    const active={...current,points:[...points.values()]}
    const group=persistent && atlas?.groups.find(g=>contains(g,key))
    showEstimate(group?combine(group,active,key,lastTracked??current):active,true,scene)
    if(changed && !group)$('worldPanel').hidden=true
  }
  paintLive=paint
  paint()
  if(persistent && (changed || Date.now()-lastRead>6000)){
    refreshWorld().then(result=>{
      if(prior!==history || !paintLive)return
      const group=result.groups.find(g=>contains(g,key))
      if(!group)return
      if(changed)bounds=null
      paintLive()
      overview(group)
    }).catch(()=>report('World overview unavailable. Live mapping continues.'))
  }
}
function worldChanged({action,epoch:next}){
  if(!Number.isSafeInteger(next) || next<=handled || next<epoch || !['reset','delete'].includes(action))return
  epoch=handled=next
  invalidateWorld()
  history.clear()
  lastTracked=frameKey=previousArea=liveArea=liveRun=focusRegion=paintLive=null
  $('regions').replaceChildren()
  $('pins').width=0
  $('worldTotal').textContent=$('worldHint').textContent=''
  $('depthHint').hidden=true
  $('worldPanel').hidden=true
  $('worldResult').textContent=action==='reset'?'New world started. Previous points are in the Map list.':
    'All local world maps deleted. Use Resume mapping on the camera or laptop to start again.'
  if(following && action==='reset'){
    map=null
    following=false
    onLive({state:'waiting'})
  }else{
    if(following)browse()
    load('world')
  }
}
async function manageWorld(action){
  const storage=await world
  if(!storage)return report('World storage unavailable.')
  const question=action==='reset'?
    'Start a fresh world map? The previous world stays in the Map list. Active mapping will restart.':
    'Permanently delete ALL current and archived world maps in this browser, including points, matching data and saved locations? Live mapping will stop. Rooms, handheld scans and recordings stay. This cannot be undone.'
  if(!confirm(question))return
  $('newWorld').disabled=$('deleteWorld').disabled=true
  try{worldChanged(await storage.changeWorld(action,epoch))}
  catch{report('Could not change the world. Reload this page and try again.')}
  finally{$('newWorld').disabled=$('deleteWorld').disabled=false}
}
if(embedded){
  document.body.classList.add('embedded')
  $('scope').hidden=true
  window.addEventListener('message',e=>{
    if(e.source!==parent || e.origin!==location.origin || !isEstimate(e.data))return
    try{showFrame(e.data,e.data.area??e.data.segment??'embedded')}catch{report('Could not display this estimate.')}
  })
}else{
  world.then(storage=>{
    if(!storage)return
    storage.watchWorld(worldChanged)
    storage.library().then(data=>{
      epoch=Math.max(epoch,data.epoch)
      $('worldActions').hidden=false
    }).catch(()=>{})
  })
  $('newWorld').onclick=()=>manageWorld('reset')
  $('deleteWorld').onclick=()=>manageWorld('delete')
  load(initial?'room'+initial[1]:undefined)
  if(!initial)import('./live-map.js?v=43').then(({subscribe})=>{
    liveStream=subscribe(onLive)
    if(liveStream && location.hash.startsWith('#feed=') && !following){
      $('liveBar').hidden=false
      $('liveLabel').textContent='Waiting for live video'
      $('liveStats').textContent='The map will appear here when the camera starts.'
      $('liveToggle').textContent='Stay on saved maps'
    }
  }).catch(()=>report('Live updates unavailable. Saved maps are still available.'))
}

function browse(){
  if(!liveStream)return
  liveStream.pause()
  following=false
  paintLive=null
  document.body.classList.remove('following')
  $('liveBar').hidden=false
  $('liveBar').dataset.state='saved'
  $('liveLabel').textContent='Browsing saved maps'
  $('liveStats').textContent=''
  $('liveToggle').textContent='Follow live map'
  $('subtitle').textContent='Handheld scans and room surveys · For inspection only'
  $('count').setAttribute('role','status')
  $('detail').setAttribute('aria-live','polite')
}
$('liveToggle').onclick=()=>{
  if(!following && $('liveToggle').textContent==='Stay on saved maps'){browse();return}
  if(following){
    browse()
    focusRegion=liveArea
    load('world')
  }else{
    liveRun=null
    onLive({state:'waiting'})
    liveStream.resume()
  }
}
function onLive({state,run,scene}){
  if(!['waiting','loading','resuming','paused','stale','ended','frame'].includes(state))return
  if(state==='frame' && (scene?.epoch??0)<epoch)return
  if(state==='frame' && (!isEstimate(scene) || scene.source!=='live' ||
      (scene.area!=null && typeof scene.area!=='string') || !Number.isSafeInteger(scene.seq) || (liveRun===run && scene.seq<=liveSeq)))return
  if(!following && state==='ended')return
  if(!following || (run && liveRun!==run)){
    const continuing=following && isEstimate(map)
    following=true
    liveRun=run
    liveSeq=0
    ++loading
    document.body.classList.add('following')
    $('subtitle').textContent='Live camera · Estimated positions in relative units · Never use for navigation'
    $('liveBar').hidden=false
    $('liveToggle').textContent='Browse world & scans'
    $('count').removeAttribute('role')
    $('detail').setAttribute('aria-live','off')
    if(!continuing){
      liveArea=frameKey=previousArea=null
      $('worldPanel').hidden=true
      $('depthHint').hidden=$('floorStatus').hidden=true
      $('scope').hidden=$('flatHint').hidden=$('notice').hidden=true
      for(const layer of layers.values())layer.row.hidden=true
      $('prev').disabled=$('next').disabled=$('save').disabled=true
      $('detail').replaceChildren()
      for(const key of ['position','count','mode','liveStats','message'])$(key).textContent=''
      map=null;visible=[];reset()
      $('empty').hidden=false
    }
  }
  const labels={waiting:'Waiting for live video',loading:'Starting live map…',resuming:'Waiting for new points…',
    paused:'Updates paused',stale:'Waiting for fresh camera data',ended:'Live feed ended',
    initial:'Live · First view',tracking:'Live · Tracking',lost:'Tracking lost · Map frozen'}
  if(state==='frame'){
    try{
      showFrame(scene,scene.area??scene.segment??run)
    }catch{report('Invalid live estimate.');return}
    liveArea=scene.area
    liveSeq=scene.seq
    state=map.state
    const refined=map.points.filter(p=>p.source==='feature' && p.views>1).length
    $('liveStats').textContent='Frame '+liveSeq+' · '+scene.matched+' matches · '+refined+' refined points'+
      (scene.depth?' · Relative depth':scene.pending?' · '+scene.pending+' waiting for depth':'')+
      (scene.area?' · World map':' · Temporary view')
    $('notice').textContent=(previousArea?'Area changed. Earlier views remain in the world map. ':'')+
      'Orange diamonds mark corners. Blue squares mark edges. Lines join verified boundaries and carry a structure score from 1 to 5. Pink marks the camera. Amber labels are object estimates.'
  }else if(map){
    paintLive=null
    depthStatus(null)
    map.points=map.points.filter(p=>p.source!=='camera')
    for(const p of map.points)if(p.source==='object')p.visible=false
    map.direction=null
    filter(true)
    $('mode').textContent='Last estimate · relative units'
    $('notice').textContent='Showing the last estimate. Current camera position unknown.'
  }else{
    $('empty').textContent=state==='waiting'?'Start a camera or share video with the laptop. The map will appear here automatically.':labels[state]
  }
  $('liveBar').dataset.state=state
  if($('liveLabel').textContent!==labels[state])$('liveLabel').textContent=labels[state]
}

async function setup(){
  if(!await navigator.xr?.isSessionSupported('immersive-ar'))throw Error()
  const {walk}=await import('./handheld.js?v=43')
  $('support').textContent='Scan without warning taps. Use a sighted helper. AR is available. The browser must also offer depth or surface tracking. Depth samples the whole view. Sparse mode measures the centre cross only.'
  const button=$('scan')
  button.disabled=false
  button.onclick=async()=>{
    report('')
    button.disabled=true
    browse()
    try{
      if(volatile && !confirm('There is a scan held in memory only. A second storage failure could replace it. Continue?'))return
      const result=await walk($('walkOverlay'))
      if(!result){report('Scan discarded.');return}
      const data=readPoints(result)
      try{
        const id=await store(t=>t.add(data))
        await load('scan'+id)
      }catch{
        volatile=data
        await load('volatile')
        report('Local storage failed. Download this scan before leaving.')
      }
    }catch(e){report(e.message||'Unable to start AR. Check camera permissions.')}
    finally{button.disabled=false}
  }
}
if(!embedded)setup().catch(()=>{
  $('support').textContent='Handheld capture requires a compatible WebXR phone over HTTPS. You can inspect saved points and open JSON files here.'

})
