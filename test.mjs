import {test} from 'node:test'
import assert from 'node:assert/strict'
import {W,H,tracks,expansion,cue} from './motion.js'
function frame(cx,scale=1,shift=0,radius=23) {
  const data=new Uint8Array(W*H)
  for(let i=0;i<data.length;i++) {
    const x=(i%W-cx-shift)/scale, y=(Math.floor(i/W)-60)/scale
    if(Math.abs(x)<radius && Math.abs(y)<39)
      data[i]=128+40*Math.sin(x*.7+y*.2)+38*Math.cos(y*.8)+45*Math.sin(x*.34-y*.55)
  }
  return data
}
function measure(x,s,t=0) {
  return expansion(tracks(frame(x),frame(x,s,t)),.16)
}
for(const [zone,x] of [27,80,133].entries()) test('growth in zone '+zone,()=>{
  const slow=measure(x,1.07),fast=measure(x,1.14)
  assert.ok(slow[zone]>0 && fast[zone]>slow[zone])
  assert.ok(fast.every((v,i)=>i===zone || v===0))
})
for(const [name,s,t] of [['static',1,0],['translation',1,4],['shrinking',.9,0]])
  test(name,()=>assert.deepEqual(measure(80,s,t),[0,0,0]))
test('stronger and faster',()=>{
  assert.ok(cue(1).gain>cue(0).gain && cue(1).interval<cue(0).interval)
})

import {directionFor} from './motion.js'
test('wide central growth stays in both ears',()=>{
  for(const levels of [[1,1,1],[.79,.8,.81],[.25,.23,.22]])
    assert.equal(directionFor(levels),1)
})
test('asymmetric growth and quiet frames',()=>{
  assert.equal(directionFor([.6,.2,0]),0)
  assert.equal(directionFor([0,.1,.5]),2)
  assert.equal(directionFor([.02,0,.01]),-1)
})

test('large textured targets crossing zone boundaries stay on the dominant side',()=>{
  for(const cx of [24,30,74,80,86,130,136]){
    const initial=frame(cx,1,0,39)
    for(const scale of [.93,1,1.06,1.10,1.14]){
      const next=frame(cx,scale,0,39)
      const levels=expansion(tracks(initial,next),.15)
      assert.equal(directionFor(levels),scale>1?Math.floor(cx*3/W):-1,
        'centre '+cx+' scale '+scale)
    }
  }
})
