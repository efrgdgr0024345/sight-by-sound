import {readSurvey,buildMap} from './world-map.js?v=33'
const $=s=>document.querySelector(s)

// A room is explicitly selected. Never interpret a free-moving image as world coordinates.
export function createRoomMap({download,video,W,H,floorProjection,lab,live,stop}){
  const key='sbs.rooms.v1',editor=$('#mapEditor'),rooms=$('#rooms'),plan=$('#plan')
  const remember=$('#rememberItems'),notice=$('#mapMessage'),storage=$('#mapStorage')
  const picture=$('#floorPicture'),guide=$('#floorStatus'),brush=picture.getContext('2d')
  const inputs=['#floorX','#floorY','#floorW','#floorH'].map($)
  const seen=new Map()
  const lower=s=>s.trim().toLowerCase()
  const round=n=>Math.round(n*100)/100
  const when=entry=>new Date(entry.time).toLocaleString()
  const distance=entry=>entry.x==null?'':(' · '+entry.x+' m right, '+entry.y+' m down')
  const option=entry=>entry.name+(entry.detail?' · '+entry.detail:'')+distance(entry)+
    (entry.type==='wall'||entry.kind==='wall'?' to ('+entry.endX+', '+entry.endY+') m':'')+' · '+when(entry)
  let store=[],room,editing=null,alignment=null,corners=[],patch,lastUpdate=0
  $('#cameraSightings').hidden=!lab
  const scan=$('#scanRoom'), feedback=$('#surveyStatus')
  function estimates(r){
    return buildMap(r,r.surveys||[]).map(p=>({...p,type:'estimate',
      detail:'Survey · '+(p.kind==='wall'?'possible wall':'height '+p.height+' m')+
        ' · '+p.count+' reading(s)'+(p.count>1?' · spread '+p.spread+' m':'')+
        (p.conflict?' · conflicting history, verify position':'')}))
  }
  function accept(data,target){
    if(target!==room)throw Error('Room changed. Survey discarded.')
    const survey=readSurvey(data,target)
    const previous=target.surveys??=[]
    if(previous.length>=20)throw Error('Room full. Download the map and remove a survey first.')
    const encoded=JSON.stringify(survey)
    if(previous.some(row=>JSON.stringify(row)===encoded))throw Error('Survey already saved.')
    previous.push(survey)
    $('#foundItem').textContent=''
    render();save()
    feedback.textContent=survey.samples.length+' measurements added. Review the orange estimates below.'
  }
  $('#surveyPanel').ontoggle=e=>{$('#importSurvey').type=e.target.open?'file':'hidden'}
  $('#importSurvey').onchange=async e=>{
    const file=e.target.files[0],target=room
    e.target.value=''
    if(!file)return
    try{
      if(file.size>256*1024)throw Error('Survey file exceeds 256 KiB.')
      accept(JSON.parse(await file.text()),target)
    }catch(error){feedback.textContent=error instanceof SyntaxError?'Invalid survey JSON.':error.message}
  }
  $('#exportSurvey').onclick=()=>download(new Blob([JSON.stringify(room.surveys.at(-1),null,2)],
    {type:'application/json'}),'room-survey.json')
  $('#undoSurvey').onclick=()=>{
    if(!confirm('Remove the last added survey from '+room.name+'?'))return
    room.surveys.pop()
    feedback.textContent='Last survey removed.'
    $('#foundItem').textContent=''
    render();save()
  }
  $('#sweep').parentElement.hidden=$('#sweepInfo').hidden=true
  async function setupScan(){
    if(!(await navigator.xr?.isSessionSupported('immersive-ar')))return
    const {scanRoom}=await import('./xr-survey.js?v=33')
    scan.disabled=false
    $('#sweep').parentElement.hidden=$('#sweepInfo').hidden=false
    $('#scanSupport').textContent='Use a seated helper. Starting a survey stops camera analysis and tapping.'
    scan.onclick=async()=>{
      const target=room
      scan.disabled=true
      try{
        stop('Room survey selected')
        $('#tapFile').pause()
        feedback.textContent='Preparing AR…'
        const {name,width,length}=target
        const sweep=$('#sweep').checked
        $('#sweep').checked=false
        const data=await scanRoom({name,width,length},$('#xrOverlay'),{sweep})
        if(data)accept(data,target)
        else feedback.textContent='Survey ended without saving. Restart if tracking was interrupted.'
      }catch(error){
        feedback.textContent=error instanceof RangeError?error.message:
          'Could not start AR. Check permission and support for surface tracking and screen controls.'
      }finally{scan.disabled=false}
    }
  }
  if(!lab)setupScan().catch(()=>{})
  function save(){
    try{localStorage.setItem(key,JSON.stringify(store));storage.textContent='Saved in this browser.'}
    catch{storage.textContent='Browser storage unavailable or full. Download map JSON before leaving.'}
  }
  function reset(){
    alignment=patch=null
    corners=[]
    picture.hidden=true
    picture.width=1
    guide.textContent='No alignment. Sightings use image positions only.'
    seen.clear()
    lastUpdate=0
  }
  function select(index){
    room=store[index]
    feedback.textContent=''
    $('#sweep').checked=false
    remember.checked=false
    reset()
    rooms.replaceChildren(...store.map((r,i)=>new Option(r.name,i)))
    editor.hidden=!room
    if(!room)return
    rooms.value=String(index)
    $('#viewPoints').href='./point-map.html?v=33#room='+index
    $('#placeItem').reset()
    $('#placeType').onchange()
    for(const el of ['#itemX','#wallX'])$(el).max=room.width
    for(const el of ['#itemY','#wallY'])$(el).max=room.length
    inputs.forEach((el,i)=>el.value=[0,0,room.width,room.length][i])
    render()
  }
  function latest(){
    const rows=store.flatMap(r=>r.placements.map(p=>({...p,room:r.name}))).sort((a,b)=>a.time-b.time)
    const names=new Map()
    for(const entry of rows){
      const id=entry.type==='wall'?'wall/'+entry.room+'/':'item/'
      names.set(id+lower(entry.name),entry)
    }
    return [...names.values()]
  }
  function list(node,items){
    node.replaceChildren(...items.map(text=>{
      const el=document.createElement('li')
      el.textContent=text
      return el
    }))
  }
  function render(){
    const {width:w,length:h}=room
    $('#planTitle').textContent=room.name+' · '+w+' × '+h+' m'
    plan.replaceChildren()
    plan.setAttribute('viewBox',[-.05*w,-.05*h,w*1.1,h*1.1].join(' '))
    plan.style.aspectRatio=w+' / '+h
    function shape(type,attrs){
      const el=document.createElementNS('http://www.w3.org/2000/svg',type)
      for(const [name,v] of Object.entries(attrs))el.setAttribute(name,v)
      plan.append(el)
      return el
    }
    const size=Math.min(w,h)/25
    shape('rect',{width:w,height:h,fill:'#fff',stroke:'#779b98','stroke-width':size/6})
    for(let x=1;x<w;x++)shape('line',{x1:x,y1:0,x2:x,y2:h,stroke:'#e6edee','stroke-width':size/12})
    for(let y=1;y<h;y++)shape('line',{x1:0,y1:y,x2:w,y2:y,stroke:'#e6edee','stroke-width':size/12})
    const entries=latest().filter(p=>p.room===room.name)
    entries.push(...estimates(room))
    $('#surveyTotal').textContent=(room.surveys?.length||0)+' of 20 surveys in this room'
    $('#exportSurvey').disabled=$('#undoSurvey').disabled=!room.surveys?.length
    const candidates=new Map()
    for(const item of room.sightings)if(!item.corrected)candidates.set(item.name,item)
    for(const item of candidates.values())if(item.x!=null)entries.push(item)
    entries.forEach((entry,i)=>{
      const {x,y}=entry
      const wall=entry.type==='wall' || entry.kind==='wall'
      if(wall)shape('line',{x1:x,y1:y,x2:entry.endX,y2:entry.endY,stroke:entry.type==='estimate'?'#af4904':'#102f32','stroke-width':size*.55})
      const cx=wall?(x+entry.endX)/2:x,cy=wall?(y+entry.endY)/2:y
      shape('circle',{cx,cy,r:size,fill:entry.type==='estimate'?'#af4904':'#16578e'})
      shape('text',{x:cx,y:cy+size*.35,fill:'white','font-size':size,'text-anchor':'middle'}).textContent=i+1
    })
    list($('#planList'),entries.map(p=>(p.type==='estimate'?'Estimate · ':'')+option(p)))
    list($('#roomHistory'),[...room.placements,...room.sightings].sort((a,b)=>b.time-a.time).map(p=>p.type+' · '+option(p)))
    const rows=[...candidates.values()].sort((a,b)=>b.time-a.time).slice(0,6)
    const feed=$('#sightings')
    if(!feed.contains(document.activeElement)){
      feed.replaceChildren()
      if(!rows.length)feed.textContent='No unconfirmed camera sightings.'
      for(const entry of rows){
        const row=document.createElement('div'),edit=document.createElement('button')
        row.className='mapLine'
        const label=document.createElement('span')
        label.textContent=option(entry)
        edit.textContent='Check or correct'
        edit.setAttribute('aria-label','Check or correct '+entry.name)
        edit.onclick=()=>{
          $('#placeType').value='item'
          $('#placeType').onchange()
          editing=entry
          $('#itemName').value=entry.name
          $('#itemDetail').value=''
          $('#itemX').value=entry.x??''
          $('#itemY').value=entry.y??''
          $('#itemName').focus()
          $('#itemName').select()
        }
        row.append(label,edit)
        feed.append(row)
      }
    }
    $('#undoPlace').disabled=!room.placements.length
  }
  $('#newRoom').onsubmit=e=>{
    e.preventDefault()
    const name=$('#roomName').value.trim()
    if(!name || store.some(r=>lower(r.name)===lower(name))){notice.textContent='Enter a unique room name.';return}
    store.push({name,width:Number($('#roomWidth').value),length:Number($('#roomLength').value),placements:[],sightings:[]})
    select(store.length-1)
    e.target.reset()
    notice.textContent='Room added.'
    save()
  }
  rooms.onchange=()=>{notice.textContent='';select(Number(rooms.value))}
  $('#placeType').onchange=()=>{
    editing=null
    const wall=$('#placeType').value==='wall'
    $('#wallEnd').hidden=$('#wallX').disabled=$('#wallY').disabled=!wall
    for(const el of ['#itemX','#itemY','#wallX','#wallY'])$(el).value=''
  }
  plan.onclick=e=>{
    const pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(plan.getScreenCTM().inverse())
    const end=$('#placeType').value==='wall' && $('#itemX').value && !$('#wallX').value
    const target=end?'#wall':'#item'
    $(target+'X').value=round(Math.max(0,Math.min(room.width,pos.x)))
    $(target+'Y').value=round(Math.max(0,Math.min(room.length,pos.y)))
    if(!end)$('#wallX').value=$('#wallY').value=''
  }
  $('#placeItem').onsubmit=e=>{
    e.preventDefault()
    const item={name:$('#itemName').value.trim(),detail:$('#itemDetail').value.trim(),
      type:$('#placeType').value,x:Number($('#itemX').value),y:Number($('#itemY').value),time:Date.now()}
    if(!item.name){notice.textContent='Enter an item or wall name.';return}
    if(item.type==='wall'){
      item.endX=Number($('#wallX').value);item.endY=Number($('#wallY').value)
      if(item.x===item.endX && item.y===item.endY){notice.textContent='Enter two different wall endpoints.';return}
    }
    if(editing){
      item.observation={name:editing.name,time:editing.time}
      for(const entry of room.sightings)if(entry.name===editing.name && entry.time<=editing.time)entry.corrected=true
    }
    room.placements.push(item)
    notice.textContent='Saved '+item.name+' in '+room.name+'.'
    e.target.reset()
    $('#placeType').onchange()
    $('#foundItem').textContent=''
    render();save()
  }
  $('#lookup').onsubmit=e=>{
    e.preventDefault()
    const query=lower($('#findItem').value).replace(/[^a-z0-9 ]/g,' ').split(/ +/)
      .filter(w=>w && !['where','is','are','did','i','put','the','my','last','see','find','a','was','it'].includes(w))
    const match=p=>query.length && query.every(w=>lower(p.name).includes(w))
    const hits=latest().filter(match).sort((a,b)=>b.time-a.time)
    const found=hits.map(p=>'Confirmed in '+p.room+' · '+option(p))
    for(const r of store)for(const item of estimates(r).filter(match))
      found.push('Survey estimate in '+r.name+' · '+option(item))
    const guess=store.flatMap(r=>r.sightings.filter(p=>!p.corrected && match(p)).map(p=>({...p,room:r.name}))).sort((a,b)=>b.time-a.time)[0]
    if(guess)found.push('Possible sighting in '+guess.room+' · '+option(guess)+' · Identity unverified.')
    $('#foundItem').textContent=found.join('\n')||'No matching location recorded.'
  }
  $('#undoPlace').onclick=()=>{
    const removed=room.placements.pop()
    if(removed?.observation){
      for(const entry of room.sightings)if(entry.name===removed.observation.name &&
        entry.time===removed.observation.time)delete entry.corrected
    }
    $('#foundItem').textContent=notice.textContent=''
    render();save()
  }
  $('#deleteRoom').onclick=()=>{
    if(!confirm('Delete '+room.name+' and its entire history from this browser?'))return
    store.splice(store.indexOf(room),1)
    $('#foundItem').textContent=notice.textContent=''
    select(0);save()
  }
  $('#exportMap').onclick=()=>download(new Blob([JSON.stringify({units:'metres',origin:'top left',rooms:store},null,2)],
    {type:'application/json'}),'sight-by-sound-rooms.json')
  remember.onchange=()=>seen.clear()
  inputs.forEach(input=>input.oninput=reset)
  $('#resetFloor').onclick=reset
  const labels=['top left','top right','bottom right','bottom left']
  $('#freezeFloor').onclick=()=>{
    reset()
    if(!live() || !video.srcObject || video.readyState<2){
      guide.textContent='Start the live phone feed on the laptop first.';return
    }
    const [x,y,w,h]=inputs.map(input=>input.valueAsNumber)
    if(!inputs.every(input=>input.value!=='' && input.validity.valid) || x+w>room.width || y+h>room.length){
      guide.textContent='Enter a measured rectangle inside this room.';return
    }
    patch={x,y,w,h,ratio:video.videoWidth/video.videoHeight}
    picture.width=Math.min(900,video.videoWidth)
    picture.height=Math.round(picture.width/patch.ratio)
    brush.drawImage(video,0,0,picture.width,picture.height)
    picture.hidden=false
    guide.textContent='Click the '+labels[0]+' corner of the measured floor patch.'
  }
  picture.onclick=e=>{
    if(!patch || corners.length===4)return
    const box=picture.getBoundingClientRect()
    const x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height
    corners.push([x,y])
    brush.fillStyle='#ffda33';brush.beginPath()
    brush.arc(x*picture.width,y*picture.height,6,0,Math.PI*2);brush.fill()
    if(corners.length<4){guide.textContent='Click the '+labels[corners.length]+' corner.';return}
    alignment=floorProjection(corners)
    if(!alignment){guide.textContent='Invalid corners. Capture the floor view and retry.';return}
    lastUpdate=0
    guide.textContent='Aligned for this view. Keep the phone fixed. Clear alignment before moving it.'
    seen.clear()
  }
  function observe(boxes){
    if(!room || !remember.checked || !live())return
    if(patch && Math.abs(video.videoWidth/video.videoHeight-patch.ratio)>.02)reset()
    const now=Date.now()
    let changed=false
    for(const [id,sample] of seen)if(now-sample.last>3000)seen.delete(id)
    for(const b of boxes){
      if(!b.name || b.name==='person' || b.confidence<.5 || b.state==='new')continue
      const old=seen.get(b.id)
      const count=old && old.name===b.name && now-old.last<1000?old.count+1:1
      const saved=count>1?old.saved:0
      seen.set(b.id,{count,last:now,name:b.name,saved})
      if(count<2 || now-saved<3000)continue
      seen.get(b.id).saved=now
      const where=['left','centre','right'][Math.max(0,Math.min(2,Math.floor(3*b.x/W)))]
      const sighting={name:b.name,type:'sighting',time:now,confidence:b.confidence,
        detail:where+' of camera view · '+Math.round(b.confidence*100)+'% score',
        image:{x:round(b.x/W),y:round(b.y/H),w:round(b.w/W),h:round(b.h/H)}}
      const bottom=(b.y+b.h/2)/H
      const xy=alignment && bottom<.99 && alignment(b.x/W,bottom)
      if(xy){
        sighting.type='estimate'
        sighting.x=round(patch.x+patch.w*xy[0])
        sighting.y=round(patch.y+patch.h*xy[1])
      }
      const previous=room.sightings.findLast(p=>p.name===sighting.name)
      if(previous && now-previous.time<30000 && previous.type===sighting.type &&
         Math.hypot(previous.image.x-sighting.image.x,previous.image.y-sighting.image.y)<.06)continue
      room.sightings.push(sighting)
      changed=true
    }
    if(changed){
      room.sightings=room.sightings.slice(-500)
      save()
      if(now-lastUpdate>500){render();lastUpdate=now}
    }
  }
  try{
    const saved=JSON.parse(localStorage.getItem(key)||'[]')
    if(Array.isArray(saved))store=saved
    select(0)
  }catch{storage.textContent='Local map storage could not be read.'}
  $('#roomMap').hidden=false
  return {observe,reset}
}
