import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createReconstruction,resumeArea,frameSchema,locate,triangulate,sizeHints,projections} from './reconstruction.js'
import {readEstimate,readPoints} from './point-map.js'

const pose={R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]}
function frame(seq,shift=0,boxes=[]){
  const rgba=new Uint8ClampedArray(160*120*4)
  let seed=733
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
