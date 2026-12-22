"""Exercise automatic live mapping on a real public clip in a local browser."""
import argparse
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('clip',type=Path)
parser.add_argument('--model',type=Path)
args=parser.parse_args()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    context=browser.new_context()
    errors=[]
    context.on('page',lambda p:p.on('pageerror',lambda err: errors.append(str(err))))
    context.set_default_timeout(16000)
    if args.model:
        context.route('https://huggingface.co/**',lambda r:r.fulfill(path=args.model,
                      headers={'access-control-allow-origin':'*'}))
    # Provide recorded video to the single-device camera route. No map API calls.
    page=context.new_page()
    page.goto(args.url)
    page.evaluate("""()=>{
      const input=document.createElement('input')
      input.type='file'
      input.id='fixture'
      input.hidden=true
      document.body.append(input)
    }""")
    page.set_input_files('#fixture',args.clip)
    page.evaluate("""async ()=>{
      const clip=document.createElement('video')
      clip.loop=clip.muted=clip.playsInline=true
      clip.src=URL.createObjectURL(fixture.files[0])
      await clip.play()
      const canvas=document.createElement('canvas')
      canvas.width=clip.videoWidth;canvas.height=clip.videoHeight
      const g=canvas.getContext('2d')
      setInterval(()=>g.drawImage(clip,0,0),65)
      navigator.mediaDevices.getUserMedia=async()=>canvas.captureStream(15)
      // Emulate switching away on headless Chromium, where tabs stay visible.
      window.hideTest=hidden=>{
        Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
        document.dispatchEvent(new Event('visibilitychange'))
      }
    }""")
    def new_view():
        with page.expect_popup() as event:
            page.click('#pointLink')
        return event.value
    def frame(view,minimum=1):
        view.wait_for_function("""n=>parseInt(liveStats.textContent.split(' ')[1])>=n &&
             document.querySelector('#count').textContent.includes('points')""",arg=minimum,timeout=70000)
        return int(view.inner_text('#liveStats').split(' ')[1])
    early=new_view()
    page.click('#camera')
    page.evaluate('hideTest(true)')
    frame(early,3)
    page.evaluate('hideTest(false)')
    assert page.evaluate("!scenePanel.open && !sceneView.getAttribute('src')")
    n=frame(early)
    late=new_view()
    frame(late,n)
    direct=context.new_page()
    direct.goto(args.url+'point-map.html')
    frame(direct,n)
    assert not late.evaluate("localStorage.getItem('sbs.rooms.v1')")
    late.click('#top')
    frame(late,n+2)
    assert late.get_attribute('#top','aria-pressed')=='true'
    print('Early, late and direct viewers',late.inner_text('#liveStats'),flush=True)
    late.click('#liveToggle')
    late.click('#example')
    late.wait_for_function("mode.textContent.includes('Synthetic example')")
    frame(early,n+4)
    assert 'Synthetic example' in late.inner_text('#mode')
    late.click('#liveToggle')
    frame(late,n+4)
    early.close()
    direct.close()
    page.evaluate('hideTest(true)')
    page.wait_for_timeout(3100)
    frame(late,n+6)
    assert page.evaluate("document.querySelector('#field video').srcObject.active")
    page.evaluate('hideTest(false)')
    page.click('#scenePanel summary')
    page.click('#mapPause')
    late.wait_for_function("liveBar.dataset.state==='paused'")
    paused=late.inner_text('#liveStats')
    page.wait_for_timeout(700)
    assert late.inner_text('#liveStats')==paused
    page.click('#mapPause')
    frame(late,int(paused.split(' ')[1])+1)
    page.click('#stop')
    late.wait_for_function("liveBar.dataset.state==='ended'")
    assert 'Last estimate' in late.inner_text('#mode')
    page.click('#camera')
    frame(late,2)
    late.wait_for_function("['initial','tracking','lost'].includes(liveBar.dataset.state)")
    assert not page.locator('#mapClear').count()
    page.wait_for_function("worldStorage.textContent.includes('Saved on this browser')")
    print(page.inner_text('#worldStorage'))
    late.click('#liveToggle')
    late.wait_for_function("mode.textContent.includes('Saved world area')")
    assert late.is_hidden('#delete') and 'points' in late.inner_text('#count')
    late.close()
    page.evaluate('hideTest(true)')
    page.wait_for_function("!document.querySelector('#field video').srcObject")
    saved=context.new_page()
    saved.goto(args.url+'point-map.html')
    saved.wait_for_function("mode.textContent.includes('Saved world area')")
    print('Reopened',saved.inner_text('#room'))
    assert 'points' in saved.inner_text('#count')
    # Storage denial must keep the current scene usable and leave saved IDs intact.
    before=saved.locator('#room option[value^=area]').all_text_contents()
    assert before
    failure=saved.evaluate('''async()=>{
      const blocked=await import('./world-store.js?blocked')
      Object.defineProperty(window,'indexedDB',{value:null,configurable:true})
      let message=''
      const test=blocked.visit(text=>message=text)
      const candidates=await test.candidates(4/3)
      delete window.indexedDB
      return [message,candidates]
    }''')
    assert 'temporary' in failure[0] and failure[1]==[]
    saved.reload()
    saved.wait_for_function("mode.textContent.includes('Saved world area')")
    assert saved.locator('#room option[value^=area]').all_text_contents()==before
    assert not errors,errors
    print('Window lifecycle, visibility, pause, restart, storage and hidden stop passed')
    browser.close()
