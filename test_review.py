"""Exercise historical playback without pairing. Supply a native review ZIP with taps."""
import argparse
import json
import shutil
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from review_session import read_session

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('archive', type=Path)
args = parser.parse_args()
data = read_session(args.archive)
tap = data['tapping'][0]

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    p = browser.new_page(viewport={'width': 1180, 'height': 880})
    errors, downloads = [], []
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('request',lambda r:downloads.append(r.url) if 'mediapipe' in r.url else None)
    p.add_init_script("""window.notes=[]
      const start=OscillatorNode.prototype.start
      OscillatorNode.prototype.start=function(t){notes.push(this.frequency.value);return start.call(this,t)}""")
    p.set_default_timeout(15000)
    p.goto(args.url+'?laboratory&v=25')
    p.get_by_text('Build 25 · Current',exact=True).wait_for()
    p.set_input_files('#openReview',dict(name='broken.zip',mimeType='application/zip',buffer=b'broken'))
    p.get_by_text('Invalid review ZIP.', exact=False).wait_for()
    p.set_input_files('#openReview',args.archive)
    p.wait_for_selector('#historyPlay:enabled')
    assert 'Build '+str(data['build']) in p.inner_text('#historyInfo')
    assert 'Original live run' in p.inner_text('#historyInfo')
    p.click('#nextTap')
    p.wait_for_function("!document.querySelector('#history video').seeking")
    assert int(p.input_value('#historySeek'))==tap['videoMs']
    assert tap['side'] in p.inner_text('#historyTap')
    assert tap['reason'] in p.inner_text('#historyTap')
    assert p.evaluate("document.querySelector('#historyOverlay').getContext('2d').getImageData(0,0,640,480).data.some(v=>v)")
    assert not p.evaluate('notes')
    p.click('#prevFrame')
    assert int(p.input_value('#historySeek')) < tap['videoMs']
    p.click('#nextFrame')
    p.eval_on_selector('#historySeek',"""(s,t)=>{s.value=t;s.dispatchEvent(new Event('input'))}""",max(0,tap['videoMs']-500))
    p.select_option('#historyRate','0.5')
    p.check('#historyAudio')
    p.click('#historyPlay')
    p.wait_for_function('notes.length>0',timeout=6000)
    assert p.evaluate('notes[0]')==tap['frequencyHz']
    p.set_viewport_size({'width':360,'height':760})
    assert p.eval_on_selector('#history','d=>d.scrollWidth<=d.clientWidth+1')
    if data.get('impacts'):
        marker=data['impacts'][0]
        p.click('#beforeImpact')
        assert int(p.input_value('#historySeek'))==max(0,marker['videoMs']-3000)
        p.click('#goImpact')
        assert int(p.input_value('#historySeek'))==marker['videoMs']
        assert 'Impact marker' in p.inner_text('#historyImpact')
    p.click('#historyImage')
    p.click('#closeHistory')
    # The dialog queues its close event after the click. Wait for media teardown.
    p.wait_for_selector('#history video:not([src])',state='attached',timeout=2000)
    assert p.eval_on_selector('#history video','v=>v.paused && !v.hasAttribute("src")')
    assert not downloads and not errors, (downloads,errors)
    with p.expect_download() as event:
        p.click('#saveReview')
    with zipfile.ZipFile(event.value.path()) as z, zipfile.ZipFile(args.archive) as source:
        assert z.testzip() is None
        markers=json.loads(z.read('session.json'))['impacts']
        assert len(markers)==len(data.get('impacts',[]))+1 and any(m['source']=='review' for m in markers)
        name = next(s for s in z.namelist() if s.startswith('video.'))
        assert z.read(name)==source.read(name)
        assert json.loads(z.read('tapping.json'))==data['tapping']
        assert json.loads(z.read('tracking.json'))==data['tracking']
    print('Original samples, navigation, half-speed recorded tap preview, phone layout and ZIP round trip passed')
    browser.close()
