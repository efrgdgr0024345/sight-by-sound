"""Run a public recorded clip over a real direct WebRTC link between two contexts.

Requires Playwright Firefox, internet for signalling and a working audio output.
Use a non-private WebM test clip of at least 10 seconds.
"""
import argparse
import io
import json
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('clip', type=Path)
parser.add_argument('--map-location',action='store_true',help='Simulate an explicitly enabled phone location')
parser.add_argument('--objects', action='store_true')
parser.add_argument('--controls',action='store_true',help='Exercise mixed recording controls and disconnect recovery')
parser.add_argument('--save-review', type=Path, help='Keep the review ZIP in a private location')
parser.add_argument('--frame-check', choices=['portrait','landscape'],
                    help='Add coloured corner markers and check rendered pixels with Pillow')
args = parser.parse_args()


def check_frame(page, selector):
    from io import BytesIO
    from PIL import Image
    video = page.locator(selector)
    page.wait_for_function("""selector=>{
        const v=document.querySelector(selector)
        if(v.readyState<2)return false
        const c=document.createElement('canvas')
        const g=c.getContext('2d')
        g.drawImage(v,0,0,100,100)
        return g.getImageData(2,2,1,1).data[0]>190
    }""", arg=selector, timeout=9000)
    ratio = video.evaluate('v=>v.videoWidth/v.videoHeight')
    assert abs(ratio-(9/16 if args.frame_check=='portrait' else 16/9))<.02
    if selector!='#preview':
        box = video.bounding_box()
        assert abs(box['width']/box['height']-ratio)<.01, box
        for layer in ['#overlay','#zones']:
            bounds = page.locator(layer).bounding_box()
            assert all(abs(v-bounds[k])<1 for k,v in box.items()), (layer,box,bounds)
    image = Image.open(BytesIO(video.screenshot())).convert('RGB')
    w, h = image.size
    # Account for letterboxing in the phone and laptop previews.
    fw, fh = min(w,h*ratio), min(h,w/ratio)
    for x,y,expected in [(-1,-1,(1,0,0)),(1,-1,(0,1,0)),(-1,1,(0,0,1)),(1,1,(1,1,0))]:
        rgb = image.getpixel((int(w/2+x*.48*fw),int(h/2+y*.48*fh)))
        assert tuple(int(v>125) for v in rgb)==expected, (selector,image.size,rgb,expected)
    print(selector, image.size, 'all four corners visible')


with sync_playwright() as pw:
    browser = pw.firefox.launch()
    laptop = browser.new_page()
    phone = browser.new_page(viewport={'width': 360, 'height': 780})
    errors = []
    for page, role in [(laptop, 'laboratory'), (phone, 'camera')]:
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.url + '?' + role)
        page.wait_for_selector('#pairButton')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    laptop.evaluate("""()=>{
      navigator.mediaDevices.getUserMedia=()=>{throw Error('Unexpected laptop camera request')}
      window.notes=[]
      const start=OscillatorNode.prototype.start
      OscillatorNode.prototype.start=function(...params){
        window.notes.push(this.frequency.value)
        return start.apply(this,params)
      }
    }""")
    phone.evaluate("""()=>{
      const input=document.createElement('input')
      input.type='file'
      input.id='fixture'
      input.hidden=true
      document.body.append(input)
    }""")
    phone.set_input_files('#fixture', args.clip)
    phone.evaluate("""async frameCheck=>{
      const clip=window.clip=document.createElement('video')
      clip.src=URL.createObjectURL(document.querySelector('#fixture').files[0])
      clip.muted=true
      await new Promise((resolve,reject)=>{
        clip.onloadeddata=resolve
        clip.onerror=()=>reject(Error('Video decode failed'))
      })
      const c=document.createElement('canvas')
      c.width=frameCheck==='portrait'?360:640
      c.height=frameCheck==='portrait'?640:360
      const g=c.getContext('2d')
      setInterval(()=>{
        const {width:w,height:h}=c
        g.drawImage(clip,0,0,w,h)
        if(frameCheck){
          for(const [i,colour] of ['red','lime','blue','yellow'].entries()){
            g.fillStyle=colour
            g.fillRect(i%2?w*.92:0,i>1?h*.92:0,w*.08,h*.08)
          }
        }
      },65)
      navigator.mediaDevices.getUserMedia=async constraints=>{
        if(constraints.audio || constraints.video.facingMode.exact!=='environment')
          throw Error('Expected rear camera only')
        return window.feed=c.captureStream(15)
      }
    }""",args.frame_check)
    if args.map_location:
        phone.evaluate('''()=>{
          window.watches=0
          window.DeviceOrientationEvent={requestPermission:async()=>'granted'}
          window.pitch=45
          setInterval(()=>dispatchEvent(Object.assign(new Event('deviceorientation'),
            {alpha:270,beta:pitch,gamma:0,absolute:true})),300)
          Object.defineProperty(navigator,'geolocation',{value:{
            watchPosition(fn){
              watches++
              const fix=()=>fn({coords:{latitude:0.0123456,longitude:0.002,accuracy:4},timestamp:Date.now()})
              fix()
              return setInterval(fix,1000)
            },
            clearWatch(id){clearInterval(id);watches--}
          }})
        }''')
        assert not phone.is_checked('#placeWorld')
        phone.check('#placeWorld')
    phone.fill('#joinCode', '12')
    phone.click('#pairButton')
    assert 'three digits' in phone.inner_text('#linkState')
    laptop.click('#pairButton')
    laptop.wait_for_selector('#pairCode', timeout=25000)
    pin = laptop.inner_text('#pairCode')
    assert len(pin) == 3 and pin.isdigit()
    phone.fill('#joinCode', pin)
    phone.click('#pairButton')
    phone.wait_for_selector('#sendVideo', timeout=35000)
    laptop.wait_for_selector('#matchCode')
    assert len(phone.inner_text('#matchCode')) == 6
    assert phone.inner_text('#matchCode') == laptop.inner_text('#matchCode')
    assert phone.is_visible('#phoneMonitor')
    assert phone.is_hidden('#phoneRecorder')
    phone.evaluate('''()=>{window.MediaRecorder=class {
        constructor(){throw Error('Phone must never record video')}
    }}''')
    assert phone.locator('#phoneZones div').count()==3
    phone.evaluate("""()=>{
      // Hold back the phone's tracking requests to simulate a stalled return path.
      const send=RTCDataChannel.prototype.send
      RTCDataChannel.prototype.send=function(...args){
        if(this.label==='tracking-v1' && window.holdTracking)return
        return send.apply(this,args)
      }
      window.rects=[]
      const ctx=document.querySelector('#phoneOverlay').getContext('2d')
      const stroke=ctx.strokeRect.bind(ctx)
      ctx.strokeRect=(x,y,w,h)=>{
        if(ctx.lineWidth===1 || ctx.lineWidth===1.8)
          rects.push([x+w/2,y+h/2,w,h,ctx.strokeStyle])
        stroke(x,y,w,h)
      }
      window.zoneStates=new Set()
      new MutationObserver(()=>{
        document.querySelectorAll('#phoneZones div').forEach(d=>zoneStates.add(d.dataset.state))
      }).observe(document.querySelector('#phoneZones'),{attributes:true,subtree:true})
    }""")
    laptop.select_option('#mode', 'objects' if args.objects else 'motion')
    if args.map_location:
        assert phone.evaluate('watches')==0
    phone.click('#sendVideo')
    laptop.wait_for_function("document.querySelector('#preview').videoWidth>0")
    assert laptop.evaluate("!document.querySelector('#preview').srcObject.getAudioTracks().length")
    if args.frame_check:
        check_frame(phone,'#preview')
        check_frame(laptop,'#preview')
    laptop.wait_for_function("runType.textContent==='Live' && frequency.value==='300' && volume.value==='100'")
    laptop.wait_for_function("document.querySelector('#processing').textContent.includes('ms/frame')", timeout=35000)
    if args.frame_check:
        check_frame(laptop,'#field video')
    live_message = "document.querySelector('#phoneStatus').textContent==='Live laptop tracking'"
    phone.wait_for_function(live_message,timeout=15000)
    assert phone.evaluate("""()=>{
      const bounds=s=>document.querySelector(s).getBoundingClientRect()
      const v=bounds('#preview'), c=bounds('#phoneOverlay')
      return ['x','y','width','height'].every(k=>Math.abs(v[k]-c[k])<1)
    }""")
    phone.evaluate('window.holdTracking=true')
    phone.wait_for_function("document.querySelector('#phoneStatus').textContent.includes('delayed')",timeout=3000)
    assert phone.evaluate("""()=>[...document.querySelectorAll('#phoneZones div')].every(d=>!d.dataset.state) &&
        !document.querySelector('#phoneOverlay').getContext('2d').getImageData(0,0,640,480).data.some(v=>v)""")
    phone.wait_for_function("document.querySelector('#phoneRecState').textContent.includes('unknown')",timeout=4000)
    assert phone.is_disabled('#phoneStart') and phone.is_disabled('#phoneStop')
    phone.evaluate('window.holdTracking=false')
    phone.wait_for_function(live_message,timeout=8000)
    phone.wait_for_selector('#phoneStart:enabled')
    if args.controls:
        # Both devices control just one laptop recorder. Keep the existing clip until cleared there.
        phone.evaluate('clip.play()')
        for start_page, start_id, stop_page, stop_id in [
                (laptop,'#recordClip',phone,'#phoneStop'), (phone,'#phoneStart',laptop,'#finishClip')]:
            start_page.click(start_id)
            phone.wait_for_selector('#phoneStop:enabled')
            phone.wait_for_function("document.querySelector('#phoneClock').textContent>='0:01'",timeout=5000)
            stop_page.click(stop_id)
            laptop.wait_for_selector('#saveReview:enabled')
            phone.wait_for_function("document.querySelector('#phoneRecState').textContent.includes('Save review ZIP')")
            assert phone.is_disabled('#phoneStart') and phone.is_disabled('#phoneStop')
            laptop.click('#discardClip')
            phone.wait_for_selector('#phoneStart:enabled')
        print('Both mixed start and stop combinations passed')
        phone.click('#phoneStart')
        phone.wait_for_selector('#phoneStop:enabled')
        phone.wait_for_timeout(1600)
        phone.click('#unlink')
        laptop.wait_for_selector('#saveReview:enabled',timeout=12000)
        assert phone.is_hidden('#phoneRecorder') and laptop.is_hidden('#captureFlag')
        with laptop.expect_download() as event:
            laptop.click('#saveReview')
        with zipfile.ZipFile(event.value.path()) as z:
            assert z.testzip() is None and len(z.read('video.webm'))>1000
            assert json.loads(z.read('tracking.json'))
        laptop.click('#reviewClip')
        laptop.wait_for_selector('#historyPlay:enabled')
        laptop.click('#historyPlay')
        laptop.wait_for_function("document.querySelector('#history video').currentTime>0.2")
        assert not errors, errors
        print('Disconnect finalised a playable clip with tracking on laptop')
        browser.close()
        raise SystemExit(0)
    phone.click('#phoneStart')
    phone.wait_for_selector('#phoneStop:enabled')
    assert phone.is_disabled('#phoneStart') and laptop.is_visible('#captureFlag')
    assert laptop.is_enabled('#finishClip') and laptop.is_disabled('#recordClip')
    phone.wait_for_function("document.querySelector('#phoneClock').textContent>='0:01'", timeout=5000)
    assert phone.evaluate('document.documentElement.scrollWidth<=innerWidth')
    print('Phone start confirmed by laptop')
    phone.evaluate('clip.play()')
    phone.wait_for_function('clip.currentTime>3',timeout=10000)
    phone.click('#phoneFrame',position={'x':35,'y':65})
    phone.wait_for_function("document.querySelector('#phoneImpact').textContent.startsWith('Impact 1')")
    phone.wait_for_function('clip.currentTime>6',timeout=10000)
    laptop.click('#field',position={'x':100,'y':80})
    assert 'Impact 2' in laptop.inner_text('#impactStatus')
    phone.wait_for_function('clip.currentTime>9', timeout=20000)
    print(laptop.inner_text('#transport'), laptop.inner_text('#processing'), laptop.inner_text('#stats'))
    print('Tap frequencies', laptop.evaluate('notes'))
    assert set(laptop.evaluate('notes')) <= {300}
    assert laptop.evaluate("document.querySelector('#field video').srcObject.active")
    assert phone.evaluate("!document.querySelector('#field video').srcObject")
    phone.click('#phoneStop')
    phone.wait_for_function("document.querySelector('#phoneRecState').textContent.includes('Save review ZIP')")
    assert phone.is_disabled('#phoneStart') and phone.is_disabled('#phoneStop')
    assert laptop.is_hidden('#captureFlag') and laptop.is_enabled('#saveReview')
    laptop.wait_for_selector('#saveClip:enabled')
    with laptop.expect_download() as event:
        laptop.click('#saveClip')
    saved = Path(event.value.path()).read_bytes()
    assert len(saved)>1000
    print('Saved clip bytes',len(saved))
    def export():
        with laptop.expect_download() as event:
            laptop.click('#exportRun')
        with zipfile.ZipFile(event.value.path()) as archive:
            assert archive.testzip() is None
            return {n:json.loads(archive.read(n)) if n.endswith('.json') else archive.read(n) for n in archive.namelist()}
    if args.map_location:
        assert phone.evaluate('watches')==1
        laptop.wait_for_function('''async()=>{
          const db=await import('./world-store.js')
          return (await db.areas()).some(a=>a.location?.lat===.0123456)
        }''',timeout=40000)
        for page in (phone,laptop):
            page.locator('#placeStatus').filter(has_text='GPS ready · Compass ready · Tilt ready').wait_for(timeout=7000)
            assert 'Direction 90°' in page.inner_text('#placeNumbers')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        phone.evaluate('window.pitch=0')
        laptop.locator('#placeStatus').filter(has_text='No direction at this angle').wait_for(timeout=7000)
        assert 'Direction' not in laptop.inner_text('#placeNumbers')
        phone.uncheck('#placeWorld')
        laptop.locator('#placeStatus').filter(has_text='GPS, compass and tilt off').wait_for(timeout=7000)
        assert not laptop.inner_text('#placeNumbers')
        assert phone.evaluate('watches')==0
    live = export()
    if args.map_location:
        assert '0.0123456' not in json.dumps(live) and 'mapFix' not in json.dumps(live) and 'mapStatus' not in json.dumps(live)
        print('Verified phone location, opt-out and recording isolation')
    assert {'tracking.json','tapping.json','performance.json','errors.json','session.json'} <= set(live) <= {
        'tracking.json','tapping.json','performance.json','errors.json','session.json','geometry.json'}
    if 'geometry.json' in live:
        assert live['geometry.json']['schema'] in ('sbs.estimate/1','sbs.review-geometry/1') and 'pixelMatches' not in live['geometry.json']
    assert any(s['network'] for s in live['performance.json'])
    assert any(s['videoMs'] is not None for s in live['tracking.json'])
    print('Live logs verified',len(live['tracking.json']))
    laptop.fill('#reviewNote','Check the timing of the first approach.')
    with laptop.expect_download() as event:
        laptop.click('#saveReview')
    with zipfile.ZipFile(io.BytesIO(Path(event.value.path()).read_bytes())) as z:
        assert z.testzip() is None and z.read('video.webm')==saved
        assert json.loads(z.read('session.json'))['reviewNote']=='Check the timing of the first approach.'
        marks=json.loads(z.read('session.json'))['impacts']
        assert [m['source'] for m in marks]==['phone','laptop']
        assert 2500 < marks[0]['videoMs'] < marks[1]['videoMs']
        assert marks[0]['point']['x']<.3 and marks[0]['frameMs']<=marks[0]['videoMs']
        print('Impact markers',[(m['source'],m['videoMs'],m['side']) for m in marks])
        original = json.loads(z.read('tracking.json'))
        assert original==[r for r in live['tracking.json'] if r['videoMs'] is not None]
        assert all('marks' in r and 'sourceWidth' in r for r in original)
        for tap in json.loads(z.read('tapping.json')):
            assert tap['triggerFrameMs'] is None or tap['triggerFrameMs']<=tap['videoMs']
    if args.save_review:
        event.value.save_as(args.save_review)
    print('Frozen review ZIP verified')
    rects = phone.evaluate('rects')
    colours = {'still':'#47ed94', 'moving':'#ffda33', 'new':'#ffffff', 'approach':'#ff4049'}
    boxes = [box for sample in live['tracking.json'] for box in sample['boxes']]
    if boxes:
        assert any(all(abs(rect[i]-box[k])<.01 for i,k in enumerate(('x','y','w','h')))
                   and rect[4]==colours[box['state']] for rect in rects for box in boxes)
    print('Phone tracking',len(rects),'boxes, states',phone.evaluate('[...zoneStates]'))
    laptop.click('#playClip')
    laptop.wait_for_selector('#pauseReplay:visible')
    phone.wait_for_function("document.querySelector('#phoneStatus').textContent.includes('Waiting for live')",timeout=4000)
    before = phone.evaluate('rects.length')
    laptop.wait_for_timeout(900)
    assert phone.evaluate('rects.length')==before
    laptop.click('#stop')
    phone.click('#unlink')
    assert phone.is_hidden('#phoneMonitor')
    assert phone.evaluate('!feed.active')
    laptop.wait_for_function("!document.querySelector('#field video').srcObject", timeout=12000)
    assert laptop.is_visible('#pairButton')
    laptop.click('#playClip')
    laptop.wait_for_selector('#pauseReplay:visible')
    if args.frame_check:
        check_frame(laptop,'#field video')
    laptop.wait_for_timeout(800)
    laptop.click('#pauseReplay')
    assert laptop.evaluate("document.querySelector('#field video').paused")
    laptop.click('#pauseReplay')
    laptop.wait_for_function("document.querySelector('#status').textContent==='Replay complete'",timeout=24000)
    assert laptop.is_enabled('#playClip') and laptop.is_enabled('#mode')
    laptop.check('#withVideo')
    replay = export()
    assert replay['session.json']['source']=='replay'
    assert replay['original/session.json']['source']=='phone'
    assert replay['tracking.json'] and replay['performance.json']
    assert replay['video.webm']==saved
    assert replay['original/tracking.json']==original
    print('Replay and export verified',len(replay['tracking.json']),len(replay['tapping.json']))
    laptop.click('#discardClip')
    assert laptop.is_disabled('#playClip')
    assert not errors, errors
    print('Pairing, recorded video transport, analysis and disconnect passed')
    browser.close()
