"""Summarise camera poses in local lab replays without retaining images or maps."""
import argparse
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('url')
parser.add_argument('clips', nargs='+', type=Path)
parser.add_argument('--model', type=Path, help='Optional local copy of the pinned ONNX model')
args = parser.parse_args()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    for clip in args.clips:
        page = browser.new_page()
        if args.model:
            page.route('https://huggingface.co/**', lambda route: route.fulfill(
                path=args.model, headers={'access-control-allow-origin': '*'}))
        # Observe the real mapper. Only numeric aggregate diagnostics cross into Python.
        page.add_init_script("""window.summary={samples:0,accepted:0,lost:0,peakSceneUnits:0}
        window.Worker=class extends Worker {
          constructor(url,options) {
            super(url,options)
            if(!String(url).includes('reconstruction.js'))return
            this.addEventListener('message',({data})=>{
              if(!data.points)return
              const s=window.summary
              s.samples++
              s.accepted=data.accepted
              s.lost+=Number(data.state==='lost')
              s.refined=data.points.filter(p=>p.source==='feature'&&p.views>1).length
              s.objects=data.points.filter(p=>p.source==='object').length
              s.peakSceneUnits=Math.max(s.peakSceneUnits,Math.hypot(...(data.pose?.t??[0])))
              s.depth=data.depth
            })
          }
        }""")
        page.goto(args.url+'?laboratory')
        page.click('#sceneLink')
        page.set_input_files('#clipInput', clip)
        page.click('#mapStart')
        page.wait_for_function("mapProgress.textContent.includes('Ready')", timeout=90000)
        page.click('#playClip')
        page.wait_for_function("mapProgress.textContent.includes('Analysis ended')", timeout=240000)
        result = page.evaluate('window.summary')
        print(clip.name, json.dumps(result), flush=True)
        assert result['samples'] and result['accepted'] + result['lost'] == result['samples']
        assert page.is_hidden('#mapPreview')
        page.close()
    browser.close()
