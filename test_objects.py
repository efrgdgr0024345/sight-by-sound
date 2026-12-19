"""Exercise the real detector with a moving photograph in a synthetic video stream."""
import base64
import pathlib
import shutil
import sys
from playwright.sync_api import sync_playwright

url = sys.argv[1]
photo = base64.b64encode(pathlib.Path(sys.argv[2]).read_bytes()).decode()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width':375,'height':812})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console',lambda msg: print(msg.text[:200]) if msg.type=='error' else None)
    page.goto(url)
    page.evaluate("""async src=>{
      const img=new Image()
      img.src=src
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=640;canvas.height=480
      const g=canvas.getContext('2d')
      window.pans=[]
      const create=AudioContext.prototype.createStereoPanner
      AudioContext.prototype.createStereoPanner=function(){
        const p=create.call(this)
        pans.push(p)
        return p
      }
      window.scene=(x,speed)=>{
        const start=performance.now()
        clearInterval(window.loop)
        window.loop=setInterval(()=>{
          const t=Math.min(1,(performance.now()-start)/2000)
          const w= speed===0?225: speed>0?145+160*t:305-160*t
          g.fillStyle='#555'
          g.fillRect(0,0,640,480)
          g.drawImage(img,x-w/2,240-w*.39,w,w*.78)
        },40)
      }
      scene(320,0)
      navigator.mediaDevices.getUserMedia=async()=>canvas.captureStream(25)
    }""",'data:image/jpeg;base64,'+photo)
    page.evaluate("""()=>{
      const ctx=document.querySelector('#overlay').getContext('2d')
      const stroke=ctx.strokeRect.bind(ctx)
      window.colors=new Set()
      ctx.strokeRect=(...args)=>{colors.add(ctx.strokeStyle);stroke(...args)}
    }""")
    page.click('#camera')
    page.wait_for_function("!document.querySelector('#liveTaps').hidden || document.querySelector('#status').textContent.includes('unavailable')",timeout=65000)
    page.wait_for_timeout(3000)
    print(page.inner_text('#stats'),page.inner_text('#status'),flush=True)
    assert '1 object box' in page.inner_text('#stats')
    assert page.evaluate('!pans.length')
    for x,expected in [(150,-1),(320,0),(490,1),(490,None)]:
        page.evaluate('([x,s])=>{window.pans=[];scene(x,s)}',[x,1 if expected is not None else -1])
        page.wait_for_timeout(2650)
        taps=page.evaluate('pans.map(p=>p.pan.value)')
        print(x,expected,taps,page.inner_text('#decision'),flush=True)
        assert set(taps)==(set() if expected is None else {expected})
        count=len(taps)
        page.wait_for_timeout(400)
        assert page.evaluate('pans.length')==count
    assert page.evaluate("colors.has('#47ed94') && colors.has('#ffda33') && colors.has('#ff4049')")
    page.click('#stop')
    assert not errors,errors
    browser.close()
