import {test} from 'node:test'
import assert from 'node:assert/strict'
import {unproject,collector,ruler} from './handheld.js'
import {readPoints,roomPoints,openMaps} from './point-map.js'

const room={name:'Office',width:4,length:3}
const survey={schema:'sbs.survey/1',room,origin:[7,-1,2],right:[7,-1,6],
  samples:[{kind:'wall',name:'Side',point:[6,-1,2],end:[4,-1,2],vertices:[[6,1.5,2]],time:10}],
  cloud:[[6,0,4,12]]}
const view={projectionMatrix:[1,0,0,0,0,1,0,0,0,0],transform:{matrix:[1,0,0,0,0,1,0,0,0,0,1,0,2,3,4,1]}}
test('depth unprojects downward, forward and rotated cameras in one local frame',()=>{
  assert.deepEqual(unproject(view,.5,.5,2),[2,3,2])
  assert.deepEqual(unproject(view,.75,.75,2),[3,2,2])
  const down={...view,transform:{matrix:[1,0,0,0,0,0,-1,0,0,1,0,0,3,3,4,1]}}
  assert.deepEqual(unproject(down,.5,.5,2),[3,1,4])
  const side={...view,transform:{matrix:[0,0,-1,0,0,1,0,0,1,0,0,0,2,3,4,1]}}
  assert.deepEqual(unproject(side,.5,.5,2),[0,3,4])
  for(const d of [NaN,0,-2,.1,7,Infinity])assert.equal(unproject(view,.5,.5,d),null)
})
test('handheld origin, voxel suppression, invalid returns and capture cap',()=>{
  const c=collector([2,3,4],2)
  for(const pos of [[2,3,2],[2.01,3,2],[NaN,3,4],[2,1,4],[9,1,1]])c.add(pos,'depth',10)
  assert.deepEqual(c.points.map(p=>[p.x,p.y,p.height]),[[0,-2,0],[0,0,-2]])
  const data={schema:'sbs.points/1',frame:'local',name:'test',points:c.points}
  assert.deepEqual(readPoints(data),data)
  assert.throws(()=>readPoints({...data,frame:'gps'}))
})
test('room adapter preserves upper corners and survey height in rotated coordinates',()=>{
  const [map]=openMaps(survey)
  assert.deepEqual(map.points.map(p=>[p.x,p.y,p.height]),[[0,1,0],[0,3,0],[0,1,2.5],[2,1,1]])
  assert.deepEqual(openMaps(map),[map])
  assert.throws(()=>openMaps({...survey,cloud:[[6,0,50,10]]}))
  assert.throws(()=>openMaps({...survey,cloud:Array(1001).fill([6,0,4,10])}))
})
test('manual moves, corrected sightings and unknown image depths stay separate',()=>{
  const desk={type:'item',name:'Desk',x:1,y:2,time:10}
  const floor={type:'estimate',name:'Bag',x:2,y:2,time:30}
  const rooms=[{...room,placements:[desk,{...desk,name:'Seat'}],sightings:[floor,
    {...floor,corrected:true},{name:'Bag',type:'sighting',image:{x:.5,y:.2}}]},
    {...room,name:'Other',placements:[{...desk,time:20}]}]
  const map=roomPoints(rooms,0)
  assert.deepEqual(map.points.map(p=>[p.name,p.height]),[['Seat',null],['Bag',null]])
  assert.deepEqual(openMaps({units:'metres',origin:'top left',rooms})[0],map)
  assert.throws(()=>readPoints({...map,points:[{...map.points[0],height:0}]}))
})

test('initial heading is fixed for an entire scan',()=>{
  const c=collector([0,0,0],100,[0,0,-1])
  c.add([0,0,-2],'depth',10)
  c.add([-3,1,0],'depth',20)
  assert.deepEqual(c.points.map(p=>[p.x,p.y,p.height]),[[2,0,0],[0,-3,1]])
})

test('measure stable raw points in one 3D frame and reject stale or interrupted readings',()=>{
  const r=ruler()
  const observe=(p,t,source='depth')=>r.observe(p,source,t)
  const a=[0,1,-2],b=[.3,1.4,-3.2]
  observe(a,0);observe(a,180);observe(b,360)
  assert.equal(r.mark(360),null)
  observe(a,540);observe(a,720);observe(a,900)
  assert.equal(r.mark(1200),null)
  observe(a,1500);observe(a,1680);observe(a,1860)
  assert.ok(r.mark(1860).start)
  observe(b,2040);observe(b,2220);observe(b,2400,'surface')
  assert.equal(r.mark(2400),null)
  observe(b,2580,'surface');observe(b,2760,'surface')
  assert.ok(Math.abs(r.mark(2760).metres-1.3)<1e-6)
  assert.equal(r.started(),false)
  observe(a,3000);observe(a,3180);observe(null,3360);observe(a,3540)
  assert.equal(r.ready(3540),false)
  r.reset()
  assert.equal(r.mark(3540),null)
})

test('thin surfaces are detected independent of viewing angle, camera and outlier boxes',async()=>{
  const {mostlyPlanar}=await import('./point-map.js')
  const wall=Array.from({length:200},(_,i)=>({x:i%20,y:1+i%20,height:Math.floor(i/20),source:'feature'}))
  assert.ok(mostlyPlanar([...wall,{source:'camera',y:100},{source:'object',y:50}]))
  assert.ok(!mostlyPlanar(wall.map((p,i)=>({...p,y:3*Math.sin(i*137)}))))
})
