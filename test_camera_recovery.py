"""Exercise model failure and interrupted-session recovery with Chromium video."""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
    page = browser.new_page(viewport={'width': 360, 'height': 740})
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.route('**/vision_bundle.mjs', lambda route: route.abort())
    page.goto(sys.argv[1])
    page.select_option('#source', 'default')
    page.click('#camera')
    page.wait_for_function("document.querySelector('#stats').textContent.includes('tracked points')", timeout=10000)
    assert page.input_value('#mode') == 'motion'
    assert 'Switched to Motion' in page.inner_text('#cameraNotice')
    assert page.evaluate("document.querySelector('video').srcObject.active")
    assert 'Video playing' in page.input_value('#cameraLog')
    print('Blocked detector download kept video and motion tracking active')
    page.evaluate('''()=>{
      const track=document.querySelector('video').srcObject.getVideoTracks()[0]
      track.dispatchEvent(new Event('mute'))
      setTimeout(()=>track.dispatchEvent(new Event('unmute')),200)
    }''')
    page.wait_for_timeout(1750)
    assert page.evaluate("document.querySelector('video').srcObject.active")
    assert 'Video resumed' in page.input_value('#cameraLog')
    page.click('#stop')
    page.reload()
    assert 'Stopped' in page.input_value('#cameraLog')
    assert page.input_value('#mode') == 'objects'
    # Simulate the stored state left behind by a tab killed without pagehide.
    page.evaluate("""()=>{
      const key='sbs.camera.report'
      const report=JSON.parse(localStorage.getItem(key))
      report.active=true
      localStorage.setItem(key,JSON.stringify(report))
    }""")
    page.reload()
    assert 'unexpectedly' in page.inner_text('#cameraNotice')
    assert page.input_value('#mode') == 'motion'
    page.click('#cameraReport summary')
    page.click('#clearCamera')
    assert not page.input_value('#cameraLog')
    assert page.evaluate("localStorage.getItem('sbs.camera.report')===null")
    assert not errors, errors
    print('Report survived reload, recovery selected motion, clear removed the report')
    browser.close()
