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
})
