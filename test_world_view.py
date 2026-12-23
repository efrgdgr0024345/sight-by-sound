"""One local browser, synthetic camera fragments, location and a bridging view."""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    context=browser.new_context()
    errors=[]
    page=context.new_page()
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto(sys.argv[1])
    page.evaluate("""async()=>{
      const db=await import('./world-store.js')
      let seed=73
      const items=Array.from({length:90},(_,i)=>{
        const v=Array.from({length:49},()=>((seed=seed*16807%2147483647)%1000)-500)
        const x=i%10*.1,y=Math.floor(i/10)*.1,z=1+Math.sin(i)*.1
        return {point:[x,y,z],desc:Float32Array.from(v,k=>k/Math.hypot(...v))}
      })
      window.saveFragment=async (start,end,lon,heading,old=false)=>{
        const time=Date.now(),landmarks=items.slice(start,end).map((p,i)=>({...p,id:i+1}))
        const points=landmarks.map(({point:[x,y,z],id})=>({id,x,y:-z,height:-y,
          views:1,time,name:'Corner',source:'feature',kind:'corner'}))
        if(old)points.push({...points[0],id:4001,name:'Later page'})
        points.push({source:'camera',x:0,y:0,height:0})
        const scene={points,time,ratio:4/3,state:'tracking',accepted:1,direction:{x:0,y:-1,height:0}}
        const cp={landmarks,nextId:old?4002:landmarks.length+1,objects:[]}
        const visit=db.visit(()=>{})
        const id=await visit.save(scene,cp,old?null:{lat:0,lon,heading,accuracy:6,age:50})
        if(!id)throw Error('Failed to store test fragment')
      }
      await saveFragment(0,40,0,null,true)
      await saveFragment(40,80,.001,90)
      await saveFragment(80,90,.002,75)
    }""")
    viewer=context.new_page()
    viewer.set_viewport_size({'width':1240,'height':960})
    viewer.on('pageerror',lambda error:errors.append(str(error)))
    viewer.goto(sys.argv[1]+'point-map.html')
    viewer.wait_for_function("worldTotal.textContent.includes('0 visual joins')")
    assert viewer.locator('#room option').count()==1
    assert viewer.locator('#regions button').count()==3
    assert viewer.is_visible('#pins')
    viewer.locator('#regions button').last.click()
    viewer.fill('#search','Later page')
    assert '1 of 41' in viewer.inner_text('#count')
    # This section sees the other two from a third viewpoint.
    page.evaluate('saveFragment(18,64,.001,90)')
    viewer.reload()
    viewer.wait_for_function("worldTotal.textContent.includes('2 visual joins')")
    assert viewer.locator('#regions button').count()==2
    assert '81 of 81' in viewer.inner_text('#count'),viewer.inner_text('#count')
    assert 'approximate north' in viewer.inner_text('#worldHint')
    assert '90°' in viewer.inner_text('#regions')
    assert viewer.evaluate("document.querySelector('#save').disabled")
    viewer.set_viewport_size({'width':360,'height':740})
    assert viewer.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert viewer.evaluate("""async()=>{
      const db=await import('./world-store.js')
      return (await db.areas()).length===4 && (await db.joins()).length===2
    }""")
    viewer.reload()
    viewer.wait_for_function("worldTotal.textContent.includes('2 visual joins')")
    assert '81 of 81' in viewer.inner_text('#count')
    # Reset is reversible by selecting an archived world. The active camera
    # cannot match the archived world or write back from a previous epoch.
    page.evaluate("""async()=>{
      const db=await import('./world-store.js')
      window.oldWriter=db.visit(()=>{})
      await oldWriter.epoch
    }""")
    viewer.once('dialog',lambda d:d.dismiss())
    viewer.click('#newWorld')
    assert '81 of 81' in viewer.inner_text('#count')
    viewer.once('dialog',lambda d:d.accept())
    viewer.click('#newWorld')
    viewer.wait_for_function("document.querySelector('#empty').textContent.includes('Empty world')")
    viewer.select_option('#room','archive0')
    viewer.wait_for_function("mode.textContent.includes('Archived world')")
    assert '81 of 81' in viewer.inner_text('#count')
    assert page.evaluate("""async()=>{
      const db=await import('./world-store.js')
      return !(await db.areas()).length && (await db.areas(0)).length===4 &&
        !(await db.visit(()=>{}).candidates(4/3)).length
    }""")
    page.evaluate('saveFragment(18,64,.001,90)')
    viewer.reload()
    viewer.wait_for_function("document.querySelector('#count').textContent.includes('46 of 46')")
    viewer.once('dialog',lambda d:d.dismiss())
    viewer.click('#deleteWorld')
    assert '46 of 46' in viewer.inner_text('#count')
    viewer.once('dialog',lambda d:d.accept())
    viewer.click('#deleteWorld')
    viewer.wait_for_function("worldResult.textContent.includes('deleted')")
    assert page.evaluate("""async()=>{
      const db=await import('./world-store.js')
      const old=await oldWriter.save({time:1,accepted:1,state:'tracking',points:[]},{landmarks:[],objects:[],nextId:1})
      await db.rememberJoin({from:'gone',to:'also-gone',support:20})
      const data=await db.library()
      return !old && !data.list.length && !(await db.joins()).length && data.epoch===2
    }""")
    viewer.reload()
    viewer.wait_for_function("document.querySelector('#empty').textContent.includes('Empty world')")
    assert viewer.locator('#room option').count()==1
    print('Confirmed reset, archive isolation, cancel, delete all and stale writer protection passed')
    assert not errors,errors
    print('All pages, one world, GPS uncertainty, heading, bridge, deduplication and reopen passed')
    browser.close()
