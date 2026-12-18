from playwright.sync_api import sync_playwright
import io, math, shutil, struct, wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

server = ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler)
Thread(target=server.serve_forever, daemon=True).start()
track = io.BytesIO()
with wave.open(track,'wb') as f:
 f.setparams((1,2,8000,0,'NONE','NONE'))
 f.writeframes(b''.join(struct.pack('<h',int(3000*math.sin(i*.25))) for i in range(8000)))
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
 p.get_by_text("Engineering calibration",exact=True).click()
 p.click('#low')
 p.locator('#duration').press('Home')
 p.locator('#spacing').press('End')
 p.locator('#growth').press('End')
 p.set_input_files('#music',{'name':'track.wav','mimeType':'audio/wav','buffer':track.getvalue()})
 p.click('#tests button:first-child')
 p.get_by_text('Playing music with tapping.').wait_for(timeout=3000)
 p.wait_for_function('notes.length>=3',timeout=4000)
 notes=p.evaluate('notes')
 print(notes)
 assert all(n[1]==120 and abs(n[2]-n[0]-.045)<.002 for n in notes)
 assert .26<=notes[1][0]-notes[0][0]<.4
 p.click('#testStop')
 assert p.inner_text('#musicState')=='Music stopped.'
 p.click('#reset')
 assert p.input_value('#frequency')=='330' and p.input_value('#duration')=='105'
 assert p.evaluate('document.documentElement.scrollWidth<=320')
 assert not errors,errors
 print('Calibration, music, timing, reset and 320px layout pass')
 b.close()
