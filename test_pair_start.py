"""Offline phone setup diagnostics. Use test_pair.py for direct video transport."""
import shutil
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    p = browser.new_page(viewport={'width':360, 'height':780})
    p.set_default_timeout(6000)
    errors = []
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.route('https://cdn.jsdelivr.net/**',lambda r: r.abort())
    p.goto(sys.argv[1]+'?camera')
    p.evaluate("""()=>{
      const play=HTMLVideoElement.prototype.play
      HTMLVideoElement.prototype.play=function(){
        if(this.id==='preview'){
          const box=this.getBoundingClientRect()
          window.inView=box.top<innerHeight && box.bottom>0
        }
        return play.call(this)
      }
      window.calls=[]
      window.results=[]
      const timeout=window.setTimeout
      // A slow permission reply should not consume the service timeout.
      window.setTimeout=(fn,ms,...args)=>timeout(fn,ms===25000?20:ms,...args)
      navigator.mediaDevices.getUserMedia=async opts=>{
        calls.push(opts)
        if(scenario==='pending')await new Promise(r=>window.release=r)
        if(scenario==='denied')throw new DOMException('private text','NotAllowedError')
        if(scenario==='busy')throw new DOMException('private text','NotReadableError')
        if(['front','back'].includes(scenario) && opts.video.facingMode.exact)
          throw new DOMException('private text','OverconstrainedError')
        const canvas=document.createElement('canvas')
        canvas.getContext('2d').fillRect(0,0,20,20)
        const stream=canvas.captureStream(10)
        const track=stream.getVideoTracks()[0]
        track.getSettings=()=>({facingMode:scenario==='front'?'user':'environment'})
        results.push(track)
        return stream
      }
    }""")

    def start(scenario):
        p.evaluate('s=>{window.scenario=s;calls=[]}',scenario)
        p.fill('#joinCode','010')
        p.click('#pairButton')

    def failed(message):
        p.wait_for_function("msg=>linkState.textContent.includes(msg)",arg=message)
        assert p.is_visible('#pairButton') and p.is_hidden('#sendVideo')
        assert p.evaluate("results.every(t=>t.readyState==='ended') && calls.every(c=>c.audio===false)")
        assert 'private text' not in p.inner_text('#linkState')

    for case,reason in [('denied','permission blocked'),('busy','other camera apps'),('front','Rear camera unavailable')]:
        start(case)
        failed(reason)
    assert p.evaluate("calls.length===2 && calls[1].video.facingMode.ideal==='environment'")
    start('pending')
    p.wait_for_timeout(90)
    assert p.is_visible('#unlink') and 'Allow access' in p.inner_text('#linkState')
    p.click('#unlink')
    p.evaluate('release()')
    failed('Disconnected')
    p.route('**/assets/peerjs-*.js*',lambda r:r.abort())
    start('back')
    failed('Pairing software did not load')
    assert p.evaluate('window.inView')
    p.unroute('**/assets/peerjs-*.js*')
    # Keep the actual integrity-checked script. Replace only the signalling client.
    p.evaluate("""()=>{
      const append=document.head.append.bind(document.head)
      document.head.append=node=>{
        if(!node.src?.includes('/assets/peerjs-'))return append(node)
        const ready=node.onload
        node.onload=()=>{
          window.libraryLoaded=typeof Peer==='function'
          window.Peer=class {
            constructor(id,options){window.servers=options.config.iceServers}
            on(event,cb){if(event==='error')queueMicrotask(()=>cb({type:scenario}))}
            destroy(){}
          }
          ready()
        }
        append(node)
      }
    }""")
    start('back')
    failed('PeerJS pairing service')
    assert p.evaluate("libraryLoaded && calls.length===2 && servers.length===1 && servers[0].urls.startsWith('stun:')")
    p.uncheck('#findRoute')
    start('peer-unavailable')
    failed('Laptop code unavailable')
    assert p.evaluate('servers.length===0')
    start('webrtc')
    failed('No direct video path')
    assert not errors,errors
    print('Camera constraints, permission delay, cancellation, script retry, network settings and failure messages passed')
    browser.close()
