"""Local Chromium. Exercise sensor permissions and signal loss independently of mapping."""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width': 360, 'height': 780})
    page.set_default_timeout(7000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('https://**', lambda route: route.abort())
    page.add_init_script("""(()=>{
      window.watches=window.prompts=0
      navigator.mediaDevices.getUserMedia=async()=>{
        const c=document.createElement('canvas')
        const ctx=c.getContext('2d')
        setInterval(()=>ctx.fillRect(0,0,100,100),120)
        return window.feed=c.captureStream(10)
      }
      Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
        watchPosition(ok,fail){
          watches++
          window.fix=(accuracy=4,age=0)=>ok({coords:{latitude:1,longitude:2,accuracy},timestamp:Date.now()-age})
          window.failGPS=code=>fail({code})
          return 0
        },
        clearWatch(){watches--}
      }})
      window.DeviceOrientationEvent={requestPermission:async()=>{prompts++;return window.access||'denied'}}
      window.pitch=45
      window.azimuth=270
      window.absolute=true
      window.pulse=setInterval(()=>dispatchEvent(Object.assign(new Event('deviceorientation'),
        {absolute:window.absolute,alpha:azimuth,beta:pitch,gamma:0})),150)
    })()""")
    page.goto(sys.argv[1])
    def see(message):
        page.locator('#placeStatus').filter(has_text=message).wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    see('GPS, compass and tilt off')
    page.select_option('#mode','motion')
    page.click('#camera')
    page.wait_for_function("document.querySelector('video').currentTime>.2")
    assert page.evaluate('watches===0 && prompts===0')
    page.check('#placeWorld')
    page.evaluate('failGPS(1)')
    see('GPS permission blocked · Compass permission blocked · Tilt blocked')
    assert page.evaluate('watches===1 && prompts===1 && feed.active')
    page.uncheck('#placeWorld')
    page.evaluate("window.access='granted'")
    page.check('#rotateOnly')
    see('GPS off · Compass off · Tilt ready')
    assert page.evaluate('watches===0 && prompts===2 && !placeWorld.checked')
    assert 'Rotation active' in page.inner_text('#placeNumbers')
    page.check('#placeWorld')
    assert page.evaluate('!rotateOnly.checked && watches===1')
    page.evaluate('failGPS(3)')
    see('GPS timed out · Compass ready · Tilt ready')
    page.evaluate('fix(125)')
    see('GPS too imprecise')
    page.evaluate('fix(40)')
    see('GPS approximate')
    page.evaluate('fix()')
    see('GPS ready · Compass ready · Tilt ready')
    assert 'Tilt 45° down' in page.inner_text('#placeNumbers')
    assert page.locator('#placeStatus').get_attribute('role')=='status'
    page.evaluate("""()=>{
      window.changes=0
      new MutationObserver(()=>changes++).observe(document.querySelector('#placeStatus'),{childList:true})
      window.azimuth=180
    }""")
    page.locator('#placeNumbers').filter(has_text='Direction 180°').wait_for()
    assert page.evaluate('changes===0')
    page.evaluate('fix(3,8100); window.pitch=0')
    see('GPS reading expired · No direction at this angle')
    assert 'Direction' not in page.inner_text('#placeNumbers')
    page.evaluate('window.pitch=50;window.absolute=false;fix()')
    see('GPS ready · Compass reading expired · Tilt ready')
    page.evaluate('clearInterval(pulse)')
    see('Tilt reading expired')
    page.click('#stop')
    assert page.evaluate('watches===0 && !feed.active')
    assert not page.inner_text('#placeNumbers')
    page.evaluate("""()=>{
      Object.defineProperty(navigator,'geolocation',{value:undefined})
      window.DeviceOrientationEvent=undefined
    }""")
    page.click('#camera')
    see('Location unavailable in this browser · Compass unsupported · Tilt unsupported')
    page.click('#stop')
    assert not errors, errors
    print('Opt-in, denial, retry, GPS accuracy, direction, tilt, expiry, unsupported and stop passed')
    browser.close()
