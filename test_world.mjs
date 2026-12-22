import {test} from 'node:test'
import assert from 'node:assert/strict'
import {schema,alignment,readSurvey,buildMap} from './world-map.js'

const room={name:'Kitchen',width:4,length:3}
const item={kind:'item',name:'Desk',point:[1,1,2],time:100}
const wall={kind:'wall',name:'Partition',point:[1,0,1],end:[1,0,3],time:100}
const first={schema,room,origin:[0,0,0],right:[4,0,0],samples:[item,wall]}
const second={schema,room,origin:[7,-1,2],right:[7,-1,6],samples:[
  {...item,point:[5,0,3.1],time:200},
  {...wall,point:[4,1,3],end:[6,1,3],time:200}
]}

test('rotated, translated surveys agree on the same item and reversed wall',()=>{
  const [desk,partition]=buildMap(room,[second,first])
  assert.deepEqual(desk,{kind:'item',name:'Desk',time:200,x:1.05,y:2,height:1,count:2,spread:.1,conflict:false})
  assert.deepEqual(partition,{kind:'wall',name:'Partition',time:200,x:1,y:3,endX:1,endY:1,count:2,spread:0,conflict:false})
})
test('a move interrupts fusion even if a later observation returns to the old place',()=>{
  const moved={...item,time:150,point:[3,0,2]}
  const [desk]=buildMap(room,[second,{...first,samples:[item,moved]}])
  assert.equal(desk.count,1)
  assert.equal(desk.conflict,true)
  assert.equal(desk.x,1.1)
})
test('reject mismatched, untracked, degenerate or out-of-bounds data',()=>{
  for(const patch of [{schema:'v2'},{room:{...room,name:'Bedroom'}},{right:[0,0,0]},
    {origin:[0,.5,0]},{right:[3,0,0]},{samples:[]},{samples:Array(201).fill(item)},
    ...[{time:-1},{kind:'person'},{name:'Person'},{point:[1,null,1]},{point:[3,0,4]},
      {point:[NaN,0,1]},{point:[1,0]},{kind:'wall',end:item.point}].map(p=>({samples:[{...item,...p}]}))])
    assert.throws(()=>readSurvey({...first,...patch},room),RangeError)
})
test('imports discard unrelated fields and do not alias external data',()=>{
  const clean=readSurvey({...first,extra:true,samples:[{...item,video:'private'},wall]},room)
  assert.deepEqual(clean,first)
  assert.notEqual(clean.samples[0].point,item.point)
  assert.deepEqual(alignment(room,first.origin,first.right)([-.04,0,1]),[0,1,0])
})

test('published survey fixture works for an independent consumer',async()=>{
  const {readFile}=await import('node:fs/promises')
  const fixture=JSON.parse(await readFile(new URL('./examples/survey.json',import.meta.url),'utf8'))
  const [desk,wall]=buildMap({name:'Study',width:4,length:3},[fixture])
  assert.deepEqual([desk.x,desk.y,desk.height],[1,2,.8])
  assert.deepEqual([wall.x,wall.y,wall.endX,wall.endY],[1,1,3,1])
})
