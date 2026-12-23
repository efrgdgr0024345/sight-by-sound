# Read first · Sight by Sound

A browser prototype for people with sight loss. A phone camera supplies images. The detector looks for approach and the audio system requests left, centre or right taps. A separate world map remembers where features were measured. **A quiet camera or a remembered location cannot establish a safe path.** Use supervised seated tests with normal mobility aids.

## Start here for a change

1. Read [project rules](PROJECT_RULES.md), then the [shared interface rules](docs/INTERFACES.md). Check [past failures](LESSONS_LEARNED.md) for the behaviour you plan to change.
2. Read the relevant cards in [islands.json](islands.json). Each island is a responsibility with its own inputs, outputs, tests and review triggers. Run `python3 islands.py world` or `python3 islands.py room-map.js` for the owner, direct providers and consumers. With no arguments the command prints every card.
3. Trace both ends of each changed interface. Include other repositories that read or write it. Repeat for downstream changes. Check release for every new runtime file and architecture for every new island.
4. Run the focused tests in the cards and the checks below. The [README](README.md) covers device setup, test fixtures, privacy and release steps.

## Where the parts meet

| Island | Start reading | What crosses the boundary |
|---|---|---|
| Runtime | [index.html](index.html), [app.js](app.js) · start, stop, draw | Routes and owns the live media lifecycle |
| Tracking | [motion.js](motion.js) · createDetector, createBoxTracker | Image features or boxes become a zone and urgency. [labels.js](labels.js) checks live names separately |
| Tapping | motion.js · cue, app.js · scheduleTap | Zone and urgency become stereo timing and gain |
| Connection reports | [pair-log.js](pair-log.js), [reviews.php](reviews.php) · pairStore | Independent phone and laptop timelines, private [sbs.pair/1 storage](docs/PAIR_LOGS.md) and Admin export |
| Pairing | app.js · setupLink, phoneDisplay, phoneRecorder | Confirmed phone video goes to the lab. Overlays and recording status return |
| Studio | app.js · createStudio, createHistory | Clip, timestamped evidence, replay and markers |
| Archive | [review-zip.js](review-zip.js), [review_session.py](review_session.py) | Stored ZIP entries and validated review data |
| Library | [reviews.php](reviews.php), app.js · createLibrary | Explicit upload, admin access and revocable review links |
| Rooms | [room-map.js](room-map.js) · createRoomMap | Room selection, manual edits, sightings, surveys and local storage |
| XR | [xr-survey.js](xr-survey.js) · scanRoom | Tracked surface points and optional vertical planes become a survey |
| World | [world-map.js](world-map.js) · buildMap | Validated metric surveys become room estimates |
| Live map | [live-map.js](live-map.js), [world-store.js](world-store.js) | Local viewer updates, saved areas and private matching checkpoints |
| World layout | [world-layout.js](world-layout.js), [world-worker.js](world-worker.js), [map-location.js](map-location.js) | [Visual joins, optional phone location and compass, one evolving world view](docs/WORLD_LAYOUT.md) |
| Lab map | [lab-map.js](lab-map.js) · createLabMap, observation | Aligned pixels and detector boxes from a photo, feed or replay. Fresh image points go back to the video |
| Reconstruction | [reconstruction.js](reconstruction.js) · createReconstruction | [Observed features and optional orientation → estimated scene and camera pose](docs/RECONSTRUCTION.md) |
| iPhone | [Xcode project and verification](ios/README.md), [SightMeasure.swift](ios/SightMeasure.swift) | Two ARKit plane hits → local metric endpoint file for Point map |
| Handheld | [handheld.js](handheld.js) · walk, unproject, collector | A tracked WebXR frame produces local depth or surface points and can measure two endpoints |
| Points | [point-map.html](point-map.html), [point-map.js](point-map.js), [point-view.js](point-view.js) | Read-only room projections, local scan storage, inspection and [snapshot exchange](docs/POINTS.md) |
| Release | [loader.php](loader.php), [build_project.py](build_project.py), [public.php](public.php) | [Website release manifest](site-release.json) from [build_release.py](build_release.py) and generated [project.json](project.json) |
| Architecture | [islands.py](islands.py), [islands.json](islands.json) | File ownership, dependencies and review rules |

The table lists logical boundaries. Tracking calculations, survey geometry and ZIP handling run independently. The room editor and XR adapter need browser facilities. Several older controllers still share app.js and index.html. Search by function name. Keep new logic in separately testable modules with explicit inputs.

## Trace a request

- **Single device** opens index.html. The camera loop calls tracking, 300 Hz warning taps and mapping. **Room map** can instead start a separate AR session, which stops analysis. It never feeds a tap decision.
- **Paired** uses `?camera` and `?laboratory`. The lab owns detection and recording. Its live boxes can supply [room sightings](docs/ROOMS.md). They contain image coordinates. A fixed floor calibration is valid only for that view.
- **Live point map** starts automatically on the analysis device with local camera activation or verified sharing. A separate Point map tab follows that feed. See [persistence and rejoining](docs/RECONSTRUCTION.md). It projects matched points onto the corresponding processed frame and uses relative units and its own export format.
- **Point map** opens a separate page. Handheld capture starts without room setup. The point viewer also reads saved rooms, survey files and point snapshots. No point data feeds tapping or playback.
- **Map** accepts [survey v1](docs/WORLD_MAP.md) from XR or a JSON file. The world module aligns the observations. Rooms displays the estimates, keeps them in this browser and lets the user export them separately.
- **Review** reads a local ZIP or a shared recording. Playback reconstructs saved decisions. Reanalysis produces another run. Neither path updates the map.
- **Public documentation** comes from reviewed Markdown via build_project.py. Edit the sources and regenerate project.json. The public PHP page reads the main branch.

## Quick checks from the repository root

```sh
python3 build_release.py --check
python3 islands.py --check
python3 build_project.py --check
node --test *.mjs
python3 -m http.server 3000 --bind 127.0.0.1
```

In another terminal, with Python Playwright and Chromium installed, run `python3 test_survey.py http://127.0.0.1:3000/` and `python3 test_map.py http://127.0.0.1:3000/`. The former supplies synthetic XR poses. A real phone over HTTPS is still needed to check sensor accuracy. For a phone-free demo create **Study**, width **4**, length **3** and import [the synthetic survey](examples/survey.json) under **World map**.

**Releases from Build 27** · Register website files in both the relevant island and the website list in islands.json. Run `python3 build_release.py` and commit the manifest with any changed website files. [Loader v6](README.md#optional-php-installer) installs all changed website files in that manifest together, including PHP. The first upgrade is pinned while main still points to the old Build 23 commit. Later releases use main. The iPhone project ships separately and needs a Mac for building and signing.
