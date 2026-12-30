// Uncompressed ZIP entries avoid recompressing video or loading it all into JS memory.
export async function diagnosticZip(files){
  const parts=[],directory=[]
  let offset=0,size=0
  for(const [name,blob] of files){
    const crc=await zipChecksum(blob)
    const path=new TextEncoder().encode(name)
    const local=new DataView(new ArrayBuffer(30))
    local.setUint32(0,0x04034b50,true)
    local.setUint16(4,20,true)
    local.setUint16(12,33,true)
    local.setUint32(14,crc,true)
    local.setUint32(18,blob.size,true)
    local.setUint32(22,blob.size,true)
    local.setUint16(26,path.length,true)
    const central=new DataView(new ArrayBuffer(46))
    central.setUint32(0,0x02014b50,true)
    central.setUint16(4,20,true)
    new Uint8Array(central.buffer,6,26).set(new Uint8Array(local.buffer,4))
    central.setUint32(42,offset,true)
    parts.push(local,path,blob)
    directory.push(central,path)
    offset+=30+path.length+blob.size
    size+=46+path.length
  }
  const end=new DataView(new ArrayBuffer(22))
  end.setUint32(0,0x06054b50,true)
  end.setUint16(8,files.length,true)
  end.setUint16(10,files.length,true)
  end.setUint32(12,size,true)
  end.setUint32(16,offset,true)
  return new Blob([...parts,...directory,end],{type:'application/zip'})
}

async function zipChecksum(blob){
  const table=Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)
    return n
  })
  let crc=0xffffffff
  const reader=blob.stream().getReader()
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    for(let i=0;i<value.length;i++)crc=(crc>>>8)^table[(crc^value[i])&255]
  }
  return ~crc>>>0
}

// Accept the app's stored ZIP format only. Read bounded entries without extracting paths.
export async function readReview(file,{W,H,boxColours}){
  const invalid=()=>{throw Error('Invalid review ZIP. Choose an unmodified Sight by Sound export.')}
  if(file.size>180*1048576 || file.size<22)invalid()
  const entries=new Map(),decoder=new TextDecoder()
  let offset=0
  while(offset+30<=file.size){
    const h=new DataView(await file.slice(offset,offset+30).arrayBuffer())
    if(h.getUint32(0,true)===0x02014b50)break
    if(h.getUint32(0,true)!==0x04034b50 || h.getUint32(6,true)!==0 || entries.size>=12)invalid()
    const size=h.getUint32(18,true),length=h.getUint16(26,true)
    if(size!==h.getUint32(22,true) || length>64 || h.getUint16(28,true))invalid()
    offset+=30
    const name=decoder.decode(await file.slice(offset,offset+length).arrayBuffer())
    offset+=length
    if(entries.has(name) || offset+size>file.size ||
       !/^(video\.(webm|mp4|video)|(original\/)?(session|tracking|tapping|performance|errors)\.json|geometry\.json)$/.test(name))invalid()
    const media=name.startsWith('video.')
    if(size>(media?128:name==='geometry.json'?8:32)*1048576)invalid()
    const blob=file.slice(offset,offset+size,media?'video/'+name.split('.')[1]:'application/json')
    if(await zipChecksum(blob)!==h.getUint32(14,true))invalid()
    entries.set(name,blob)
    offset+=size
  }
  const end=new DataView(await file.slice(-22).arrayBuffer())
  if(end.getUint32(0,true)!==0x06054b50 || end.getUint16(10,true)!==entries.size || end.getUint32(16,true)!==offset)invalid()
  const videos=[...entries.keys()].filter(k=>k.startsWith('video.'))
  if(!videos.length)throw Error('Logs only. Choose a review ZIP containing video.')
  if(videos.length!==1)invalid()
  const prefix=entries.has('original/session.json')?'original/':''
  async function read(name){
    const entry=entries.get(prefix+name+'.json')
    if(!entry)invalid()
    try{return JSON.parse(await entry.text())}catch{invalid()}
  }
  const recorded=await read('session')
  if(!Number.isInteger(recorded?.build) || !['phone','replay'].includes(recorded.source) ||
     recorded.coordinates?.width!==W || recorded.coordinates.height!==H)invalid()
  for(const key of ['tracking','tapping','performance','errors']){
    const rows=await read(key)
    if(!Array.isArray(rows) || rows.length>2400)invalid()
    recorded[key]=rows.filter(r=>Number.isSafeInteger(r?.videoMs) && r.videoMs>=0 &&
      (recorded.source!=='phone' || !Number.isFinite(recorded.recordingStartMs) ||
       (r.elapsedMs>=recorded.recordingStartMs && r.elapsedMs<=recorded.recordingEndMs)))
      .sort((a,b)=>a.videoMs-b.videoMs)
  }
  const sides=['Left','Centre','Right']
  for(const f of recorded.tracking){
    if(!Array.isArray(f.boxes) || f.boxes.length>24 || ![...sides,'Quiet'].includes(f.side) ||
       typeof f.reason!=='string' || f.boxes.some(b=>!b || ![b.x,b.y,b.w,b.h].every(Number.isFinite) ||
       !Object.hasOwn(boxColours,b.state)) || (f.marks && (!Array.isArray(f.marks) || f.marks.length>1000 ||
       f.marks.some(m=>!Array.isArray(m) || m.length!==2 || !m.every(Number.isFinite)))))invalid()
  }
  for(const t of recorded.tapping){
    if(!sides.includes(t.side) || ![t.frequencyHz,t.durationMs,t.gain].every(Number.isFinite) ||
       t.frequencyHz<60 || t.frequencyHz>600 || t.durationMs<40 || t.durationMs>150 || t.gain<0 || t.gain>2)invalid()
  }
  recorded.impacts??=[]
  if(!Array.isArray(recorded.impacts) || recorded.impacts.length>500 || recorded.impacts.some(m=>
    !Number.isSafeInteger(m?.videoMs) || m.videoMs<0 || !['phone','laptop','review','reanalysis'].includes(m.source)))invalid()
  if(entries.has('geometry.json')){
    let geometry
    try{geometry=JSON.parse(await entries.get('geometry.json').text())}catch{invalid()}
    if(!validGeometry(geometry))invalid()
    recorded.geometry=geometry
  }
  if(!recorded.tracking.length)throw Error('No recorded tracking frames found in this ZIP.')
  return {blob:entries.get(videos[0]),recorded}
}

function validGeometry(geometry,depth=0){
  if(!geometry || typeof geometry!=='object' || depth>2 || Object.hasOwn(geometry,'pixelMatches'))return false
  if(geometry.schema==='sbs.estimate/1'){
    return ['photo','live','replay'].includes(geometry.source) && Array.isArray(geometry.points) &&
      geometry.points.length>=1 && geometry.points.length<=1100 &&
      (!geometry.edges || (Array.isArray(geometry.edges) && geometry.edges.length<=800))
  }
  if(geometry.schema!=='sbs.review-geometry/1' || !Array.isArray(geometry.samples) || geometry.samples.length>90)return false
  if(geometry.final!=null && !validGeometry(geometry.final,depth+1))return false
  if(geometry.final==null && !geometry.samples.length)return false
  return geometry.samples.every(row=>row && (row.videoMs==null || (Number.isSafeInteger(row.videoMs) && row.videoMs>=0)) &&
    validGeometry(row.estimate,depth+1))
}
