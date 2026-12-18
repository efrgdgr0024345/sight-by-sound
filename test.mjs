import {test} from 'node:test'
import assert from 'node:assert/strict'
import {W,H,tracks,expansion,cue} from './motion.js'
function frame(cx,scale=1,shift=0,radius=23,height=39) {
  const data=new Uint8Array(W*H)
  for(let i=0;i<data.length;i++) {
    const x=(i%W-cx-shift)/scale, y=(Math.floor(i/W)-60)/scale
    if(Math.abs(x)<radius && Math.abs(y)<height)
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

import {contours,edgeGrowth} from './motion.js'
function solid(cx,radius) {
  return Uint8Array.from({length:W*H},(_,i)=>
    Math.abs(i%W-cx)<=radius && Math.abs(Math.floor(i/W)-60)<=radius?150:0)
}
test('smooth expanding outlines trigger the correct zone',()=>{
  for(const cx of [24,30,74,80,86,130,136]){
    const prior=contours(solid(cx,22))
    for(const radius of [20,22,23,24,25]){
      const levels=edgeGrowth(prior,contours(solid(cx,radius)),.15)
      assert.equal(directionFor(levels),radius>22?Math.floor(cx*3/W):-1)
    }
  }
})
test('sideways solid outline and blank view stay quiet',()=>{
  const prior=contours(solid(80,22))
  for(const frame of [solid(84,22),new Uint8Array(W*H)])
    assert.equal(directionFor(edgeGrowth(prior,contours(frame),.15)),-1)
})
test('front tapping has shorter gaps and greater per-ear gain across the range',()=>{
  for(let step=0;step<=100;step++){
    const level=step/100, side=cue(level,0), front=cue(level,1)
    assert.deepEqual(side,cue(level,2))
    assert.ok(front.interval<side.interval && front.interval>=160)
    assert.ok(front.perEar>side.perEar && front.perEar<=.31)
    if(step>0)assert.ok(side.interval<cue(level-.01,0).interval && front.perEar>cue(level-.01,1).perEar)
  }
  assert.ok(cue(1,0).interval<cue(0,1).interval)
})

test('forward priority yields to rapid side growth',()=>{
  assert.equal(directionFor([.6,.45,0]),1)
  assert.equal(directionFor([.95,.45,0]),0)
  assert.equal(directionFor([0,.45,.95]),2)
})
test('high contrast target partly above the frame expands on each side',()=>{
  for(const cx of [28,80,132]){
    const upper=r=>contours(Uint8Array.from({length:W*H},(_,i)=>
      Math.abs(i%W-cx)<r && Math.floor(i/W)<r+4?190:10))
    assert.equal(directionFor(edgeGrowth(upper(16),upper(19),.15)),Math.floor(cx*3/W))
  }
})

test('subpixel growth in small textured patches distinguishes translation and shrinkage',()=>{
  for(const cx of [24,30,74,80,86,130,136]){
    const small=(scale,shift=0)=>frame(cx,scale,shift,9.05,9.05)
    const initial=small(1)
    const zone=next=>directionFor(expansion(tracks(initial,next),.15))
    for(const scale of [1.10,1.14])assert.equal(zone(small(scale)),Math.floor(cx*3/W))
    for(const next of [initial,small(.93),small(1,4),small(1,-4)])assert.equal(zone(next),-1)
  }
})
