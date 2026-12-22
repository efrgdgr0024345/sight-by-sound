"""Simulated WebXR browser tests. Does not measure real tracking quality."""
import json
from pathlib import Path
import shutil
import sys
from playwright.sync_api import sync_playwright

url=sys.argv[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    page=browser.new_page(viewport={'width':1200,'height':850})
    page.set_default_timeout(8000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("""(()=>{
      window.XRWebGLLayer=class {framebuffer=null}
      const make=async()=>{
        const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
        const transform={matrix,position:{x:0,y:0,z:0}}
        const view={projectionMatrix:matrix,transform}
        const session=Object.assign(new EventTarget(),{
          visibilityState:'visible',depthUsage:window.sparse?'':'cpu-optimized',
          requestReferenceSpace:async type=>type==='local'?(window.space=new EventTarget()):new EventTarget(),
          requestHitTestSource:async()=>({cancel(){}}),
          updateRenderState(){},
          async end(){session.dispatchEvent(new Event('end'))},
          requestAnimationFrame(fn){
            requestAnimationFrame(now=>fn(now,{
              getViewerPose:()=>window.trackingLost?null:{emulatedPosition:false,transform,views:[view]},
              getDepthInformation:()=>({getDepthInMeters:(x,y)=>2+x*.4+(window.extra||0)}),
              getHitTestResults:()=>[{getPose:()=>({transform:{position:{x:1+(window.offset||0),y:-1,z:-1}}})}]
            }))
          }
        })
        return session
      }
      Object.defineProperty(navigator,'xr',{value:{isSessionSupported:async()=>true,requestSession:make}})
    })()""")
    def wait(id,text):
        page.wait_for_function("(args)=>document.getElementById(args[0]).textContent.includes(args[1])",arg=[id,text])
    page.goto(url+'point-map.html')
    wait('empty','No saved')
    page.click('#example')
    wait('mode','Synthetic example')
    assert page.is_disabled('#save')
    page.click('#local')
    wait('empty','No saved')
    page.click('#scan')
    wait('walkStatus','Depth scan')
    page.click('#walkMark')
    wait('walkReading','Start marked')
    page.evaluate('window.extra=1.25')
    page.click('#walkMark')
    wait('walkReading','1.25 m')
    page.click('#walkMark')
    page.evaluate('window.trackingLost=true')
    wait('walkStatus','Tracking lost')
    assert page.is_disabled('#walkMark') and page.inner_text('#walkMark')=='Mark start'
    page.click('#walkPause')
    wait('walkStatus','Paused')
    page.click('#walkFinish')
    wait('mode','Handheld')
    with page.expect_download() as event:
        page.click('#save')
    data=json.loads(event.value.path().read_text())
    assert len(data['points'])>=200 and all(p['source']=='depth' for p in data['points'])
    page.reload()
    wait('mode','Handheld')
    page.click('#top')
    page.click('#next')
    page.click('#in')
    page.focus('#plot')
    page.keyboard.press('ArrowUp')
    assert page.get_attribute('#orbit','aria-pressed')=='true'
    page.click('#reset')
    page.fill('#search','absent')
    wait('empty','No matching')
    page.click('#all')
    page.evaluate('window.sparse=true')
    page.click('#scan')
    wait('walkStatus','Sparse scan')
    page.click('#walkFinish')
    wait('count','1 of 1 points')
    assert 'Height -1 m' in page.inner_text('#detail')
    page.click('#scan')
    wait('walkStatus','Sparse scan')
    page.click('#walkMark')
    page.evaluate('window.offset=.75')
    page.click('#walkMark')
    wait('walkReading','0.75 m')
    page.click('#walkReset')
    wait('walkReading','Hold the cross')
    page.evaluate("space.dispatchEvent(new Event('reset'))")
    wait('message','interrupted')
    assert page.locator('#room option').count()==2
    page.on('dialog',lambda d:d.accept())
    page.click('#delete')
    page.wait_for_function("document.querySelector('#room').length===1")
    page.set_input_files('#file','ios/example.json')
    wait('notice','1.30 m')
    wait('count','2 of 2 points')
    page.set_input_files('#file','examples/survey.json')
    wait('mode','File preview')
    wait('count','3 of 3 points')
    page.locator('#layers label:visible input').first.uncheck()
    wait('count','1 of 3 points')
    page.set_viewport_size({'width':360,'height':780})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.set_input_files('#file',dict(name='bad.json',mimeType='application/json',buffer=b'{'))
    wait('message','Invalid JSON')
    assert page.evaluate("!localStorage.getItem('sbs.rooms.v1')")
    fixture=json.loads(Path('examples/survey.json').read_text())
    page.evaluate("""s=>localStorage.setItem('sbs.rooms.v1',JSON.stringify([
      {name:'Other',width:3,length:3,placements:[],sightings:[]},
      {...s.room,surveys:[s],placements:[],sightings:[]}]))""",fixture)
    page.goto(url+'index.html#roomMap')
    page.wait_for_selector('#rooms:visible')
    page.select_option('#rooms','1')
    with page.expect_popup() as event:
        page.click('#viewPoints')
    popup=event.value
    popup.wait_for_function("document.querySelector('#count').textContent.includes('3 of 3')")
    assert popup.input_value('#room')=='room1'
    page.evaluate("localStorage.removeItem('sbs.rooms.v1')")
    popup.wait_for_function("document.querySelector('#room').length===1")
    assert not errors,errors
    browser.close()
    print('Handheld depth, sparse scan, interruption, storage, filters, export, import and room links passed')
