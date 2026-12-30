import {test} from 'node:test'
import assert from 'node:assert/strict'
import {diagnosticZip,readReview} from './review-zip.js'

test('standalone review ZIP round trip with host geometry, without the app',async()=>{
  const host={W:160,H:120,boxColours:{still:'green'}}
  const session={build:23,source:'phone',coordinates:{width:160,height:120}}
  const tracking=[{videoMs:10,side:'Quiet',reason:'Test',boxes:[{state:'still',x:1,y:2,w:3,h:4}]}]
  const files=Object.entries({session,tracking,tapping:[],performance:[],errors:[]})
    .map(([key,value])=>[key+'.json',new Blob([JSON.stringify(value)])])
  const zip=await diagnosticZip([...files,['video.webm',new Blob(['fixture'])]])
  const {blob,recorded}=await readReview(zip,host)
  assert.deepEqual(recorded.tracking,tracking)
  assert.equal(await blob.text(),'fixture')
  await assert.rejects(readReview(zip,{...host,W:200}),/Invalid review/)
  const geometry={schema:'sbs.estimate/1',source:'live',state:'tracking',points:[{source:'feature',kind:'corner',id:1,name:'Corner',x:0,y:0,height:0,views:1,time:1,structure:1}],edges:[],structure:{tier:1,faces:0,sealed:false}}
  const withSample=await diagnosticZip([...files,['video.webm',new Blob(['fixture'])],['geometry.json',new Blob([JSON.stringify(geometry)])]])
  const opened=await readReview(withSample,host)
  assert.equal(opened.recorded.geometry.structure.tier,1)
  const estimate=opened.recorded.geometry
  const pack={schema:'sbs.review-geometry/1',final:estimate,samples:[{videoMs:1000,elapsedMs:1000,estimate}]}
  const trail=await diagnosticZip([...files,['video.webm',new Blob(['fixture'])],['geometry.json',new Blob([JSON.stringify(pack)])]])
  const timed=await readReview(trail,host)
  assert.equal(timed.recorded.geometry.samples[0].videoMs,1000)
  assert.equal(timed.recorded.tracking.length,1)
})
