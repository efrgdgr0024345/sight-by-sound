// Classic worker so the MediaPipe WASM loader can use importScripts.
// A second opinion never delays the fast detector or the warning loop.
const root='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304'
async function start(){
  const {FilesetResolver,ObjectDetector}=await import(root+'/vision_bundle.mjs')
  const files=await FilesetResolver.forVisionTasks(root+'/wasm')
  const model=await ObjectDetector.createFromOptions(files,{
    baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/int8/1/efficientdet_lite2.tflite'},
    scoreThreshold:.5,maxResults:12
  })
  self.onmessage=({data:image})=>{
    try{
      const {width,height}=image
      const boxes=model.detect(image).detections.map(({boundingBox:b,categories:[c]})=>({
        kind:c.categoryName,score:c.score,x:160*(b.originX+b.width/2)/width,
        y:120*(b.originY+b.height/2)/height,w:160*b.width/width,h:120*b.height/height
      }))
      postMessage(boxes)
    }finally{image.close()}
  }
  postMessage('ready')
}
start().catch(()=>postMessage('failed'))
