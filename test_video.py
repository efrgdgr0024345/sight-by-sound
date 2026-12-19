"""Replay public test footage through the browser camera path and log tap requests."""
import argparse
import json
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url")
parser.add_argument("video", type=Path)
parser.add_argument("--start", type=float, default=0)
parser.add_argument("--seconds", type=float, default=12)
parser.add_argument("--fullscreen", action="store_true")
args = parser.parse_args()
if args.start < 0 or args.seconds <= 0:
    parser.error("Choose a nonnegative start and positive duration")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(args.url)
    page.select_option("#mode", "objects")
    # Only use public fixtures on a trusted page. No uploader in the deployed app.
    page.evaluate("""()=>{
      const input=document.createElement('input')
      input.id='fixture'
      input.type='file'
      input.hidden=true
      document.body.append(input)
    }""")
    page.set_input_files("#fixture", args.video)
    page.evaluate("""async ([start,seconds])=>{
      const clip=document.createElement('video')
      clip.muted=true
      clip.playsInline=true
      clip.src=URL.createObjectURL(document.querySelector('#fixture').files[0])
      await new Promise((resolve,reject)=>{
        clip.onloadeddata=resolve
        clip.onerror=()=>reject(Error('Cannot decode clip'))
      })
      if(start+seconds>clip.duration+.01)throw Error('Requested range exceeds video')
      await new Promise(resolve=>{clip.onseeked=resolve;clip.currentTime=start})
      const canvas=document.createElement('canvas')
      canvas.width=clip.videoWidth
      canvas.height=clip.videoHeight
      const g=canvas.getContext('2d')
      const result=window.replay={frames:0,visible:0,multiple:0,taps:[],slow:0}
      let time=start, running=false
      // Hold the starting frame through model download and warmup.
      setInterval(()=>{
        if(running && (clip.currentTime>=start+seconds || clip.ended)){
          clip.pause()
          running=false
          result.done=true
        }
        g.drawImage(clip,0,0)
        time=clip.currentTime
      },33)
      navigator.mediaDevices.getUserMedia=async()=>canvas.captureStream(30)
      window.begin=async()=>{await clip.play();running=true}
      const stats=document.querySelector('#stats')
      new MutationObserver(()=>{
        if(!running)return
        const count=parseInt(stats.textContent,10)
        if(!Number.isFinite(count)){result.slow++;return}
        result.frames++
        if(count>0)result.visible++
        if(count>1)result.multiple++
      }).observe(stats,{childList:true})
      const startTone=OscillatorNode.prototype.start
      OscillatorNode.prototype.start=function(...params){
        const value=startTone.apply(this,params)
        if(running)result.taps.push([+time.toFixed(2),pan.pan.value,this.frequency.value])
        return value
      }
      let pan
      const create=AudioContext.prototype.createStereoPanner
      AudioContext.prototype.createStereoPanner=function(){
        pan=create.call(this)
        return pan
      }
    }""", [args.start, args.seconds])
    page.click("#camera")
    page.wait_for_function("document.querySelector('#stats').textContent.includes('object box')",
                           timeout=75000)
    if args.fullscreen:
        page.click("#expand")
        page.wait_for_function("document.querySelector('#viewer').classList.contains('expanded')")
        page.wait_for_timeout(400)
        assert page.evaluate("""()=>{
          const bounds=s=>document.querySelector(s).getBoundingClientRect()
          const video=document.querySelector('video')
          const a=bounds('video'),b=bounds('#overlay'),v=bounds('#viewer')
          return a.width>100 && Math.abs(a.width/a.height-video.videoWidth/video.videoHeight)<.01 &&
            ['width','height','x','y'].every(k=>Math.abs(a[k]-b[k])<1) &&
            v.height>=innerHeight-1 && v.width>=innerWidth-1 && bounds('#closeCamera').right<=innerWidth && bounds('#closeCamera').width>=44
        }""")
    page.evaluate("begin()")
    page.wait_for_function("replay.done || !document.querySelector('video').srcObject",
                           timeout=int(args.seconds * 1500 + 5000))
    result = page.evaluate("replay")
    print(json.dumps(dict(video=args.video.name, start=args.start, seconds=args.seconds,
                          chromium=browser.version, **result)))
    assert result.get("done") and result["frames"] > 0, page.inner_text("#status")
    assert not errors, errors
    page.click("#closeCamera" if args.fullscreen else "#stop")
    assert page.evaluate("!document.querySelector('video').srcObject")
    assert not page.locator("#viewer.expanded").count()
    browser.close()
