from playwright.sync_api import sync_playwright
import shutil, struct, wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

server = ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=shutil.which('chromium'))
 p=b.new_page(viewport={'width':320,'height':740})
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script("""window.notes=[]
 const start=OscillatorNode.prototype.start,stop=OscillatorNode.prototype.stop
 OscillatorNode.prototype.start=function(t){notes.push([t,this.frequency.value]);return start.call(this,t)}
 OscillatorNode.prototype.stop=function(t){notes.at(-1).push(t);return stop.call(this,t)}""")
 p.goto('http://127.0.0.1:'+str(server.server_port))
 assert not p.locator('input[type=file]').count()
 with p.expect_download() as download:
  p.click('#downloadFile')
 with wave.open(str(download.value.path()),'rb') as wav:
  rate=wav.getframerate()
  assert wav.getnchannels()==2 and wav.getnframes()==6*rate
  for expected in [(True,False),(False,True),(True,True)]:
   samples=struct.unpack('<'+'h'*4*rate,wav.readframes(2*rate))
   assert tuple(max(samples[i::2])>2000 for i in [0,1])==expected
 p.click('#playFile')
 p.wait_for_function('document.querySelector("#tapFile").currentTime > 0.25',timeout=4000)
 p.get_by_text("Engineering calibration",exact=True).click()
 p.click('#low')
 p.locator('#duration').press('Home')
 p.locator('#spacing').press('End')
 p.locator('#growth').press('End')
 p.click('#tests button:first-child')
 p.wait_for_function('notes.length>=3',timeout=4000)
 assert p.evaluate("document.querySelector('#tapFile').paused")
 assert 'Tap scheduled' in p.input_value('#audioLog')
 notes=p.evaluate('notes')
 print(notes)
 assert all(n[1]==120 and abs(n[2]-n[0]-.045)<.002 for n in notes)
 assert .26<=notes[1][0]-notes[0][0]<.4
 p.click('#testStop')
 p.click('#reset')
 assert p.input_value('#frequency')=='330' and p.input_value('#duration')=='105'
 assert p.evaluate('document.documentElement.scrollWidth<=320')
 p.check('#strong')
 assert p.input_value('#volume')=='10'
 p.evaluate('window.notes=[]')
 p.get_by_role('button',name='160 Hz',exact=True).click()
 p.wait_for_function('document.querySelector("#status").textContent==="Comparison complete"',timeout=4000)
 assert p.evaluate('notes.map(n=>n[1])')==[160,160,160]
 for hz in [330,360,400,450,500,600]:
  p.evaluate('window.notes=[]')
  p.get_by_role('button',name=f'{hz} Hz',exact=True).click()
  p.wait_for_function('document.querySelector("#status").textContent==="Comparison complete"',timeout=4000)
  assert p.evaluate('notes.map(n=>n[1])')==[hz]*3
  assert p.input_value('#volume')=='10' and p.is_checked('#strong')
 p.click('#reset')
 assert not p.is_checked('#strong') and p.input_value('#frequency')=='330'
 assert not errors,errors
 p.evaluate('''HTMLMediaElement.prototype.play=()=>Promise.reject(new DOMException("Simulated file denial","NotAllowedError"))
 AudioContext.prototype.resume=()=>Promise.reject(new DOMException("Simulated context denial","NotAllowedError"));void 0''')
 p.click('#playFile')
 p.get_by_text('Playback blocked.',exact=False).first.wait_for(timeout=2000)
 p.click('#tests button:first-child')
 p.wait_for_function('document.querySelector("#audioLog").value.includes("Simulated context denial")',timeout=2000)
 log=p.input_value('#audioLog')
 assert 'Simulated file denial' in log and 'NotAllowedError' in log
 print('Stereo WAV, calibration, playback handoff, timing, reset, mobile layout and denial diagnostics passed')
 b.close()
