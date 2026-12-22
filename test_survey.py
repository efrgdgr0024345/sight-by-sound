"""Browser contract test. Synthetic WebXR poses exercise the adapter, not real sensor accuracy."""
import json
import shutil
import sys
from playwright.sync_api import sync_playwright

url = sys.argv[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width':360,'height':780})
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("""(()=>{
      window.XRWebGLLayer=class {framebuffer=null}
      const make=async()=>{
        const session=Object.assign(new EventTarget(),{
          visibilityState:'visible',
          requestReferenceSpace:async type=>type==='local'?(window.xrLocal=new EventTarget()):new EventTarget(),
          requestHitTestSource:async()=>({cancel(){}}),
          updateRenderState(){},
          async end(){session.dispatchEvent(new Event('end'));window.closedXR=true},
          requestAnimationFrame(fn){
            requestAnimationFrame(now=>fn(now,{
              getViewerPose:()=>window.xrTrackingLost?null:{emulatedPosition:false},
              getHitTestResults:()=>[{getPose:()=>({transform:{position:window.aim}})}],
              detectedPlanes:window.planes||[],
              getPose:()=>({transform:{matrix:new DOMMatrix().toFloat32Array()}})
            }))
          }
        })
        return session
      }
      Object.defineProperty(navigator,'xr',{value:{isSessionSupported:async()=>true,requestSession:make}})
    })()""")
    page.goto(url)
    page.click('#surveyLink')
    for key,value in [('roomName','Study'),('roomWidth','4'),('roomLength','3')]:
        page.fill('#'+key,value)
    page.click('#newRoom button')
    page.click('#surveyPanel summary')
    page.wait_for_selector('#importSurvey:visible')
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.check('#sweep')
    page.evaluate("window.aim={x:0,y:0,z:0}")
    page.click('#scanRoom')
    page.wait_for_selector('#xrCapture:enabled')
    page.click('#xrCapture')
    page.evaluate('window.xrTrackingLost=true')
    page.wait_for_selector('#xrCapture:disabled')
    page.evaluate('window.aim={x:4,y:0,z:0};window.xrTrackingLost=false')
    page.click('#xrCapture')
    page.fill('#xrName','Desk')
    page.evaluate("""window.aim={x:1,y:0.8,z:2}
      window.planes=[{orientation:'vertical',polygon:[
        {x:1,y:0,z:1},{x:3,y:0,z:1},{x:3,y:2,z:1},{x:1,y:2,z:1}]}]""")
    page.wait_for_function("document.querySelector('#xrCount').textContent.includes('1 possible')")
    page.click('#xrCapture')
    page.select_option('#xrKind','wall')
    page.fill('#xrName','Divider')
    assert 'wall start' in page.inner_text('#xrCapture')
    page.click('#xrCapture')
    assert page.is_disabled('#xrFinish')
    page.evaluate('window.aim={x:2,y:0.8,z:2}')
    page.wait_for_function("()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))")
    page.click('#xrCapture')
    page.wait_for_function("()=>document.querySelector('#xrCount').textContent.includes('surface points')")
    page.click('#xrFinish')
    page.wait_for_selector('#planList li')
    assert page.evaluate('window.closedXR')
    assert 'height 0.8 m' in page.inner_text('#planList')
    assert page.locator('#planList li').count()==3
    with page.expect_download() as event:
        page.click('#exportSurvey')
    data=json.loads(event.value.path().read_text())
    assert data['samples'][0]['point']==[1,.8,2]
    assert data['cloud'] and data['samples'][-1]['vertices']
    assert not page.is_checked('#sweep')
    page.click('#scanRoom')
    page.wait_for_selector('#xrCapture:enabled')
    page.evaluate("xrLocal.dispatchEvent(new Event('reset'))")
    page.wait_for_selector('#xrOverlay',state='hidden')
    assert 'without saving' in page.inner_text('#surveyStatus')
    assert page.locator('#planList li').count()==3
    page.goto(url+'?laboratory')
    page.click('#mapLink')
    page.click('#surveyPanel summary')
    page.wait_for_selector('#importSurvey:visible')
    assert page.is_disabled('#scanRoom')
    def submit(obj, text):
        page.set_input_files('#importSurvey',{'name':'test.json','mimeType':'application/json',
                                               'buffer':json.dumps(obj).encode()})
        page.wait_for_function("s=>document.querySelector('#surveyStatus').textContent.includes(s)",arg=text)
    submit(data,'already saved')
    submit(dict(data,room=dict(data['room'],name='Other')),'matching room')
    second=dict(data,origin=[7,-1,2],right=[7,-1,6],
                samples=[dict(data['samples'][0],point=[5,-.2,3.1],time=data['samples'][0]['time']+100)])
    second.pop('cloud')
    submit(second,'measurements added')
    assert '1.05 m right' in page.inner_text('#planList')
    page.fill('#findItem','desk')
    page.click('#lookup button')
    assert 'Survey estimate' in page.inner_text('#foundItem')
    page.on('dialog',lambda d:d.accept())
    page.click('#undoSurvey')
    assert '1 m right' in page.inner_text('#planList')
    page.click('#undoSurvey')
    assert not page.locator('#planList li').count()
    page.route('**/world-map.js*',lambda route:route.abort())
    page.goto(url)
    page.wait_for_function("document.querySelector('#mapStorage').textContent.includes('unavailable')")
    assert page.is_enabled('#camera') and page.is_enabled('#tests button:first-child')
    assert not errors,errors
    print('Mock AR, tracking loss, wall, item, download, persistence, import, fusion, search and undo passed')
    browser.close()
