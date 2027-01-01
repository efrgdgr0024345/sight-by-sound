import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register,components,position,combine,offset,orient} from './world-layout.js'
import {attitudeAt,frameTime,watchVideo,peerClock,turned} from './pose-time.js'
import {readTurns,bearing,readFix,readStatus,sensorMessage,sensorNumbers} from './map-location.js'

function landmarks(n=35){
  let seed=23423
  return Array.from({length:n},(_,i)=>{
    const v=Array.from({length:49},()=>((seed=seed*16807%2147483647)%1000)-500)
    return {point:[i%7*.12,Math.floor(i/7)*.14,1+Math.sin(i)*.1],id:i+1,
      desc:Float32Array.from(v,x=>x/Math.hypot(...v))}
  })
}
const changed=rows=>rows.map(p=>{
  const [x,y,z]=p.point
  return {...p,point:[.3+2*z,.5+2*y,1-2*x]}
})
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)

test('a 3D join handles scale, rotation and outliers while rejecting ambiguous patches and lines',()=>{
  const a=landmarks(),b=changed(a)
  for(const p of b.slice(-4))p.point[1]+=1
  const fit=register(a,b)
  assert.equal(fit.support,31)
  close(fit.model.s,2)
  assert.equal(register(a,a.slice(0,15)),undefined)
  assert.equal(register(a,[...a,...a]),undefined)
  const line=a.map((v,i)=>({...v,point:[i*.1,0,1]}))
  assert.equal(register(line,line),undefined)
  assert.equal(register(a,a.map((p,i)=>({...p,point:[Math.cos(i),i/10,i%3]}))),undefined)
})
test('new overlap bridges older views, transforms pose and floor, and refines shared points without moving observations',()=>{
  const a=landmarks()
  const edge={from:'a',to:'b',...register(a,changed(a))}
  const ids=['a','b','c']
  assert.equal(components(ids,[edge]).length,2)
  const paths=components(ids,[edge,{...edge,from:'b',to:'c'}])
  assert.equal(paths.length,1)
  const [first,second,third]=paths[0]
  const convert=([x,y,z])=>({x,y:-z,height:-y,id:1,source:'feature',time:1,views:1})
  const p=convert(a[0].point)
  const q=convert(changed(changed(a))[0].point)
  const scene=position({points:[q],direction:{x:0,y:1,height:0},floor:{normal:[0,0,-1],views:4,offset:1.5}},third)
  close(scene.points[0].x,p.x);close(scene.points[0].y,p.y);close(scene.points[0].height,p.height)
  close(scene.direction.y,-1);close(scene.floor.offset,0)
  const group={parts:[first,second],points:[{...p,region:'a'}],joins:[edge]}
  const active={points:[convert(changed(a)[0].point)],state:'tracking'}
  active.points[0].x+=.04
  const out=combine(group,active,'b')
  assert.equal(out.points.length,1)
  close(out.points[0].y,p.y-.01)
  close(group.points[0].y,p.y)
  active.points[0].x+=.04
  close(combine(group,active,'b').points[0].y,p.y-.02)
})
test('GPS pins never join geometry. An optical bearing rotates a group north-up without supplying scale',()=>{
  const fix={lat:0,lon:179.999,age:100,accuracy:6,heading:90,forward:{x:0,y:-1,height:0}}
  const groups=components(['a','b'],[])
  assert.equal(groups.length,2)
  const meta=new Map([['a',{location:fix}],['b',{location:{...fix,heading:null}}]])
  assert.equal(orient(groups[0],meta),true)
  assert.equal(orient(groups[1],meta),false)
  const p=position({points:[{x:0,y:-2,height:0}]},groups[0][0]).points[0]
  close(p.x,2);close(p.y,0)
  const pin=offset(fix,{...fix,lon:-179.999})
  assert.ok(pin.east>220 && pin.east<225)
  close(pin.north,0)
  assert.equal(readFix({...fix,lat:91}),null)
  assert.equal(readFix({...fix,age:-1}),null)
  assert.equal(readFix({...fix,accuracy:200}),null)
  assert.equal(readFix({...fix,age:8001}),null)
  assert.equal(readFix({...fix,heading:360}).heading,null)
  assert.deepEqual(Object.keys(readFix(fix)),['lat','lon','accuracy','age','heading'])
})
test('reject relative orientation, a downward lens and bad compass accuracy',()=>{
  const event={alpha:270,beta:90,gamma:0,absolute:true}
  close(bearing(event),90)
  assert.equal(bearing({...event,beta:0}),null)
  assert.equal(bearing({...event,absolute:false}),null)
  assert.equal(bearing({beta:90,gamma:0,webkitCompassHeading:67,webkitCompassAccuracy:-1}),null)
  assert.equal(bearing({beta:90,gamma:0,webkitCompassHeading:67,webkitCompassAccuracy:10}),67)
})

test('phone sensor status accepts known states only and stays separate from measurements',()=>{
  const status={gps:'missing',direction:'ready',tilt:'ready'}
  assert.deepEqual(readStatus({...status,lat:2}),status)
  assert.equal(readStatus({...status,direction:'__proto__'}),null)
  assert.equal(readStatus({gps:'ready'}),null)
  assert.equal(readStatus('off'),'off')
  assert.match(sensorMessage({status:'off'},true),/on the phone/)
  assert.match(sensorMessage({status:null},true),/unavailable/)
  const sample={status,heading:359.99,tilt:-24}
  assert.match(sensorMessage(sample),/GPS unavailable · Compass ready · Tilt ready/)
  assert.equal(sensorMessage(sample),sensorMessage({...sample,heading:180,tilt:45}))
  assert.equal(sensorNumbers(sample),'Direction 0° · Tilt 24° up')
  assert.equal(sensorNumbers(null),'')
})

test('orientation uses frame time, interpolates across north and rejects stale or discontinuous readings',()=>{
  const a=[359,179,0,0,false],b=[1,-179,2,0,false]
  const samples=readTurns([[100,a],[20,b]],400)
  assert.deepEqual(attitudeAt(samples,340),[0,-180,1,0,false])
  assert.equal(attitudeAt(samples,456),null)
  assert.equal(attitudeAt(samples,230),null)
  assert.equal(attitudeAt(samples,null),null)
  assert.equal(turned(a,b,4),false)
  for(const other of [[90,179,0,0,false],[1,179,0,90,false],[1,179,0,0,true]]){
    assert.equal(turned(a,other),true)
    assert.equal(attitudeAt(readTurns([[100,a],[20,other]],400),340),null)
  }
  for(const invalid of [[[20,a],[23,b]],[[12,a],[12,b]],[[610,a]],[[0,[0]]],Array(25).fill([40,a])])
    assert.deepEqual(readTurns(invalid,400),[])
  assert.deepEqual(readTurns([[12,a]],null),[])
})

test('verified peer timing accounts for poll delay and rejects invented, slow and expired sync',()=>{
  const clock=peerClock()
  assert.equal(clock.align([90,110],245,250),null)
  // Phone clock is 800 ms ahead, packets take 10 ms each way, poll waits 130 ms.
  assert.equal(clock.align([clock.ping(100),910],1040,250),240)
  assert.equal(clock.align([clock.ping(250),1090],1200,440),400)
  assert.equal(clock.align(null,1220,500),420)
  assert.equal(clock.align(null,1220,700),null)
  assert.equal(clock.align(null,5000,4200),null)
  assert.equal(clock.align([clock.ping(4200),5100],5120,4420),null)
  assert.equal(clock.align([4200,5000],5120,4340),null)
})

test('remote frames need capture time, callbacks expire and stop with the feed',()=>{
  assert.equal(frameTime(null,300,true),null)
  assert.equal(frameTime(null,300,false),300)
  assert.equal(frameTime({seen:270},300,false),270)
  assert.equal(frameTime({seen:270},300,true),null)
  assert.equal(frameTime({seen:270,capture:310},300,true),null)
  assert.equal(frameTime({seen:80,capture:75},300,false),null)
  let callback,cancelled
  const clock=watchVideo({requestVideoFrameCallback(f){callback=f;return 4},cancelVideoFrameCallback(i){cancelled=i}})
  callback(280,{captureTime:150})
  assert.equal(clock.at(300,true),150)
  assert.equal(clock.at(500,true),null)
  clock.stop()
  assert.equal(cancelled,4)
  callback(610,{captureTime:530})
  assert.equal(clock.at(630,true),null)
})

import {retainedLines,pageLines} from './world-layout.js'
import {readEstimate} from './point-map.js'

const corner=(id,x=id*.01)=>({id,source:'feature',kind:'corner',name:'Corner',x,y:-1,height:0,views:1,time:1})
const wire=(a,b,tier=2)=>({a,b,tier})
test('world lines are bounded evidence, never inferred from nearby points or missing endpoints',()=>{
  const points=[corner(1),corner(2),corner(4001),{...corner(3),source:'object'}]
  const accepted=[wire(1,2,3),wire(2,4001,3),wire(1,4001,3)]
  const first=retainedLines(null,{points,edges:[...accepted,wire(1,2),wire(1,3),wire(1,9),
    wire(1,1),wire(2,1),wire(1,2,6),null],structure:{loops:[[1,2,4001],[1,2,3],[1,1,1]]}})
  assert.deepEqual(first.edges,accepted)
  assert.deepEqual(first.structure.loops,[[1,2,4001]])
  assert.deepEqual(pageLines(first,points.slice(0,2)).edges,[accepted[0]])
  assert.equal(pageLines(first,points.slice(2)).structure.faces,0)
  assert.deepEqual(pageLines(undefined,points).edges,[])
  // The third feature has retired. Only the first edge was tested and rejected.
  const next=retainedLines(first,{points:points.slice(0,2),edges:[]})
  assert.deepEqual(next.edges,accepted.slice(1))
  assert.equal(next.structure.faces,0)
  assert.equal(retainedLines(first,{points,edges:[]}).edges.length,0)
  const many=Array.from({length:850},(_,i)=>corner(i+1))
  assert.equal(retainedLines(null,{points:many,edges:many.map(p=>wire(p.id,p.id+1))}).edges.length,800)
})

test('combined lines follow region identities, verified aliases, live updates and sampling',()=>{
  const left={id:'left',transform:components(['a'],[])[0][0].transform}
  const right={...left,id:'right'}
  const parts=[left,right],points=[]
  for(const p of parts){
    const side=p===left?-1:1
    const active=[corner(1,0),corner(2,side),corner(3,side*2)]
    p.wires=retainedLines(null,{points:active,edges:[wire(1,2),wire(2,3)]})
    points.push(...position({points:active},p).points)
  }
  const group={parts,points,joins:[{from:'left',to:'right',ids:[[1,1],[2,2]]}]}
  const coords=scene=>{
    const valid=readEstimate(scene)
    const byId=new Map(valid.points.map(p=>[p.id,p.x]))
    return valid.edges.map(e=>[byId.get(e.a),byId.get(e.b)].sort((x,y)=>x-y))
      .sort((a,b)=>a[0]-b[0])
  }
  assert.deepEqual(coords(combine(group)),[[-2,-1],[-1,0],[0,1],[1,2]])
  const live={points:[corner(1,0),corner(2,.8)],edges:[],state:'tracking'}
  assert.deepEqual(coords(combine(group,live,'right')),[[-2,-1],[-1,0],[.8,2]])
  // No sampled endpoint, no segment. A second area's #3 cannot stand in.
  assert.deepEqual(coords(combine({...group,points:points.slice(0,-1)})),[[-2,-1],[-1,0],[0,1]])
  assert.equal(combine(group).points.length,5)
  assert.deepEqual(group.points.map(p=>p.id),[1,2,3,1,2,3])
})
