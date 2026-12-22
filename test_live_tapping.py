"""Run against a local HTTP server or pass the deployed index URL."""
import shutil
import sys
from playwright.sync_api import sync_playwright

url = sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3000'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width':375,'height':812})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""
    window.notes=[]
    window.peaks=[0,0]
    const start=OscillatorNode.prototype.start
    OscillatorNode.prototype.start=function(t){
      notes.push(this.frequency.value)
      return start.call(this,t)
    }
    // Sample the stereo mix just before it reaches the browser output.
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(to,...args){
      if(to instanceof AudioDestinationNode && this instanceof StereoPannerNode){
        const c=this.context
        if(!c.monitor){
          c.monitor=c.createScriptProcessor(512,2,2)
          c.monitor.onaudioprocess=e=>{
            for(let i=0;i<2;i++)peaks[i]=Math.max(peaks[i],...e.inputBuffer.getChannelData(i))
          }
          c.monitor.connect(to)
        }
        connect.call(this,c.monitor)
      }
      return connect.call(this,to,...args)
    }
    window.growing=false
    navigator.mediaDevices.getUserMedia=async()=>{
      const c=document.createElement('canvas')
      c.width=160;c.height=120
      const g=c.getContext('2d')
      let n=0
      setInterval(()=>{
        g.fillStyle='#111';g.fillRect(0,0,160,120)
        const r=15+(n%6)*2
        if(growing)n++
        g.fillStyle='#eee';g.fillRect((window.cx||80)-r,1,2*r,r+7)
      },150)
      window.feed=c.captureStream(20)
      return feed
    }""")
    page.goto(url)
    page.select_option('#mode','motion')
    page.evaluate("frequency.value=120; volume.value=20")
    page.click('#camera')
    page.wait_for_function("document.querySelector('video').currentTime>.5")
    page.evaluate('window.original=feed')
    assert page.input_value('#frequency')=='300' and page.input_value('#volume')=='100'
    assert page.is_disabled('#frequency') and page.is_disabled('#volume')
    page.click('#muteTaps')
    assert page.input_value('#volume')=='0'
    page.click('#muteTaps')
    assert page.input_value('#volume')=='100'
    for hz,x,channels in [(300,30,[True,False]),(300,80,[True,True]),(300,130,[False,True])]:
        page.wait_for_timeout(650)
        assert page.evaluate("original===feed && feed.active && !notes.length")
        page.evaluate('x=>{window.cx=x;window.growing=true}',x)
        page.wait_for_function('Math.max(...peaks)>.45',timeout=5000)
        page.wait_for_timeout(250)
        peaks=page.evaluate('peaks')
        print(hz,x,peaks,page.inner_text('#liveTaps'),flush=True)
        assert [v>.45 for v in peaks]==channels and max(peaks)<.63
        assert set(page.evaluate('notes'))=={hz}
        page.evaluate('window.growing=false')
        page.wait_for_timeout(950)
        page.evaluate('window.notes=[];window.peaks=[0,0]')
    page.wait_for_timeout(700)
    assert page.evaluate('!notes.length')
    page.click('#stop')
    assert page.evaluate('!original.active')
    assert not errors,errors
    browser.close()
