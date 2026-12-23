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

import {createDetector} from './motion.js'
function sequence(frames){
  const detect=createDetector()
  return frames.slice(1).map((b,i)=>detect(frames[i],b,tracks(frames[i],b),contours(b),.15))
}

test('confirm growth, stop on hold, resume, then suppress retreat',()=>{
  const decisions=sequence([12,13,14,15,15,15,15,15,16,17,18,17,16].map(r=>solid(80,r)))
  assert.deepEqual(decisions.map(d=>d.zone),[-1,-1,1,-1,-1,-1,-1,-1,1,1,-1,-1])
  assert.match(decisions[2].reason,/Outline #1 expanding/)
})

test('a global light change does not trigger tapping',()=>{
  const frames=[30,45,60,75].map(v=>new Uint8Array(W*H).fill(v))
  assert.ok(sequence(frames).every(d=>d.zone===-1 && d.reason==='Lighting shift'))
})

// Project a textured horizontal plane with 45 degree downward pitch.
// The growing rectangle is a separate foreground test layer.
function ground(t,centre){
  return Uint8Array.from({length:W*H},(_,i)=>{
    const x=i%W,y=Math.floor(i/W),v=(y-60)/100
    const X=(x-80)*Math.SQRT2/(100*(1+v)),Z=(1-v)/(1+v)+t*.3
    if(Math.max(Math.abs(x-centre),Math.abs(y-60))<11+t*9)return 255
    return 112+30*Math.sin(30*X+22*Z)+27*Math.sin(19*X-29*Z)+24*Math.sin(47*Z+8*X)
  })
}
test('moving floor stays quiet while foreground growth keeps its direction',()=>{
  for(const cx of [-100,28,80,132]){
    const decisions=sequence(Array.from({length:9},(_,i)=>ground(i*.15,cx)))
    const alerts=decisions.filter(d=>d.zone!==-1)
    if(cx<0)assert.equal(alerts.length,0)
    else {
      assert.ok(alerts.length>0)
      assert.ok(alerts.every(d=>d.zone===Math.floor(cx*3/W)))
    }
  }
})

import {createBoxTracker,supportedLabel} from './motion.js'
const object=(x,size,kind='a')=>({x,y:50,w:size,h:size,kind})
test('box growth follows individual detections across reordered results',()=>{
  const track=createBoxTracker()
  track([object(25,24),object(80,25)],0)
  assert.equal(track([object(80,25),object(25,27)],150).zone,-1)
  assert.equal(track([object(25,30),object(80,25)],300).zone,0)
  assert.equal(track([object(25,30)],450).zone,-1)
  assert.equal(track([object(25,25)],600).zone,-1)
})
test('jitter, lateral motion, gaps and changed classes cannot confirm growth',()=>{
  const track=createBoxTracker()
  for(const [t,x,w,k] of [[0,70,30],[150,73,31],[300,76,30],[450,79,31],
    [600,82,31],[750,85,36],[900,85,40,'b'],[1050,85,45,'b'],[1800,85,50,'b']]){
    assert.equal(track([object(x,w,k)],t).zone,-1)
  }
  track([],1950)
  assert.equal(track([object(85,55,'b')],2100).zone,-1)
})

import {readFileSync} from 'node:fs'
import {motionBuild} from './motion.js'
test('HTML and both module URLs use the same release number',()=>{
  const html=readFileSync(new URL('./index.html',import.meta.url),'utf8')
  const app=readFileSync(new URL('./app.js',import.meta.url),'utf8')
  assert.ok(html.includes('data-build="'+motionBuild+'"'))
  assert.ok(html.includes('app.js?v='+motionBuild+'"'))
  assert.ok(app.includes('const appBuild='+motionBuild+'\n'))
  assert.deepEqual([...app.matchAll(/motion\.js\?v=(\d+)/g)].map(m=>Number(m[1])),[motionBuild,motionBuild])
})

import {boxState} from './motion.js'
test('still, lateral, retreating and approaching boxes have distinct warning behaviour',()=>{
  const track=createBoxTracker()
  let time=0
  const state=(x,w)=>{
    const box=object(x,w)
    const {zone}=track([box],time+=150)
    return boxState(box,zone)
  }
  assert.equal(state(30,30),'new')
  assert.equal(state(30,30),'still')
  assert.equal(state(34,30),'moving')
  assert.equal(state(34,26),'moving')
  assert.equal(state(34,29),'moving')
  assert.equal(state(34,32),'approach')
  assert.equal(state(34,32),'still')
  assert.equal(boxState({x:25,rate:.5,moving:true},2),'moving')
})

import {floorProjection} from './motion.js'
test('measured floor patch handles perspective and rejects outside points',()=>{
  const project=floorProjection([[.25,.2],[.75,.2],[1,.8],[0,.8]])
  // Diagonals intersect at the image of the ground rectangle centre.
  const [x,y]=project(.5,.4)
  assert.ok(Math.abs(x-.5)<1e-8 && Math.abs(y-.5)<1e-8)
  assert.equal(project(.1,.21),null)
  assert.equal(project(.7,.9),null)
  assert.equal(floorProjection([[0,0],[1,1],[1,0],[0,1]]),null)
  assert.equal(floorProjection([[0,0],[0,0],[1,1],[0,1]]),null)
})

test('live names need repeated support and overlapping agreement independently of the tap decision',()=>{
  const track=createBoxTracker()
  const box={kind:'chair',x:40,y:65,w:28,h:32,score:.8}
  const observe=(t,score=.8)=>{
    const b={...box,score}
    track([b],t)
    return b
  }
  assert.equal(supportedLabel(observe(100),[box]),false)
  const twice=observe(250)
  assert.equal(supportedLabel(twice,[box]),true)
  assert.equal(supportedLabel(twice,null),false)
  assert.equal(supportedLabel(twice,[]),false)
  for(const patch of [{kind:'dog'},{x:80},{score:.4}]){
    assert.equal(supportedLabel(twice,[{...box,...patch}]),false)
  }
  assert.equal(supportedLabel(observe(400),null),true)
  assert.equal(supportedLabel(observe(550,.44),[box]),false)
  assert.equal(supportedLabel(observe(700),[box]),false)
  assert.equal(supportedLabel(observe(1400),[box]),false)
})
