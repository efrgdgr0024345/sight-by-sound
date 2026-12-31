import {test} from 'node:test'
import assert from 'node:assert/strict'
import {liveOverlay,liveFeatures,levelRotation,cameraAxes,createMapper,createReconstruction,resumeArea,frameSchema,locate,triangulate,sizeHints,projections,structure,reviewGeometry,reviewPackage,overlayModel,lineSupported} from './reconstruction.js'
import {floorSpacing,readEstimate,readPoints} from './point-map.js'

const pose={R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]}
function frame(seq,shift=0,boxes=[],seed=733){
  const rgba=new Uint8ClampedArray(160*120*4)
  for(let y=0;y<120;y++)for(let x=0;x<160;x++){
    seed=seed*16807%2147483647
    if(x>=shift)rgba.fill(seed%256,4*(y*160+x-shift),4*(y*160+x-shift+1))
  }
  return {schema:frameSchema,source:'live',ratio:4/3,time:seq*500,seq,rgba,boxes}
}
test('recover a translated and rotated camera despite unmatched visual points',()=>{
  const pairs=[]
  for(let i=-5;i<=5;i++)for(let j=-3;j<=3;j++){
    const x=.07*i,y=.07*j,z=1+Math.cos(i*j)*.22
    const X=x*Math.cos(.1)+z*Math.sin(.1)-.07,Z=z*Math.cos(.1)-x*Math.sin(.1)
    pairs.push({point:[x,y,z],uv:[X/Z,y/Z]})
  }
  for(let i=0;i<8;i++)pairs[i].uv=[.32,.32]
  const fit=locate(pose,pairs)
  assert.ok(fit.good.length>=68)
  assert.ok(Math.abs(fit.pose.t[0]+.07)<.01)
  assert.ok(Math.abs(fit.pose.R[0][2]-.1)<.01)
  assert.equal(locate(pose,pairs.slice(0,7)),null)
})
test('triangulate only with a useful baseline and matching rays',()=>{
  const k=Math.sqrt(1.01)
  const p=triangulate([0,0,0],[0,0,1],[.1,0,0],[-.1/k,0,1/k])
  assert.ok(Math.abs(p[2]-1)<1e-6)
  assert.equal(triangulate([0,0,0],[0,0,1],[0,0,0],[0,0,1]),null)
})
test('same frame is not more parallax, moving view revises points, loss freezes and familiar view recovers',()=>{
  const update=createReconstruction()
  const initial=update(frame(1))
  assert.equal(initial.state,'initial')
  assert.ok(initial.points.length>70)
  assert.throws(()=>readPoints(initial))
  assert.equal(readEstimate(initial).state,'initial')
  const repeat=update(frame(2))
  assert.equal(repeat.state,'tracking')
  assert.ok(repeat.points.every(p=>p.views===1))
  const moved=update(frame(3,10))
  assert.equal(moved.state,'tracking')
  assert.ok(moved.points.some(p=>p.views>1))
  const lost=update(frame(4,0,[{label:'person',x:.5,y:.5,w:1,h:1,score:.9}]))
  assert.equal(lost.state,'lost')
  assert.deepEqual(lost.points,moved.points.filter(p=>p.source!=='camera'))
  assert.equal(update(frame(5)).state,'tracking')
  assert.throws(()=>update(frame(5)))
  assert.throws(()=>update({...frame(6),ratio:.75}))
})
test('cup scale stays conditional on depth, reasonable overlap, detector quality and cropping',()=>{
  const table={label:'dining table',x:.5,y:.7,w:.75,h:.4,score:.76}
  const cup={label:'cup',x:.5,y:.45,w:.07,h:.1,score:.79}
  const data=createReconstruction()(frame(1,0,[table,cup]))
  assert.equal(data.hints.length,1)
  assert.ok(Math.abs(data.hints[0].low-.65)<1e-6)
  assert.ok(Math.abs(data.hints[0].high-1.4)<1e-6)
  for(const patch of [{x:.98},{y:.1},{score:.54}]){
    const v=createReconstruction()(frame(1,0,[table,{...cup,...patch}]))
    assert.deepEqual(v.hints,[])
  }
  assert.deepEqual(sizeHints([{b:cup,obj:{size:.1},z:1},{b:table,obj:{width:1},z:3}]),[])
})
test('depth-only estimates remain relative and exclude dynamic classes',()=>{
  const data=createReconstruction()({...frame(1,0,[{label:'person',x:.5,y:.5,w:.4,h:.4,score:.95}]),
    depth:Float32Array.from({length:19200},(_,i)=>i%160)})
  assert.equal(data.depth,true)
  assert.equal(data.points.some(p=>p.name==='person'),false)
  assert.ok(new Set(data.points.map(p=>p.y)).size>20)
})

test('two planes move at different rates and refine depth from shifted views',()=>{
  const update=createReconstruction()
  let first,last
  for(let seq=1;seq<=5;seq++){
    const observation=frame(seq)
    const {rgba}=observation
    const depth=observation.depth=new Float32Array(160*120)
    for(let y=0;y<120;y++){
      const near=y<60,shift=(seq-1)*(near?6:2)
      const start=160*y
      rgba.copyWithin(4*start,4*(start+shift),4*(start+160))
      rgba.fill(0,4*(start+160-shift),4*(start+160))
      depth.fill(near?2:1,start,start+160-shift)
    }
    last=update(observation)
    first??=last
  }
  assert.equal(last.state,'tracking')
  assert.ok(last.pose.t[0]<-.1 && last.pose.t[0]>-.2)
  const revised=last.points.filter(p=>p.views>1 && first.points.some(q=>p.id===q.id && Math.abs(q.y-p.y)>.005))
  assert.ok(revised.length>40)
})

test('a tentative cup cannot supply a scale and replay cannot modify a live map',()=>{
  const update=createReconstruction()
  const result=update(frame(1,0,[{label:'cup',score:.48,x:.5,y:.45,w:.1,h:.2},
    {label:'dining table',score:.8,x:.5,y:.7,w:.7,h:.5}]))
  assert.equal(result.points.filter(p=>p.source==='object').length,2)
  assert.deepEqual(result.hints,[])
  assert.throws(()=>update({...frame(2),source:'replay'}),/Source changed/)
})

test('project only associated features and visible objects on the analysed image',()=>{
  const update=createReconstruction()
  const cup={label:'cup',x:.25,y:.35,w:.1,h:.1,score:.9}
  const initial=update(frame(1,0,[cup]))
  const [mark]=projections(initial)
  assert.equal(mark.label,'cup')
  assert.ok(Math.abs(mark.x-.25)+Math.abs(mark.y-.35)<1e-6)
  const next=update(frame(2,8))
  assert.equal(projections(next).length,next.matched)
  assert.ok(projections(next).every(p=>!p.label))
  assert.deepEqual(projections({...next,state:'lost'}),[])
  assert.deepEqual(projections({...next,pose:null}),[])
  assert.deepEqual(projections({...next,matchedIds:undefined}),[])
  const point={source:'feature',id:8,x:.2,y:-1,height:.1}
  const sample={...next,points:[point],matchedIds:[8],ratio:.5,pose}
  const [p]=projections(sample)
  assert.ok(Math.abs(p.x-.82)+Math.abs(p.y-.42)<1e-6)
  assert.deepEqual(projections({...sample,pose:{...pose,t:[0,0,-2]}}),[])
  assert.deepEqual(projections({...sample,pose:{...pose,t:[1,0,0]}}),[])
  const joined={...sample,points:[point,{...point,id:9,x:.05}],matchedIds:[8,9],edges:[{a:8,b:9,tier:3}],
    structure:{tier:3,faces:1,sealed:false,loops:[[8,9]]}}
  const drawn=overlayModel(joined)
  assert.equal(drawn.lines.length,1)
  assert.equal(drawn.shapes.length,0)
  assert.deepEqual(overlayModel({...joined,state:'lost'}),{points:[],lines:[],shapes:[]})
})
test('revisit a familiar view and isolate incompatible or ambiguous views',()=>{
  const first=createReconstruction()
  first(frame(1))
  first(frame(2,3))
  const copy=()=>structuredClone({...first.checkpoint(),id:'a'})
  const resumed=resumeArea(frame(1,3),[copy()])
  assert.equal(resumed.process.checkpoint().id,'a')
  assert.equal(resumed.scene.accepted,3)
  assert.equal(resumed.scene.state,'tracking')
  assert.equal(resumeArea(frame(1),[copy(),copy()]).scene.accepted,1)
  assert.equal(resumeArea({...frame(1),ratio:.75},[copy()]).scene.accepted,1)
  const empty=frame(1)
  empty.rgba.fill(0)
  assert.equal(resumeArea(empty,[copy()]).scene.accepted,1)
})

test('a rectangle yields four distinct junctions and edges without inventing pose support',()=>{
  const f=frame(1)
  f.rgba.fill(0)
  for(let y=24;y<96;y++)f.rgba.fill(220,4*(y*160+32),4*(y*160+128))
  const update=createReconstruction()
  const scene=readEstimate(update(f))
  const corners=scene.points.filter(p=>p.kind==='corner')
  assert.equal(corners.length,4)
  for(const x of [32,127])for(const y of [24,95]){
    assert.ok(corners.some(p=>Math.hypot(128*p.x+80-x,60-128*p.height-y)<2))
  }
  assert.ok(scene.points.filter(p=>p.kind==='edge').length>15)
  assert.ok(scene.edges.length>=4)
  assert.equal(scene.structure.sealed,false)
  assert.equal(scene.structure.faces,1)
  assert.equal(scene.structure.tier,3)
  assert.ok(corners.every(p=>p.structure===3))
  assert.ok(update.checkpoint().landmarks.length<10)
  assert.equal(createMapper()({...f,persist:true}).waiting,true)
  f.boxes=[{label:'person',x:.5,y:.5,w:1,h:1,score:.96}]
  assert.ok(!createReconstruction()(f).points.some(p=>p.kind))
  assert.throws(()=>readEstimate({...scene,points:[{...corners[0],kind:'unknown'}]}))
})

test('live loss freezes geometry until there is a second consistent view of another area',()=>{
  const map=createMapper()
  const send=(seq,other=false,candidates)=>{
    // Reversing the RGBA array would recreate the same view rolled 180 degrees.
    const f=frame(seq,0,[],other?971:733)
    return map({...f,persist:true,candidates})
  }
  const start=send(1,false,[])
  const lost=send(2,true,[])
  assert.equal(lost.state,'lost')
  assert.deepEqual(lost.points,start.points.filter(p=>p.source!=='camera'))
  assert.equal(send(3).accepted,2)
  assert.equal(send(4,true,[]).state,'lost')
  const switched=send(5,true)
  assert.equal(switched.rebased,true)
  assert.equal(switched.accepted,1)
  assert.equal(send(6,true).state,'tracking')
  const familiar=send(7,false,[{...structuredClone(start.checkpoint),id:'first'}])
  assert.equal(familiar.checkpoint.id,'first')
  assert.equal(familiar.rebased,true)
})

test('require a broad depth slope and consistent frames for a floor, reject flat and sideways views',()=>{
  const update=createReconstruction()
  const sample=(seq,depth,boxes=[])=>update({...frame(seq,0,boxes),depth})
  const slope=Float32Array.from({length:19200},(_,i)=>Math.floor(i/160))
  assert.equal(sample(1,slope).floor,null)
  assert.equal(sample(2,slope).floor,null)
  const scene=sample(3,slope),floor=readEstimate(scene).floor
  assert.equal(floor.views,3)
  assert.ok(floor.normal[2]<-.5 && floor.offset>0)
  const next=createReconstruction(structuredClone(update.checkpoint()))({...frame(1),depth:slope})
  assert.equal(next.floor.views,4)
  assert.throws(()=>readEstimate({...scene,floor:{...floor,normal:[0,0,0]}}))
  assert.throws(()=>readEstimate({...scene,floor:{...floor,offset:Infinity}}))
  assert.equal(sample(4,new Float32Array(19200)).floor,null)
  const wall=Float32Array.from(slope,(_,i)=>i%160)
  for(let i=5;i<9;i++)assert.equal(sample(i,wall).floor,null)
  const table={label:'table',x:.5,y:.75,w:1,h:.5,score:.85}
  for(let i=9;i<13;i++)assert.equal(sample(i,slope,[table]).floor,null)
  assert.equal(sample(13,null).floor,null)
})

test('floor spacing follows the tilted plane and omits a missing camera',()=>{
  const floor={normal:[0,-.6,-.8],offset:2}
  const point={x:3,y:-3.2,height:2.4}
  const measure=floorSpacing(floor,point,{x:0,y:0,height:0})
  assert.ok(Math.abs(measure.height-2)<1e-6)
  assert.ok(Math.abs(measure.distance-5)<1e-6)
  assert.equal(floorSpacing(floor,point).distance,null)
})

test('a keyboard near a broad planar surface vetoes a floor estimate',()=>{
  const update=createReconstruction()
  const keyboard={label:'keyboard',score:.82,x:.5,y:.78,w:.23,h:.08}
  const depth=Float32Array.from({length:19200},(_,i)=>Math.floor(i/160))
  for(let seq=1;seq<=5;seq++){
    const scene=update({...frame(seq,0,[keyboard]),depth})
    assert.equal(scene.state,seq===1?'initial':'tracking')
    assert.equal(scene.floor,null)
  }
})

test('retired corner descriptors can recover a known view but never leave the checkpoint',()=>{
  const update=createReconstruction()
  update(frame(1))
  update(frame(2))
  const seed=structuredClone(update.checkpoint())
  seed.anchors=seed.landmarks.filter(p=>p.repeat && p.kind==='corner').slice(0,100)
  assert.ok(seed.anchors.length>=16)
  const missing=frame(3)
  missing.rgba.reverse()
  const other=createReconstruction()
  other(missing)
  seed.landmarks=other.checkpoint().landmarks.map(l=>({...l,id:seed.nextId++}))
  const scene=createReconstruction(seed)(frame(1))
  assert.equal(scene.state,'tracking')
  assert.ok(scene.matched>=16)
  assert.ok(!JSON.stringify(scene).match(/"anchors"|"desc"|"rgba"/))
})

test('live unmatched depth stays out of the map until the model resolves it, including a resumed visit',()=>{
  const first=createMapper()
  const scene=first({...frame(1),persist:true})
  assert.ok(scene.pending>70)
  assert.equal(scene.points.filter(p=>p.source!=='camera').length,0)
  const seed=structuredClone(scene.checkpoint)
  const next=createMapper()
  const depth=Float32Array.from({length:19200},(_,i)=>i%160<80?1:2)
  const fresh=next({...frame(1),persist:true,depth,candidates:[{...seed,id:'A'}]})
  assert.equal(fresh.checkpoint.id,'A')
  const points=fresh.points.filter(p=>p.source==='feature')
  assert.ok(points.length>70)
  const ys=points.map(p=>p.y)
  assert.ok(Math.max(...ys)-Math.min(...ys)>.6)
  const repeat=next({...frame(2),persist:true})
  assert.deepEqual(repeat.points.filter(p=>p.source==='feature').map(p=>p.y),ys)
  // Previous releases did not mark the unit-depth fallback.
  delete seed.depthVersion
  for(const p of seed.landmarks)delete p.pending
  const repaired=createMapper()({...frame(1),persist:true,depth,candidates:[{...seed,id:'old'}]})
  assert.equal(repaired.checkpoint.id,'old')
  assert.ok(repaired.points.filter(p=>p.source==='feature' && Math.abs(p.y+1)>.1).length>40)
})

test('a half turn with no sensors stays in one live map and requires visual evidence',()=>{
  const map=createMapper()
  const depth=Float32Array.from({length:19200},(_,i)=>i%160)
  const start=map({...frame(1),persist:true,depth})
  const turned=frame(2)
  turned.rgba.reverse()
  const scene=map({...turned,persist:true,depth})
  assert.equal(scene.accepted,2)
  assert.equal(scene.state,'tracking')
  assert.ok(scene.pose.R[0][0]<-.98 && scene.pose.R[1][1]<-.98)
  assert.ok(scene.matched>=16)
  assert.ok(liveFeatures(turned,scene.pixelMatches).some(m=>m[2]>=3))
  assert.ok(liveFeatures(frame(3)).every(m=>m[2]<3))
  const blank=frame(3)
  blank.rgba.fill(0)
  const lost=map({...blank,persist:true,attitude:[90,0,0,0,true]})
  assert.equal(lost.state,'lost')
  assert.equal(lost.pose,null)
  assert.deepEqual(lost.pixelMatches,[])
  assert.ok(start.points.length>20)
})

test('device angles account for screen rotation and cannot establish a camera position alone',()=>{
  const axes=cameraAxes([90,0,0,90,false])
  const upright=cameraAxes([0,0,0,0,false])
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)assert.ok(Math.abs(axes[i][j]-upright[i][j])<1e-7)
  const update=createReconstruction()
  const b={label:'cup',x:.5,y:.5,w:.2,h:.1,score:.85,tentative:true}
  const scene=update({...frame(1,0,[b]),persist:true,attitude:[5,90,30,0,true]})
  assert.ok(!scene.points.some(p=>p.name==='cup'))
  assert.ok(!Object.hasOwn(update.checkpoint(),'attitude'))
  for(const attitude of [[0,0,0],[0,0,0,0,1],[0,0,0,100,true],[0,0,99,0,false],[NaN,0,0,90,true]]){
    assert.throws(()=>update({...frame(2),attitude}),/orientation/)
  }
})

test('structure ranks a corner, a line, a face and a sealed shell',()=>{
  const corner={source:'feature',kind:'corner',id:1,name:'Corner',x:0,y:0,height:0,views:1,time:1}
  assert.equal(structure([corner]).tier,1)
  assert.equal(structure([corner]).edges.length,0)
  const chain=[0,1,2,3].map(i=>({source:'feature',kind:'corner',id:i+1,name:'Corner',x:i,y:0,height:0,views:1,time:1}))
  const open=structure(chain)
  assert.equal(open.sealed,false)
  assert.equal(open.edges.length,3)
  assert.equal(open.tier,2)
  const cube=[]
  let id=1
  for(const x of [0,1])for(const y of [0,1])for(const height of [0,1])
    cube.push({source:'feature',kind:'corner',id:id++,name:'Corner',x,y,height,views:2,time:1})
  const closed=structure(cube)
  assert.equal(closed.sealed,true)
  assert.equal(closed.tier,5)
  assert.equal(closed.faces,6)
  assert.equal(closed.edges.length,12)
  assert.equal(closed.loops.length,6)
  assert.ok(closed.loops.every(loop=>loop.length===4))
  const read=readEstimate({schema:'sbs.estimate/1',source:'photo',state:'tracking',direction:null,
    points:cube.map(p=>({...p,structure:closed.weight.get(p.id)})),edges:closed.edges,
    structure:{tier:closed.tier,faces:closed.faces,sealed:true}})
  assert.equal(read.structure.tier,5)
  assert.equal(read.points.every(p=>p.structure===5),true)
  assert.equal(structure(cube,()=>false).edges.length,0)
  assert.equal(structure(cube,()=>false).tier,1)
  assert.throws(()=>readEstimate({...read,points:read.points,edges:[{a:1,b:2,tier:9}]}))
})

test('image contrast keeps a real edge and drops a line across a blank area',()=>{
  const gray=new Float32Array(160*120).fill(40)
  for(let y=0;y<120;y++)for(let x=80;x<160;x++)gray[y*160+x]=110
  assert.equal(lineSupported(gray,80,20,80,100),true)
  assert.equal(lineSupported(gray,30,20,30,100),false)
  assert.equal(lineSupported(gray,20,60,140,60),false)
  for(let y=48;y<62;y++)for(let x=80;x<160;x++)gray[y*160+x]=40
  assert.equal(lineSupported(gray,80,16,80,104),true)
  for(let y=30;y<95;y++)for(let x=80;x<160;x++)gray[y*160+x]=40
  assert.equal(lineSupported(gray,80,16,80,104),false)
  assert.equal(lineSupported(gray,80,50,82,51),false)
})

test('a shared structure sample keeps dots and lines and drops descriptors',()=>{
  const scene={schema:'sbs.estimate/1',source:'live',state:'tracking',direction:null,
    pixelMatches:[[1,2,[9,8,7]]],pose:{R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]},
    points:[{source:'feature',kind:'corner',id:4,name:'Corner',x:1,y:2,height:3,views:2,time:5,structure:3,desc:[1,2,3]}],
    edges:[{a:4,b:4,tier:3},{a:1,b:4,tier:3}],
    structure:{tier:3,faces:1,sealed:false}}
  const sample=reviewGeometry(scene)
  assert.equal(sample.schema,'sbs.estimate/1')
  assert.equal(Object.hasOwn(sample,'pixelMatches'),false)
  assert.equal(Object.hasOwn(sample.points[0],'desc'),false)
  assert.equal(sample.points[0].structure,3)
  assert.equal(sample.edges.length,0)
  assert.equal(sample.pose.t.length,3)
  assert.equal(Object.hasOwn(sample,'pixelMatches'),false)
  const pack=reviewPackage(sample,[{videoMs:1000,elapsedMs:4000,estimate:sample},{videoMs:2000,elapsedMs:5000,estimate:sample}])
  assert.equal(pack.schema,'sbs.review-geometry/1')
  assert.equal(pack.samples.length,2)
  assert.equal(pack.samples[1].videoMs,2000)
  assert.equal(readEstimate(pack).structure.tier,3)
  assert.equal(reviewGeometry({...scene,points:[]}),null)
})

test('turn disagreement freezes the map, even through a candidate search, then recovers in the same area',()=>{
  const map=createMapper()
  const sample=(seq,alpha)=>map({...frame(seq),persist:true,attitude:[alpha,90,0,0,false],candidates:[]})
  const first=sample(1,0)
  assert.ok(first.levelled)
  for(let i=2;i<=5;i++){
    const lost=sample(i,25)
    assert.equal(lost.state,'lost')
    assert.ok(lost.conflict)
    assert.equal(lost.pose,null)
    assert.equal(lost.accepted,1)
    assert.ok(!lost.checkpoint && !lost.rebased)
    assert.deepEqual(lost.pixelMatches,[])
  }
  const back=sample(6,0)
  assert.equal(back.state,'tracking')
  assert.equal(back.accepted,2)
  assert.ok(Math.hypot(...back.pose.t)<1e-9)
  assert.ok(back.pose.R.flat().every((v,i)=>Math.abs(v-first.pose.R.flat()[i])<1e-9))
  assert.ok(!JSON.stringify(back.checkpoint).includes('attitude'))
})

test('gravity levels a new area, survives reload and never reorients an older world',()=>{
  const angles=[148,57,23,90,false]
  const R=levelRotation(angles)
  assert.equal(levelRotation([0,0,0,0,false]),null)
  for(let i=0;i<3;i++){
    assert.ok(Math.abs(R[i][1]+cameraAxes(angles)[2][i])<1e-8)
    for(let j=0;j<3;j++)assert.ok(Math.abs(R[i].reduce((v,x,k)=>v+x*R[j][k],0)-(i===j?1:0))<1e-8)
  }
  const create=attitude=>createMapper()({...frame(1),persist:true,attitude})
  const check=create(angles).checkpoint
  assert.equal(check.levelled,true)
  const reload=createReconstruction(structuredClone(check))
  const bad=reload({...frame(1),persist:true,attitude:[0,90,0,0,false]})
  assert.ok(bad.conflict && !bad.pose)
  assert.deepEqual(reload.checkpoint().pose.R,R)
  const old=create(null).checkpoint
  delete old.levelled
  const resume=createReconstruction(old)({...frame(1),persist:true,attitude:angles})
  assert.equal(resume.levelled,false)
  assert.equal(resume.state,'tracking')
})

test('a pure turn preserves the optical centre and adds no triangulation, a sideways step can translate',()=>{
  const map=createMapper()
  const start=map({...frame(1),persist:true,attitude:[0,0,0,0,false]})
  const next=frame(2)
  next.rgba.reverse()
  const roll=map({...next,persist:true,attitude:[180,0,0,0,false]})
  assert.equal(roll.state,'tracking')
  assert.ok(roll.pose.R[0][0]<-.99)
  assert.equal(roll.points.filter(p=>p.views>1).length,0)
  assert.ok(Math.hypot(...roll.pose.t)<.02)
  assert.ok(roll.pending>=start.pending && !roll.points.some(p=>p.source==='feature'))
  const step=createMapper()
  step({...frame(1),persist:true,attitude:[0,90,0,0,false]})
  const moved=step({...frame(2,9),persist:true,attitude:[0,90,0,0,false]})
  assert.ok(moved.pose.t[0]<-.05)
  assert.ok(moved.points.some(p=>p.views>1))
})

test('live overlay re-finds mapped pixels, verifies current edges and keeps raw candidates opt-in',()=>{
  const map=createMapper(),depth=Float32Array.from({length:19200},(_,i)=>i%160)
  map({...frame(1),persist:true,depth})
  const scene=map({...frame(2),persist:true,depth})
  const current=frame(3)
  const fresh=liveOverlay(current,scene.pixelMatches,scene)
  assert.ok(fresh.dots.length>30 && fresh.dots.every(d=>d[2]>=3))
  assert.ok(fresh.model?.lines.length)
  assert.equal(liveOverlay(current,[],scene).dots.length,0)
  assert.ok(liveOverlay(current,[],scene,true).dots.length>0)
  assert.equal(liveOverlay(current,scene.pixelMatches.slice(0,1),scene).model,null)
  const other=frame(4,0,[],18423)
  assert.deepEqual(liveOverlay(other,scene.pixelMatches,scene),{dots:[],model:null})
  const mirrored=liveOverlay(current,scene.pixelMatches,scene,false,true)
  assert.equal(mirrored.dots[0][0]+fresh.dots[0][0],159)
})

test('known perspective pans and tilts track without inventing sideways movement or depth',()=>{
  // Inverse-render a pinhole image independently of the mapper.
  for(const axis of ['pan','tilt'])for(const degrees of [-14,8,18]){
    const angle=degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
    const map=createMapper(),a=frame(1),b=frame(2)
    b.rgba.fill(0)
    for(let y=0;y<120;y++)for(let x=0;x<160;x++){
      const u=(x-80)/128,v=(y-60)/128
      const [X,Y,Z]=axis==='pan'?[u*c-s,v,u*s+c]:[u,v*c-s,v*s+c]
      const j=Math.round(80+128*X/Z),k=Math.round(60+128*Y/Z)
      if(j>=0 && k>=0 && j<160 && k<120)b.rgba.fill(a.rgba[(k*160+j)*4],(y*160+x)*4,(y*160+x+1)*4)
    }
    const depth=Float32Array.from({length:19200},(_,i)=>i%160)
    const before=[0,90,0,0,false]
    const after=axis==='pan'?[(degrees+360)%360,90,0,0,false]:[0,90+degrees,0,0,false]
    map({...a,persist:true,depth,attitude:before})
    const last=map({...a,seq:2,persist:true,depth,attitude:before})
    b.attitude=after
    if(degrees===8){
      const moved=liveOverlay(b,last.pixelMatches,last,false,false,before)
      assert.ok(moved.dots.length>10)
      assert.equal(liveOverlay(b,last.pixelMatches,last).dots.length,0)
      assert.equal(liveOverlay({...b,attitude:[40,90,0,0,false]},last.pixelMatches,last,false,false,before).dots.length,0)
    }
    const scene=map({...b,seq:3,persist:true})
    assert.equal(scene.state,'tracking')
    assert.ok(scene.matched>=16)
    assert.ok(Math.hypot(...scene.pose.t)<1e-8)
    assert.ok(!scene.points.some(p=>p.views>1))
    assert.ok(Math.abs(scene.pose.R[axis==='pan'?0:1][2]-s)<1e-7)
    // Compare projected 3D landmarks with detections on the new pixels.
    const projected=new Map(projections(scene).map(p=>[p.id,p]))
    const errors=scene.pixelMatches.map(([x,y,,id])=>{
      const p=projected.get(id)
      return Math.hypot(x-160*p.x,y-120*p.y)
    }).sort((a,b)=>a-b)
    assert.ok(errors.length>=16)
    assert.ok(errors[Math.floor(.95*errors.length)]<1.5)
  }
})

test('a steep plane accepted without orientation cannot become a floor in an upright, levelled area',()=>{
  const depth=Float32Array.from({length:19200},(_,i)=>Math.floor(i/160))
  for(const beta of [90,45]){
    const map=createMapper()
    let scene
    for(let seq=1;seq<=5;seq++)scene=map({...frame(seq),persist:true,attitude:[0,beta,0,0,false],
      depth:seq%2?depth:null,skipDepth:seq%2===0})
    assert.ok(scene.levelled)
    if(beta===90)assert.equal(scene.floor,null)
    else assert.equal(scene.floor?.views,3)
  }
})
