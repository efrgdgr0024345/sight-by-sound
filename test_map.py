"""Exercise a measured room and a fixed, public camera fixture. Pairing is covered in test_pair.py."""
import base64
import json
import shutil
import sys
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'))
    p=b.new_page(viewport={'width':1200,'height':900})
    mapping='--map-feed' in sys.argv
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(12000)
    if '--model' in sys.argv:
        model=Path(sys.argv[sys.argv.index('--model')+1])
        p.route('https://huggingface.co/**',lambda route:route.fulfill(path=model,
            headers={'access-control-allow-origin':'*'}))
    p.goto(sys.argv[1]+'?laboratory&v=43')
    p.get_by_text('Build 43 · Current',exact=True).wait_for()
    p.click('#mapLink')
    for selector,value in [('roomName','Test room'),('roomWidth','5'),('roomLength','4')]:
        p.fill('#'+selector,value)
    p.click('#newRoom button')
    p.select_option('#placeType','wall')
    p.fill('#itemName','Kitchen wall')
    for selector,value in [('itemX','0'),('itemY','1'),('wallX','4'),('wallY','1')]:
        p.fill('#'+selector,value)
    p.click('#placeItem button')
    for name,x,detail in [('Keys','1','on the desk'),('Keys','3','in a bowl'),('TV remote','2','sofa')]:
        p.fill('#itemName',name)
        p.fill('#itemDetail',detail)
        p.fill('#itemX',x)
        p.fill('#itemY','3')
        p.click('#placeItem button')
    assert p.locator('#plan circle').count()==3
    assert p.locator('#roomHistory li').count()==4
    p.reload()
    p.click('#mapLink')
    for query,location in [('Where did I put the keys?','in a bowl'),('remote','sofa'),('wall','4, 1')]:
        p.fill('#findItem',query)
        p.click('#lookup button')
        assert location in p.inner_text('#foundItem') and 'desk' not in p.inner_text('#foundItem')
    print('Measured wall, placement history, persistence and item search passed')
    p.set_viewport_size({'width':360,'height':740})
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    p.set_viewport_size({'width':1200,'height':900})
    if len(sys.argv)>2:
        # Deliver a canvas stream through the same laptop UI, without a second physical device.
        photo=base64.b64encode(Path(sys.argv[2]).read_bytes()).decode()
        p.evaluate("""async url=>{
          const img=new Image()
          img.src=url
          await img.decode()
          const canvas=document.createElement('canvas')
          canvas.width=640;canvas.height=480
          const g=canvas.getContext('2d')
          setInterval(()=>g.drawImage(img,0,0,640,480),60)
          const stream=canvas.captureStream(15)
          // A canvas stream has no WebRTC capture clock. Simulate the
          // receiver's metadata explicitly, with and without a capture time.
          const callback=HTMLVideoElement.prototype.requestVideoFrameCallback
          HTMLVideoElement.prototype.requestVideoFrameCallback=function(listener){
            return callback.call(this,(now,meta)=>listener(now,{...meta,captureTime:window.timed?now-30:undefined}))
          }
          const append=document.head.append.bind(document.head)
          document.head.append=node=>{
            if(!node.src?.includes('/assets/peerjs-'))return append(node)
            window.Peer=class {
              on(event,fn){
                if(event==='open')fn()
                if(event==='connection')this.attach=fn
                if(event==='call')setTimeout(()=>{
                  const pc=new EventTarget()
                  pc.localDescription=pc.remoteDescription={sdp:'a=fingerprint:sha-256 AA:BB'}
                  pc.connectionState='connected'
                  window.confirmSharing=()=>this.attach({
                    peer:'test-phone',label:'tracking-v1',serialization:'json',open:true,
                    peerConnection:pc,close(){},send(packet){
                      window.reply=packet
                      if(packet.dots?.length)window.freshReply=packet
                      window.echo=[packet.posePing,performance.now()+5000]
                    },on(type,cb){
                      if(type==='open')cb()
                      if(type==='data')window.sendPoll=cb
                    }
                  })
                  fn({peer:'test-phone',answer(){},close(){},peerConnection:pc,
                      on(e,c){if(e==='stream')c(stream)}})
                },100)
              }
              destroy(){}
            }
            node.onload()
          }
        }""",'data:image/jpeg;base64,'+photo)
        p.click('#pairButton')
        p.wait_for_function('typeof window.confirmSharing==="function"')
        assert p.is_hidden('#labStart') and p.is_disabled('#camera')
        if mapping: assert p.is_disabled('#mapStop')
        p.evaluate('confirmSharing()')
        p.evaluate('''()=>{
          window.phonePoll={time:1,attitude:[45,90,0,0,true],mapStatus:{gps:'ready',direction:'ready',tilt:'ready'},
            mapFix:{lat:1,lon:2,age:0,accuracy:5,heading:45}}
          window.poller=setInterval(()=>{
            sendPoll({...phonePoll,time:++phonePoll.time})
            sendPoll({time:0,mapStatus:'off'})
          },150)
        }''')
        p.locator('#placeStatus').filter(has_text='Compass ready').wait_for(timeout=5000)
        p.locator('#placeNumbers').filter(has_text='Rotation active').wait_for(timeout=5000)
        p.evaluate("clearInterval(poller)")
        assert 'Direction 45°' in p.text_content('#placeNumbers')
        p.locator('#placeStatus').filter(has_text='status unavailable').wait_for(timeout=6000)
        assert not p.inner_text('#placeNumbers')
        p.evaluate("sendPoll({time:++phonePoll.time,mapStatus:'off'})")
        p.locator('#placeStatus').filter(has_text='tilt off').wait_for(timeout=5000)
        print('Lab ignored an old poll and expired missing phone readings')
        p.wait_for_selector('#recordClip:enabled',timeout=32000)
        assert p.input_value('#frequency')=='300' and p.input_value('#volume')=='100'
        if mapping:
            p.wait_for_function("mapQuality.textContent.includes('live ·')",timeout=80000)
            assert not p.evaluate("scenePanel.open") and p.inner_text('#runType')=='Live'
            with p.expect_popup() as popup:
                p.click('#pointLink')
            viewer=popup.value
            viewer.wait_for_function("liveStats.textContent.includes('Frame')")
            start=int(viewer.inner_text('#liveStats').split(' ')[1])
            print('Confirmed sharing automatically started analysis, tapping and mapping',viewer.inner_text('#liveStats'))
            p.click('#sceneLink')
        p.wait_for_selector('#recordClip:enabled',timeout=32000)
        if mapping:
            p.wait_for_function("document.querySelector('#mapQuality').textContent.includes('live ·')",timeout=30000)
            p.wait_for_function("document.querySelector('#mapProgress').textContent.includes('Comparing views')")
            p.wait_for_function("!mapPreview.hidden && previewInfo.textContent.includes('Orange corners')")
            viewer.wait_for_function("n=>parseInt(liveStats.textContent.split(' ')[1])>n",arg=start)
            p.evaluate("sendPoll({time:++phonePoll.time,mapStatus:'off'})")
            # With no capture time, a current angle alone cannot steer the map.
            assert 'Visual only' in p.inner_text('#mapQuality')
            assert p.evaluate('!reply.dots && reply.dotAge==null && Number.isFinite(reply.posePing)')
            p.evaluate('''()=>{
              window.timed=true
              const poll=()=>{
                const turns=Array.from({length:24},(_,i)=>[(23-i)*24,phonePoll.attitude])
                sendPoll({...phonePoll,time:performance.now()+5000,poseEcho:window.echo,turns})
              }
              window.poller=setInterval(poll,150)
              // Include a poll at the instant matching pixels become available.
              // A slow test machine may spend the entire 200 ms budget between ticks.
              window.onMatch=new MutationObserver(()=>{
                if(pointStatus.textContent.includes('recent map matches'))poll()
              })
              onMatch.observe(pointStatus,{childList:true})
            }''')
            p.wait_for_function("""()=>mapQuality.textContent.includes('Rotation aligned') &&
                window.freshReply?.dots?.length>0""",timeout=30000)
            assert p.evaluate('Number.isFinite(freshReply.dotAge) && freshReply.dotAge>=0 && freshReply.dotAge<200')
            assert p.evaluate('!freshReply.turns && !freshReply.attitude && !freshReply.pixelMatches && !freshReply.pose')
            assert p.evaluate('freshReply.dots.every(d=>d.length===3 && d.every(Number.isInteger))')
            p.evaluate("""()=>{
              clearInterval(poller)
              onMatch.disconnect()
              sendPoll({time:performance.now()+5001,mapStatus:'off'})
            }""")
            p.wait_for_function("mapQuality.textContent.includes('Visual only')")
            print('Paired capture time, clock offset, rotation and opt-out passed')
            p.click('#mapPause')
            assert not p.text_content('#pointStatus')
            viewer.wait_for_function("liveBar.dataset.state==='paused'")
            assert 'Paused' in p.inner_text('#mapProgress')
            assert p.is_hidden("#mapPreview")
            p.click('#mapPause')
            p.wait_for_function("document.querySelector('#mapProgress').textContent.includes('Comparing views')")
            print('Live map, pause and same-view recovery passed',p.inner_text('#mapQuality'))
            p.click('#scenePanel summary')
        p.click('#recordClip')
        p.check('#rememberItems')
        p.click('#floorSetup summary')
        p.click('#freezeFloor')
        p.wait_for_selector('#floorPicture:visible')
        rect=p.locator('#floorPicture').bounding_box()
        for x,y in [(.01,.01),(.99,.01),(.99,.99),(.01,.99)]:
            p.click('#floorPicture',position={'x':rect['width']*x,'y':rect['height']*y})
        assert 'Aligned' in p.inner_text('#floorStatus')
        p.wait_for_function("document.querySelector('#planList').textContent.includes('Estimate')",timeout=12000)
        print('Detected',p.inner_text('#sightings')[:260])
        p.uncheck('#rememberItems')
        p.click('#sightings button')
        p.fill('#itemName','Confirmed fixture')
        p.click('#placeItem button')
        assert 'Confirmed fixture' in p.inner_text('#planList')
        p.click('#finishClip')
        with p.expect_download() as event:
            p.click('#saveReview')
        with zipfile.ZipFile(event.value.path()) as z:
            boxes=[box for row in json.loads(z.read('tracking.json')) for box in row['boxes']]
            assert any(box.get('name') and box.get('confidence') for box in boxes)
            logs=[f for f in z.namelist() if f.endswith('.json') and f!='geometry.json']
            assert all(b'sbs.estimate' not in z.read(f) for f in logs)
            assert all(b'Test room' not in z.read(f) for f in z.namelist() if f.endswith('.json'))
            if 'geometry.json' in z.namelist():
                sample=json.loads(z.read('geometry.json'))
                assert sample['schema'] in ('sbs.estimate/1','sbs.review-geometry/1')
                assert all(key not in json.dumps(sample) for key in
                           ('pixelMatches','attitude','poseEcho','posePing','dotAge','turns'))
        p.click('#stop')
        if mapping:
            # The confirmed preview is still shared when only tapping stops.
            n=int(viewer.inner_text('#liveStats').split(' ')[1])
            viewer.wait_for_function("n=>parseInt(liveStats.textContent.split(' ')[1])>n",arg=n)
            assert 'Saved on this browser' in p.inner_text('#worldStorage')
            p.click('#unlink')
            viewer.wait_for_function("liveBar.dataset.state==='ended'")
            viewer.click('#liveToggle')
            viewer.wait_for_function("mode.textContent.includes('World map · relative units')")
            saved=viewer.evaluate("document.querySelector('#room').value")
            p.click('#pairButton')
            p.wait_for_function("!document.querySelector('#verify').hidden")
            p.evaluate("confirmSharing()")
            p.wait_for_function("worldStorage.textContent.includes('Recognised area')", timeout=70000)
            p.click('#unlink')
            viewer.reload()
            viewer.wait_for_function("mode.textContent.includes('World map · relative units')")
            assert viewer.evaluate("document.querySelector('#room').value")==saved
            assert viewer.locator('#room option[value=world]').count()==1
            print('Re-pairing recognised and extended the saved world area')
            assert p.is_hidden('#mapPreview') and p.is_disabled('#mapStop')
            viewer.close()
        assert 'No alignment' in p.inner_text('#floorStatus')
        print('Object names, scores, calibrated estimate, separate map storage and alignment reset passed')
    assert not errors,errors
    b.close()
