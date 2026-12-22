"""Save a public test fixture to Admin, verify anonymous review access, then delete only this test upload."""
import argparse
import os
import shutil
from getpass import getpass
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from zipfile import ZipFile

from playwright.sync_api import sync_playwright
from review_session import fetch_shared, read_session


def run(site, archive, folder):
    origin = site.removesuffix("index.html")
    if origin not in ("http://127.0.0.1:8071/", "https://easyai.com.au/sightBYsound/"):
        raise ValueError("Use the local test server or the project site")
    data = read_session(archive)
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    admin = browser.new_page()
    viewer = browser.new_page(viewport={"width": 390, "height": 844})
    errors = []
    for page in (admin, viewer):
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(20000)
    admin.goto(origin+"index.html?laboratory&v=25")
    admin.set_input_files("#openReview", archive)
    admin.click("#closeHistory")
    admin.click("#uploadReview")
    admin.wait_for_selector("#adminPin:enabled")
    pin = os.getenv("LOCAL_TEST_PIN") if origin.startswith("http://127.") else None
    admin.fill("#adminPin", pin or getpass())
    admin.click("#adminLogin button")
    admin.wait_for_selector("#saveAndShare:enabled")
    before = set(admin.locator("#savedReviews article").evaluate_all("a=>a.map(s=>s.dataset.recording)"))
    admin.click("#saveAndShare")
    admin.wait_for_selector("#reviewURL:visible")
    link = admin.input_value("#reviewURL")
    rid = link.split("#")[1].split(".")[0]
    assert rid not in before and len(rid) == 32 and rid.isalnum()
    row = admin.locator('[data-recording="'+rid+'"]')
    admin.on("dialog",lambda d:d.accept())
    try:
        path = fetch_shared(link, folder, origin=origin)
        saved = read_session(path)
        for name in ("tracking", "tapping", "impacts", "performance", "errors"):
            assert data[name] == saved[name], name
        with ZipFile(archive) as old, ZipFile(path) as new:
            video = next(n for n in old.namelist() if n.startswith("video."))
            assert old.read(video) == new.read(video)
            assert len(new.namelist()) == 6
        print("Downloaded video and five logs match the source run")
        viewer.goto(link)
        viewer.wait_for_selector("#historyPlay:enabled")
        assert not viewer.is_visible("#historyHelp")
        assert viewer.locator("#impactList option").count() == len(data["impacts"])
        viewer.click("#historyImage")
        assert viewer.locator("#impactList option").count() == len(data["impacts"])
        viewer.click("#nextTap")
        assert int(viewer.input_value("#historySeek")) == data["tapping"][0]["videoMs"]
        assert viewer.evaluate("document.querySelector('#historyOverlay').getContext('2d').getImageData(0,0,640,480).data.some(v=>v)")
        viewer.click("#closeHistory")
        with viewer.expect_download() as event:
            viewer.click("#downloadShared")
        assert event.value.path().read_bytes() == path.read_bytes()
        viewer.click("#watchShared")
        viewer.wait_for_selector("#historyPlay:enabled")
        viewer.click("#closeHistory")
        row.get_by_text("Review", exact=True).click()
        admin.wait_for_selector("#historyPlay:enabled")
        admin.click("#closeHistory")
        row.get_by_text("Replace link").click()
        admin.wait_for_function("(old)=>document.querySelector('#reviewURL').value!==old && !!document.querySelector('#reviewURL').value",arg=link)
        replacement = admin.input_value("#reviewURL")
        viewer.reload()
        viewer.wait_for_selector("#sharedView")
        viewer.get_by_text("Recording unavailable or link expired.").wait_for()
        viewer.goto(replacement)
        viewer.wait_for_selector("#historyPlay:enabled")
        row.get_by_text("Revoke link").click()
        row.get_by_text("Create link").wait_for()
        try:
            fetch_shared(replacement, folder, origin=origin)
            raise AssertionError("Link not revoked")
        except HTTPError as exc:
            assert exc.code == 404
        print("Read-only playback, overlay, markers, download, replacement and revocation passed")
    finally:
        row.get_by_text("Delete recording").click()
        row.wait_for(state="detached")
        admin.click("#adminLogout")
        admin.wait_for_selector("#adminPin:enabled")
        browser.close()
    assert not errors, errors
    print("Test upload deleted and admin signed out")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw, TemporaryDirectory() as folder:
        run(args.url, args.archive, Path(folder))
