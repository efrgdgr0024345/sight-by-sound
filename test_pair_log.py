"""Exercise pairing diagnostics against an isolated loopback PHP site with a test PIN."""
import json
import os
import shutil
import uuid
from playwright.sync_api import sync_playwright

site='http://127.0.0.1:8071/'
pin=os.environ['LOCAL_TEST_PIN']

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
    phone=browser.new_page(viewport={'width':360,'height':780})
    lab=browser.new_page()
    errors=[]
    for p in (phone,lab):
        p.set_default_timeout(9000)
        p.on('pageerror',lambda err:errors.append(str(err)))
    uploads=[]
    phone.on('request',lambda r:uploads.append(json.loads(r.post_data)) if 'op=pairWrite' in r.url else None)
    phone.goto(site+'?camera')
    phone.evaluate("""()=>{
      navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Never record customer XYZ 192.0.2.54','NotAllowedError')}
    }""")
    def attempt():
        phone.fill('#joinCode','047')
        phone.click('#pairButton')
        phone.wait_for_function("linkState.textContent.includes('permission blocked')")
    phone.uncheck('#pairLogging')
    attempt()
    assert not uploads and phone.is_hidden('#logDownload')
    phone.check('#pairLogging')
    phone.route('**/reviews.php?op=pairWrite',lambda r:r.abort())
    attempt()
    phone.wait_for_selector('#logRetry:visible')
    assert uploads and phone.evaluate("Object.keys(localStorage).some(k=>k.includes('pair.pending'))")
    local=uploads[-1]
    assert local['events'][-1]['reason']=='camera-failed'
    assert any(e.get('error')=='NotAllowedError' for e in local['events'])
    for banned in ['192.0.2.54','customer XYZ','"047"','candidate:','deviceId','password','sessionDescription','writeHash']:
        assert banned not in json.dumps(local)
    with phone.expect_download() as file:
        phone.click('#logDownload')
    assert json.loads(file.value.path().read_text())==local
    phone.unroute('**/reviews.php?op=pairWrite')
    phone.click('#logRetry')
    phone.wait_for_function("logState.textContent.includes('Saved privately')")
    assert not phone.evaluate("Object.keys(localStorage).some(k=>k.includes('pair.pending'))")
    assert phone.evaluate('document.documentElement.scrollWidth<=innerWidth')
    api=phone.request
    base=site+'reviews.php?op='
    token=uuid.uuid4().hex+uuid.uuid4().hex
    headers={'Origin':site.rstrip('/'),'Content-Type':'application/json','X-SBS-Report':token}
    def send(body):
        return api.post(base+'pairWrite',data=json.dumps(body),headers=headers)
    assert send(local).status==403
    assert send(dict(local,rawSdp='private')).status==400
    assert send(dict(local,device={'deviceId':'private'})).status==400
    assert send(dict(local,events=[{'ms':0,'kind':'start','candidateString':'invalid'}])).status==400
    assert api.post(base+'pairWrite',headers={**headers,'Origin':'https://example.org'},data=json.dumps(local)).status==403
    assert api.post(base+'pairWrite',headers=headers,data='x'*49153).status==413
    assert api.get(base+'pairList').status==405
    csrf=api.get(base+'status').json()['csrf']
    for op in ['pairList','pairRead','pairDelete']:
        assert api.post(base+op+'&id='+local['id'],headers={'X-SBS-CSRF':csrf}).status==401
    # Fake an associated lab report without exposing any actual pairing code.
    paired=dict(local,id=uuid.uuid4().hex,role='lab',phone=local['id'],revision=2,
                events=[{'ms':0,'kind':'start'},{'ms':1500,'kind':'call.incoming'}])
    assert send(paired).json()['saved']==2
    assert send(dict(paired,revision=1,events=paired['events'][:1])).json()['saved']==2
    lab.goto(site+'?laboratory&admin')
    lab.fill('#adminPin',pin)
    lab.click('#adminLogin button')
    def row(r):
        return lab.locator('#reportRows article').filter(has_text=r['role'].upper()+' '+r['id'][:8])
    row(local).wait_for()
    row(paired).get_by_text('Inspect',exact=True).click()
    lab.wait_for_function("reportDetail.textContent.includes('call.incoming')")
    row(local).get_by_text('Inspect',exact=True).click()
    lab.wait_for_function("reportDetail.textContent.includes('NotAllowedError')")
    lab.locator('#reportRows input').evaluate_all("els=>els.forEach(e=>{if(e.checked)e.click()})")
    for r in [local,paired]:
        row(r).locator('input').check()
    with lab.expect_download() as bundle:
        lab.click('#pairExport')
    payload=json.loads(bundle.value.path().read_text())
    assert payload['schema']=='sbs.pair-bundle/1'
    assert {e['report']['id'] for e in payload['reports']}=={local['id'],paired['id']}
    assert 'writeHash' not in str(payload) and token not in str(payload)
    lab.on('dialog',lambda d:d.accept())
    for r in [local,paired]:
        row(r).get_by_text('Delete',exact=True).click()
        row(r).wait_for(state='detached')
    assert send(paired).status==410
    lab.click('#adminLogout')
    lab.wait_for_selector('#adminPin:visible')
    assert lab.is_hidden('#pairAdmin') and lab.inner_text('#reportDetail')==''
    assert not errors,errors
    print('Opt-out, camera denial, offline recovery, validation, access control, paired export and deletion passed')
    browser.close()
