"""Inspect a Sight by Sound review ZIP locally. Never executes or extracts archive entries."""
import argparse
import json
import math
import shutil
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile, ZIP_STORED

ROOT = Path(__file__).resolve().parent
MIB = 1024 * 1024


def read_session(path, *, original=True):
    if path.stat().st_size > 180*MIB:
        raise ValueError("Oversized archive")
    with ZipFile(path) as z:
        names = z.namelist()
        if len(names) > 11 or len(set(names)) != len(names):
            raise ValueError("Unexpected or duplicate files")
        prefix = "original/" if original and "original/session.json" in names else ""

        def read(name):
            item = z.getinfo(prefix + name + ".json")
            if item.compress_type != ZIP_STORED or item.file_size > 32*MIB:
                raise ValueError("Use the original ZIP from the lab")
            return json.loads(z.read(item))

        data = read("session")
        for key in ("tracking", "tapping", "errors", "performance"):
            rows = read(key)
            if len(rows) > 2400:
                raise ValueError("Oversized log")
            data[key] = sorted((r for r in rows if type(r.get("videoMs")) in (int, float)
                                and 0 <= r["videoMs"] < 86400000
                                and (data.get("source") != "phone" or "recordingStartMs" not in data
                                     or data["recordingStartMs"] <= r["elapsedMs"] <= data["recordingEndMs"])),
                               key=lambda r: r["videoMs"])
        markers = data.get("impacts", [])
        if not isinstance(markers, list) or len(markers) > 500:
            raise ValueError("Invalid impact markers")
        data["impacts"] = [m for m in markers if type(m.get("videoMs")) is int and 0 <= m["videoMs"] < 86400000]
        if not data["tracking"]:
            raise ValueError("No time-aligned tracking samples")
        return data


def summary(data):
    frames, taps = data["tracking"], data["tapping"]
    times = [x["videoMs"] for x in frames]
    impacts = []
    for marker in data["impacts"]:
        ms = marker["videoMs"]
        impacts.append(dict(marker=marker,
                            frames=[f for f in frames if ms-3000 <= f["videoMs"] <= ms],
                            taps=[t for t in taps if ms-3000 <= t["videoMs"] <= ms]))
    names = Counter(b["name"] for f in frames for b in f["boxes"] if isinstance(b.get("name"),str))
    return dict(impacts=impacts,objectBoxCounts=names,build=data["build"], source=data["source"], partial=data.get("truncated"),
                analysedFrames=len(frames), framesWithBoxes=sum(bool(f["boxes"]) for f in frames),
                actualModes=sorted({f["mode"] for f in frames}), firstSampleMs=times[0], lastSampleMs=times[-1],
                gapsOver500ms=[[a, b] for a,b in zip(times,times[1:]) if b-a > 500],
                tapCounts=Counter(t["side"] for t in taps),
                firstTapMs=taps[0]["videoMs"] if taps else None,
                scheduledTaps=taps, errors=data["errors"],
                settings=data.get("recordingSettings",data.get("initialSettings",{})))


def render(args, original, report):
    from playwright.sync_api import sync_playwright
    detector = original["tracking"][0]["mode"]
    allowed = ("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/",
               "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/")

    def local(route):
        req = route.request
        path = urlsplit(req.url).path
        if req.url.startswith("https://review.invalid/") and path in ("/index.html","/motion.js","/app.js"):
            route.fulfill(path=ROOT / path[1:], content_type="text/html" if path.endswith("html") else "text/javascript")
        elif args.rerun and detector == "objects" and req.method == "GET" and req.url.startswith(allowed):
            route.continue_()
        else:
            route.abort()

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--mute-audio"])
        page = browser.new_page(viewport={"width": 1100, "height": 1020}, service_workers="block")
        page.route("**/*", local)
        page.goto("https://review.invalid/index.html?laboratory")
        page.set_input_files("#openReview", args.archive.resolve())
        page.wait_for_function("""()=>document.querySelector('#history').open ||
          (!document.querySelector('#openReview').disabled && document.querySelector('#reviewState').textContent)""")
        if not page.is_visible("#history"):
            raise ValueError(page.inner_text("#reviewState"))
        page.wait_for_selector("#historyPlay:enabled",timeout=15000)
        limit = int(float(page.locator("#historySeek").get_attribute("max")))
        times = set(args.at or [])
        if args.frames:
            times.update(range(0,min(limit,180000),2000))
            for marker in original["impacts"][:30]:
                if type(marker.get("displayedFrameMs")) is int:
                    times.add(marker["displayedFrameMs"])
                times.update(max(0,marker["videoMs"]+d) for d in (-3000,-1500,-500,0,300))
            for tap in original["tapping"][:30]:
                times.update(max(0,tap["videoMs"]+d) for d in (-500,0,300))
        report["screenshots"] = []
        for ms in sorted(t for t in times if 0 <= t <= limit):
            page.eval_on_selector("#historySeek", """(el,t)=>{
              el.value=t;el.dispatchEvent(new Event('input'))
            }""", ms)
            page.wait_for_function("""()=>{
              const v=document.querySelector('#history video')
              return !v.seeking && v.readyState>=2
            }""", timeout=8000)
            actual = page.eval_on_selector("#history video","v=>Math.round(v.currentTime*1000)")
            name = f"frame-{ms:08d}.png"
            page.locator("#history").screenshot(path=args.output/name)
            report["screenshots"].append(dict(file=name,requestedMs=ms,videoMs=actual))
        if args.rerun:
            page.click("#closeHistory")
            page.select_option("#mode",detector)
            controls = {"volume":"volume","frequencyHz":"frequency","durationMs":"duration","spacingPercent":"spacing"}
            for key, element in controls.items():
                value = report["original"]["settings"].get(key)
                if type(value) in (int,float) and math.isfinite(value):
                    page.eval_on_selector("#"+element, "(el,n)=>{el.value=n; el.dispatchEvent(new Event('input'))}", value)
            page.locator("#strong").set_checked(bool(report["original"]["settings"].get("sustained",True)))
            page.click("#playClip")
            page.wait_for_function("document.querySelector('#status').textContent==='Replay complete'",
                                   timeout=min(limit*2+40000,420000))
            with page.expect_download() as event:
                page.click("#exportRun")
            path = args.output/"rerun-logs.zip"
            event.value.save_as(path)
            result = summary(read_session(path, original=False))
            report["rerun"] = result
            report["sameModes"] = result["actualModes"] == report["original"]["actualModes"]
            a,b = report["original"]["firstTapMs"], result["firstTapMs"]
            report["firstTapChangeMs"] = b-a if a is not None and b is not None else None
        browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("output",type=Path,help="New private output directory")
    parser.add_argument("--frames",action="store_true",help="Capture quiet intervals and the first 30 impact markers and tap events")
    parser.add_argument("--at",type=int,nargs="+",help="Additional clip times in milliseconds")
    parser.add_argument("--rerun",action="store_true",help="Run local code on the clip. Object mode downloads its runtime and model.")
    args = parser.parse_args()
    original = read_session(args.archive)
    args.output.mkdir(mode=0o700,parents=True,exist_ok=False)
    report = dict(original=summary(original),reviewNote=original.get("reviewNote",""),
                  caveat="Approximate clip timing. Compare visible hazards manually. Audio delivery is unverified.")
    if args.frames or args.at or args.rerun:
        render(args,original,report)
    path = args.output/"review.json"
    path.write_text(json.dumps(report,indent=2)+"\n",encoding="utf-8")
    print(path)
    for name in ("original","rerun"):
        if name in report:
            result = report[name]
            print(name, result["actualModes"], result["analysedFrames"], "frames",
                  dict(result["tapCounts"]), "first tap (ms)", result["firstTapMs"])


if __name__ == "__main__":
    main()
