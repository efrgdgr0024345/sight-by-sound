"""Run a public recorded clip over a real direct WebRTC link between two contexts.

Requires Playwright Firefox, internet for signalling and a working audio output.
Use a non-private WebM test clip of at least 10 seconds.
"""
import argparse
import json
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('clip', type=Path)
parser.add_argument('--objects', action='store_true')
args = parser.parse_args()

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
    phone.evaluate("""async()=>{
      const clip=window.clip=document.createElement('video')
      clip.src=URL.createObjectURL(document.querySelector('#fixture').files[0])
      clip.muted=true
      await new Promise((resolve,reject)=>{
        clip.onloadeddata=resolve
        clip.onerror=()=>reject(Error('Video decode failed'))
      })
      const c=document.createElement('canvas')
      c.width=640
      c.height=360
      const g=c.getContext('2d')
      setInterval(()=>g.drawImage(clip,0,0,640,360),65)
      navigator.mediaDevices.getUserMedia=async constraints=>{
        if(constraints.audio || constraints.video.facingMode.exact!=='environment')
          throw Error('Expected rear camera only')
        return window.feed=c.captureStream(15)
      }
    }""")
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
    phone.click('#sendVideo')
    laptop.wait_for_function("document.querySelector('#preview').videoWidth>0")
    assert laptop.evaluate("!document.querySelector('#preview').srcObject.getAudioTracks().length")
    laptop.select_option('#mode', 'objects' if args.objects else 'motion')
    laptop.click('#labStart')
    laptop.wait_for_function("document.querySelector('#processing').textContent.includes('ms/frame')", timeout=35000)
    laptop.click('#recordClip')
    assert laptop.is_visible('#captureFlag')
    phone.evaluate('clip.play()')
    phone.wait_for_function('clip.currentTime>9', timeout=20000)
    print(laptop.inner_text('#transport'), laptop.inner_text('#processing'), laptop.inner_text('#stats'))
    print('Tap frequencies', laptop.evaluate('notes'))
    assert laptop.evaluate("document.querySelector('#field video').srcObject.active")
    assert phone.evaluate("!document.querySelector('#field video').srcObject")
    laptop.click('#finishClip')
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
    live = export()
    assert set(live)=={'tracking.json','tapping.json','performance.json','errors.json','session.json'}
    assert any(s['network'] for s in live['performance.json'])
    assert any(s['videoMs'] is not None for s in live['tracking.json'])
    print('Live logs verified',len(live['tracking.json']))
    phone.click('#unlink')
    assert phone.evaluate('!feed.active')
    laptop.wait_for_function("!document.querySelector('#field video').srcObject", timeout=12000)
    assert laptop.is_visible('#pairButton')
    laptop.click('#playClip')
    laptop.wait_for_selector('#pauseReplay:visible')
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
    print('Replay and export verified',len(replay['tracking.json']),len(replay['tapping.json']))
    laptop.click('#discardClip')
    assert laptop.is_disabled('#playClip')
    assert not errors, errors
    print('Pairing, recorded video transport, analysis and disconnect passed')
    browser.close()
