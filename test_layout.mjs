import {test} from 'node:test'
import assert from 'node:assert/strict'
import {register,components,position,combine,offset,orient} from './world-layout.js'
import {bearing,readFix,readStatus,sensorMessage,sensorNumbers} from './map-location.js'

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
