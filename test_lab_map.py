"""Use a public photo and video in the real laptop flow. Optional local copy of the pinned ONNX file."""
import argparse
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('photo')
parser.add_argument('clip')
parser.add_argument('--model',type=Path)
args=parser.parse_args()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    p=browser.new_page(viewport={'width':1280,'height':900})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(15000)
    if args.model:
        p.route('https://huggingface.co/**',lambda route:route.fulfill(path=args.model,
            headers={'access-control-allow-origin':'*'}))
    def download():
        with p.expect_download() as event:
            p.click('#mapSave')
        return json.loads(event.value.path().read_text())
    def rendered(frame):
        frame.locator('#count').get_by_text('points').first.wait_for()
        assert frame.locator('#plot').evaluate("""c=>{
          const ctx=c.getContext('2d')
          const data=ctx.getImageData(0,0,c.width,c.height).data
          return data.filter((n,i)=>i%4===3 && n>0).length>500
        }""")
    p.goto(args.url+'?laboratory')
    p.wait_for_selector('#scenePanel:visible')
    p.click('#sceneLink')
    p.set_input_files('#mapImage',args.photo)
    p.wait_for_function("document.querySelector('#mapProgress').textContent.includes('Photo estimate')",timeout=100000)
    rendered(p.frame_locator('#sceneView'))
    data=download()
    assert p.is_visible("#mapPreview") and "First view" in p.inner_text("#previewInfo")
    assert data['schema']=='sbs.estimate/1' and data['depth'] and data['state']=='initial'
    assert len(data['points'])>30 and any(q['source']=='object' for q in data['points'])
    assert all('desc' not in q and 'rgba' not in q for q in data['points'])
    print('Photo',len(data['points']),p.inner_text('#sceneSizes'),flush=True)
    other=browser.new_page()
    other.goto(args.url+'point-map.html')
    other.set_input_files('#file',dict(name='estimate.json',mimeType='application/json',buffer=json.dumps(data).encode()))
    other.wait_for_function("document.querySelector('#mode').textContent.includes('relative units')")
    rendered(other)
    assert other.is_disabled('#save')
    assert 'straight-line distance' not in other.inner_text('#notice')
    other.close()
    p.click('#mapClear')
    assert p.is_hidden("#mapPreview") and p.evaluate("mapPreview.width===0")
    p.set_input_files('#clipInput',args.clip)
    p.click('#mapStart')
    p.wait_for_function("document.querySelector('#mapProgress').textContent.includes('Ready')",timeout=80000)
    p.click('#playClip')
    p.wait_for_function("document.querySelector('#mapQuality').textContent.includes('accepted frames')",timeout=35000)
    p.wait_for_function("document.querySelector('#mapProgress').textContent.includes('Analysis ended')",timeout=75000)
    rendered(p.frame_locator('#sceneView'))
    replay=download()
    assert p.is_hidden("#mapPreview") and len(replay["matchedIds"])==replay["matched"]
    print('Replay',replay['seq'],'sampled,',replay['accepted'],'accepted,',replay['matched'],'matched at end',flush=True)
    assert replay['accepted']>=3 and replay['state'] in ('tracking','lost')
    assert not p.evaluate("localStorage.getItem('sbs.rooms.v1')")
    p.click('#mapClear')
    assert p.is_hidden("#mapPreview") and p.evaluate("mapPreview.width===0")
    assert p.is_hidden('#sceneView') and p.is_disabled('#mapSave')
    assert not errors,errors
    browser.close()
