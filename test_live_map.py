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
    late.wait_for_function("mode.textContent.includes('World map · relative units')")
    assert late.is_hidden('#delete') and 'points' in late.inner_text('#count')
    late.close()
    page.evaluate('hideTest(true)')
    page.wait_for_function("!document.querySelector('#field video').srcObject")
    saved=context.new_page()
    saved.goto(args.url+'point-map.html')
    saved.wait_for_function("mode.textContent.includes('World map · relative units')")
    print('Reopened',saved.inner_text('#room'))
    assert 'points' in saved.inner_text('#count')
    # Storage denial must keep the current scene usable and leave saved IDs intact.
    before=saved.locator('#room option[value=world]').all_text_contents()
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
    saved.wait_for_function("mode.textContent.includes('World map · relative units')")
    assert saved.locator('#room option[value=world]').all_text_contents()==before
    # Drive the public channel with deterministic geometry across a tracking
    # interruption, a feed restart, and a separate coordinate frame.
    host=context.new_page()
    host.goto(args.url)
    host.evaluate("""async()=>{
      const {publisher}=await import('./live-map.js')
      const link=document.createElement('a')
      link.href='./point-map.html'
      const bus=publisher(link)
      window.viewerURL=link.href
      window.emit=(state,seq,area='same')=>{
        const p={source:'feature',name:'Corner',id:seq,time:Date.now(),views:2,
          kind:'corner',x:.3,y:-1,height:.1}
        const camera={source:'camera',name:'Camera',id:0,time:p.time,views:1,x:0,y:0,height:0}
        const scene={schema:'sbs.estimate/1',source:'live',state:'tracking',
          direction:{x:0,y:-1,height:0},area,seq,matched:16,points:[p,camera],
          floor:{normal:[0,0,-1],offset:.5,views:4}}
        if(seq===2){p.kind='edge';p.name='Edge'}
        bus.publish(state,state==='frame'?scene:null)
      }
      emit('loading')
    }""")
    monitor=context.new_page()
    monitor.goto(host.evaluate('viewerURL'))
    monitor.wait_for_function("liveBar.dataset.state==='loading'")
    host.evaluate("emit('frame',1)")
    frame(monitor)
    monitor.click('#top')
    host.evaluate("emit('frame',2)")
    frame(monitor,2)
    assert '3 of 3' in monitor.inner_text('#count')
    assert 'along floor' in monitor.inner_text('#detail')
    assert 'Corners' in monitor.inner_text('#layers') and 'Edges' in monitor.inner_text('#layers')
    host.evaluate("emit('loading')")
    monitor.wait_for_function("liveBar.dataset.state==='loading'")
    assert '2 of 2' in monitor.inner_text('#count') and 'along floor' not in monitor.inner_text('#detail')
    assert monitor.get_attribute('#top','aria-pressed')=='true'
    host.evaluate("emit('frame',1)")
    monitor.wait_for_function("liveBar.dataset.state==='tracking'")
    assert '3 of 3' in monitor.inner_text('#count')
    host.evaluate("emit('frame',2,'other')")
    frame(monitor,2)
    assert '2 of 2' in monitor.inner_text('#count') and 'Area changed' in monitor.inner_text('#notice')
    assert monitor.get_attribute('#top','aria-pressed')=='true'
    print('Corners, edges, floor spacing, restart continuity and area separation passed')
    # A reset restarts the mapper without stopping video. Deletion stops
    # further writes even when the camera keeps sending frames.
    monitor.close()
    saved.close()
    page.evaluate("hideTest(false)")
    page.click('#camera')
    control=new_view()
    frame(control,2)
    old=control.evaluate("""async()=> (await (await import('./world-store.js')).areas()).map(a=>a.id)""")
    control.once('dialog',lambda d:d.accept())
    control.click('#newWorld')
    control.wait_for_function("worldResult.textContent.includes('New world')")
    control.wait_for_function("liveStats.textContent.includes('Relative depth')",timeout=90000)
    control.wait_for_function("""async old=>{
      const db=await import('./world-store.js')
      const list=await db.areas()
      return list.length && !list.some(a=>old.includes(a.id)) && (await db.areas(0)).length &&
        (await db.savedArea(list[0].id)).points.length>30
    }""",arg=old,timeout=15000)
    control.once('dialog',lambda d:d.accept())
    control.click('#deleteWorld')
    control.wait_for_function("worldResult.textContent.includes('deleted')")
    page.wait_for_function("mapStop.disabled && !mapStart.disabled && mapSave.disabled")
    page.wait_for_timeout(1300)
    assert page.evaluate("document.querySelector('#field video').srcObject.active")
    assert control.evaluate("""async()=>{
      const db=await import('./world-store.js')
      return (await db.library()).list.length===0 && !(await db.joins()).length &&
        !(await db.checkpoint('missing')) && !document.querySelector('#count').textContent
    }""")
    page.click('#stop')
    print('Live reset started an isolated world. Delete stopped mapping and left video running.')
    assert not errors,errors
    print('Window lifecycle, visibility, pause, restart, storage and hidden stop passed')
    browser.close()
