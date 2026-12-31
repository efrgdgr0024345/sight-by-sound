"""Turn a real video frame while the live camera runs. Requires Chromium, a clip and optional depth weights."""
from pathlib import Path
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width': 1060, 'height': 920})
    page.set_default_timeout(18000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    if len(sys.argv)>3:
        page.route('https://huggingface.co/**',lambda r:r.fulfill(path=sys.argv[3],
            headers={'access-control-allow-origin':'*'}))
    page.goto(sys.argv[1])
    page.evaluate("""()=>{
      const f=document.createElement('input')
      f.type='file';f.id='fixture';f.hidden=true;document.body.append(f)
    }""")
    page.set_input_files('#fixture',sys.argv[2])
    page.evaluate("""async()=>{
      window.historyLog=[]
      const send=Worker.prototype.postMessage
      Worker.prototype.postMessage=function(d,...args){
        if(d?.schema==='sbs.observations/1'){
          if(!this.observed){
            this.observed=true
            this.addEventListener('message',({data:v})=>historyLog.push(
              {seq:v.seq,state:v.state,matches:v.matched,accepted:v.accepted,ratio:v.ratio,roll:v.pose?Math.round(Math.atan2(v.pose.R[1][0],v.pose.R[0][0])*180/Math.PI):null}))
          }
          window.axes=d.attitude
        }
        return send.call(this,d,...args)
      }
      const v=document.createElement('video')
      v.src=URL.createObjectURL(fixture.files[0])
      v.muted=true;await v.play();v.pause()
      const c=document.createElement('canvas'),g=c.getContext('2d')
      window.turn=angle=>{
        window.angle=angle
        c.width=angle===90?480:640
        c.height=angle===90?640:480
      }
      turn(0)
      setInterval(()=>{
        g.save();g.fillStyle='black';g.fillRect(0,0,c.width,c.height)
        g.translate(c.width/2,c.height/2);g.rotate(angle*Math.PI/180)
        g.drawImage(v,-320,-240,640,480);g.restore()
        dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha:angle,beta:0,gamma:0,absolute:false}))
      },50)
      window.DeviceOrientationEvent={requestPermission:async()=>'granted'}
      Object.defineProperty(navigator,'geolocation',{value:{watchPosition(ok,fail){fail({code:1})}}})
      navigator.mediaDevices.getUserMedia=async()=>c.captureStream(15)
    }""")
    page.check('#rotateOnly')
    page.click('#camera')
    page.wait_for_function("pointStatus.textContent.includes('recent map matches')",timeout=75000)
    page.wait_for_function("labelStatus.textContent.includes('cross-check on')",timeout=40000)
    page.wait_for_function("window.axes?.[0]===0")
    print(page.inner_text('#labelStatus'),page.inner_text('#pointStatus'))
    for angle in [0,25,0,90,0,180]:
        if angle==90:
            page.uncheck('#rotateOnly')
        page.evaluate("a=>{window.startAt=historyLog.length;turn(a)}",angle)
        page.wait_for_function("""a=>historyLog.slice(startAt).some(f=>f.state==='tracking' &&
          Math.abs(Math.abs(f.roll)-a)<4 && Math.abs(f.ratio-(a===90?.75:4/3))<.02)""",arg=angle)
        # Test the overlay while it is current. It deliberately expires
        # between analyses on slower machines.
        page.wait_for_function("""()=>pointStatus.textContent.includes('recent map matches') &&
            pointOverlay.getContext('2d').getImageData(0,0,640,480).data.some(v=>v)""")
        frames=page.evaluate('historyLog.slice(-3)')
        print(angle,frames,page.inner_text('#pointStatus'),page.inner_text('#sceneSizes')[:120],flush=True)
        if len(sys.argv)>4:
            page.locator('#field').screenshot(path=Path(sys.argv[4])/f'turn-{angle}.png')
        assert page.evaluate("""()=>{
          const a=pointOverlay.getBoundingClientRect(),b=document.querySelector('#field video').getBoundingClientRect()
          return Math.abs(a.width-b.width)<1 && Math.abs(a.height-b.height)<1
        }""")
    print(page.evaluate('historyLog.filter(f=>f.state!=="tracking")'))
    page.uncheck('#showPoints')
    page.wait_for_timeout(450)
    assert page.evaluate("!pointOverlay.getContext('2d').getImageData(0,0,640,480).data.some(v=>v)")
    page.click('#stop')
    assert page.evaluate("historyLog.filter(f=>f.state==='initial').length===1")
    assert not errors,errors
    browser.close()
