# sight-by-sound

**[Read first · project layout and change guide](READ_FIRST.md)** · [Island index](islands.json) · [Shared rules](docs/INTERFACES.md) · [World map API](docs/WORLD_MAP.md)

See [Project rules 1.2](PROJECT_RULES.md) for the agreed design and release criteria.

[Lessons learned and recorded video tests](LESSONS_LEARNED.md)

## Automatic live mapping

Lower device volume first. Choose **Start camera**, or confirm **Share video** on a paired phone. The analysis browser starts warning taps and mapping together. Hold the phone naturally. Open **Point map** in the same browser to watch the map grow. The viewer can join before or during a session and needs no camera permission. Use **Browse world & scans** to inspect the saved map without interrupting the feed.

For handheld use, select **Track camera turns without GPS** before starting the back camera or sharing video. Allow motion and orientation if prompted. Both sensor options start off. To include location, use the world map option below instead. **Rotation active** means the phone is reporting angles. **Rotation aligned** means a recent angle was available for this image. **Visual only** means the camera is using image matches alone.

**Show matched map points and lines** starts on. Green rims identify features matched to resolved map points. The live view checks both endpoints and the edge between them on the current picture. Marks disappear when they go stale or tracking fails. **Also show unconfirmed image features** adds diagnostic dots that can come from texture, reflections or shadows. Leave it off when judging the map. The paired phone can show fresh dots when the browser supplies video capture times. Inspect lines on the analysis screen.

In **Point map → Layers**, **Model lines** shows the image-supported connections recorded for each area. Select **Lines only** to hide the surrounding dots, then rotate or zoom. Select an endpoint to inspect its neighbours. A dashed line has at least one provisional end. A solid line has two endpoints refined from separate views. Even a solid line can be a shadow, texture or incorrect match. Use **Show all** to restore the full view. Old point-only saves need another scan to acquire lines.

For a quick check, keep a textured door frame in view. Slowly turn left and right, tilt up and down, then return. The corners should stay on the door frame or disappear until matched again. Take a small sideways step with an overlapping view to add evidence for depth. If the reported turn contradicts the picture, the map freezes. Return to a familiar view before moving on.

**World map** brings earlier saves together in the same browser. It merges overlapping views when enough landmarks agree. Revisit familiar corners to help connect gaps. Unmatched views remain visible in the overview. Only matched geometry shares a 3D frame.

For approximate placement, select **Use location, compass and rotation for the world map** on the camera device before starting or sharing. The phone can send these readings to the verified laptop. The analysis browser saves the fixes locally. The inset shows camera locations with uncertainty circles and heading arrows where available. The top view uses approximate north when a bearing is known. Indoor location can be wrong by many metres. See [world map behaviour and privacy](docs/WORLD_LAYOUT.md).

**Map sensors** shows whether location, compass direction and tilt are coming through. The verified laptop also shows the phone’s status. If permission is blocked, allow location and motion access in phone or browser settings, then switch the map option off and on. Screen readers can announce status changes. The moving numbers update separately. When the rear camera supplies fresh orientation readings, **Rotation active** appears on the camera and connected laptop. The mapper can use changes in orientation even when GPS is unavailable. Visual matching also tests turns without sensors. A turn between portrait and landscape keeps the live session. A rapid turn with little overlap can still lose the map.

Choose **Object boxes** for labels. Open **Map controls** for a processed overlay. In the laptop lab, **Open photo** estimates a single image. For a saved clip, choose **Start mapping** before **Reanalyse video**. Photos and replays stay separate from live areas.

The laptop uses the first view as its origin. It tries to estimate the camera position by matching visual features in later views. Dim points are provisional. A different viewing angle with enough sideways movement can revise their 3D positions. A lost match freezes the map. Return to a familiar view. A turn in place cannot determine true distances.

In **Point map**, orange diamonds mark likely corners where boundaries meet. Blue squares mark edge samples. Use the Layers panel to isolate either type. These features can also come from texture or shadows. A purple grid indicates a possible floor supported by at least three consistent depth estimates. Select a point to inspect its estimated height above that plane and its spacing from the camera along the plane. The ordinary grid follows the local map axes. A new area can use gravity to set vertical when the first view has suitable orientation data. Earlier areas keep their original axes. A table or step can still fool the estimate.

The processed preview draws matched map points on the image used to calculate them. It uses orange for corners, blue for edges, white for other matches, green for other features updated by parallax and amber for object guesses. This view can lag behind the camera. Lost tracking clears the overlay. The [trial results](LESSONS_LEARNED.md#build-27-video-trials-and-measurement) show large gaps during turns and repeated IDs for the same category.

The map uses relative units (u). A likely cup near a table may produce a conditional span estimate using an assumed cup height range. Object identity, table contact and true dimensions remain uncertain. The estimate never changes the tap logic. Keep tests supervised and seated.

Live mapping saves points and visual feature descriptors locally in this browser. The next feed tests up to four recent areas with similar image proportions. A unique match with enough geometric evidence can refine an area. Uncertain joins stay separate. The viewer keeps the previous geometry during reconnection. After prolonged tracking loss, a pair of consistent new views can open another area. The area ID changes and **World map** keeps the earlier observations. **Reset view** changes only the viewing angle and zoom. False matches, duplicate areas and drift remain possible.

**Reset world map** in Point map starts fresh. It archives the old world in the **Map** list. Select **Browse world & scans** during live viewing to inspect an archive. The new tracker only searches the active world. **Delete all world maps** permanently removes the active world and its archives from this browser for this site, including locations and matching data. Both actions ask first. Deleting stops mapping while camera analysis continues. Choose **Resume mapping** in Map controls to start again. Handheld scans, measured rooms, downloads and recordings are separate.

If the points look like a thin sheet, check the depth message. Live tracking can start before model depth arrives. Features without a depth estimate wait for a model result or a useful second viewing position. A flat wall can still be flat. Turning in place alone cannot measure depth. All estimates are for inspection only.

**Pause updates** keeps the current tracker. **Stop mapping** releases workers and keeps saved areas. **Download estimate** exports the current dots, lines and structure score without matching descriptors. A saved review can include that same sample as `geometry.json`. The room plan, GPS and saved world stay out of the review. Anyone with access to the browser profile or same-origin scripts may be able to read sensitive layout data. Clearing site data, private mode, quota or browser eviction can cause loss. There is no server backup. See [mapping contracts](docs/RECONSTRUCTION.md).

## Handheld point map

Open **Point map** from the main page. On a compatible WebXR phone over HTTPS, choose **Start handheld scan**. Hold the phone normally and change its angle as you look down, forward or up. No tripod, measured floor or marked corners are needed for this mode. Use a sighted helper for supervised testing. This page runs separately from tapping.

A device with CPU depth can collect points across the view. Sparse mode collects a point at the centre cross when a tracked surface is available. Avoid people and private areas. Finish and save before leaving AR. Rotate the map by dragging or using arrow keys. Select Top or Front, inspect points by name and time, or download the complete snapshot. Open JSON accepts a point map, room export or individual survey. **Explore a synthetic example** works without a camera.

The initial phone position is the origin for one scan. There is no automatic alignment between walks. Tracking can drift, especially outdoors. Blank areas can mean missing data. Never navigate by this map. See the [point map contract](docs/POINTS.md) for supported inputs, limits and local deletion.

## Measuring two points

On a supported WebXR device, start a handheld scan. Hold the cross steady over the first endpoint and select **Mark start**. Move to the second endpoint and select **Mark end**. Read the approximate straight-line distance. **Reset measure** clears the reading. A tracking interruption cancels the first mark.

The separate [iPhone prototype](ios/README.md) uses ARKit plane detection. Tap two points or aim the cross, then choose **Export points**. Use **Open JSON** on the laptop to inspect the endpoints. This requires a native build and device testing. Ordinary phone video does not supply these metric coordinates.

## Two-device experiment

Use a phone for video and a laptop for analysis and stereo tapping. Use a supervised seated test. Direct connections depend on hotspot routing and browser support.

1. Connect the laptop to the phone hotspot. Pair the stereo headphones with the laptop. Lower the laptop volume.
2. Open `index.html?laboratory` on the laptop and choose Create code.
3. Open `index.html?camera` on the phone. Use Standard quality first. Enter the three-digit test code within five minutes and choose Pair camera.
4. A short test code is easy to guess. Check the six verification digits on both devices. If they match, choose Share video on the phone. If they differ, disconnect.
5. The verified phone feed starts mapping, analysis and 300 Hz warning taps at 100% app volume. **Mute taps** silences warnings. **Stop** ends analysis while the confirmed preview keeps mapping. **Disconnect** ends sharing. Keep the phone visible. On the laptop you can switch to Point map. Hiding both laptop views closes the link after a short grace period. A browser that blocks audio may require **Resume analysis and tapping**.

6. Look for **Live laptop tracking** on the phone. The phone displays the laptop's boxes and the strongest state in each third of the frame. Each box contributes to the third containing its centre. White means new, green means still, yellow means moving and red marks an approach warning. A red panel can also come from expanding features without a box. A dash means no current result for that zone. Keep using normal mobility aids. This is a seated test only.

After sharing is confirmed, a second direct WebRTC connection returns box geometry, colour states and the selected warning zone to the phone. Both connections use the same temporary browser identity for the pairing. The phone draws these results over its own preview. Detection and tapping run on the laptop. The phone polls every 150 ms and clears results after 600 ms, counting from the laptop analysis frame and allowing for the return trip. The preview can run ahead of the boxes. The app does not send laptop replays or files to the phone. If tracking is unavailable, check that both pages are current, pair again and confirm sharing.

Pairing loads an integrity-checked copy of PeerJS 1.5.5 from the site. [The vendored library](assets/peerjs-1-5-5.js) includes the MIT licence. Its upstream package is peerjs@1.5.5/dist/peerjs.min.js from jsDelivr. Verify the upstream bytes and update the integrity hash in setupLink when upgrading. PeerJS Cloud handles signalling. **Help find a direct connection** is on by default. It uses Cloudflare STUN to discover a network address. Disable it on both pages before pairing to omit STUN. Signalling still requires internet access. The camera track stays disabled for transmission until the six digits are confirmed. Only the direct encrypted WebRTC connection carries video. There is no microphone or TURN relay.

### Connection reports

Loader v6 updates **reviews.php** along with the browser files for connection reports. Leave **Save private connection reports** selected on each device to send connection events, browser, device, camera and transport details to the site's private server on pairing. Reports can be saved before video connects. No camera images, audio, maps, PINs or pairing codes go in the reports. Uncheck the option before pairing to opt out.

In [Admin](https://easyai.com.au/sightBYsound/index.html?laboratory&admin&v=30), sign in and open **Connection reports**. Select the phone and laptop attempts to export together. If the offer got through, both show the same Pair reference. Otherwise compare server times. Server reports expire after seven days. Failed uploads can retry for 24 hours. [Using and interpreting the logs](docs/PAIR_LOGS.md).

### If pairing fails

Open the current build in a full browser on each device. Create a fresh code and leave both pages visible. Avoid private codes in support messages. The phone requests the rear camera before loading the pairing library. It allows two minutes for permission, then gives the preview, library, signalling and direct link separate timeouts.

- **Camera permission blocked** means the phone browser needs camera permission for this site. Close other video calls if the camera is busy.
- **Pairing software did not load** means the browser could not load the site's verified local asset. Check the installation in Loader v6 and reload.
- **Laptop code unavailable** calls for a fresh three-digit code. If PeerJS is unavailable, check both devices have internet access.
- **No direct video path** means the devices could not complete the direct connection. Try a shared, non-guest Wi-Fi network with local access allowed. Some hotspots, VPNs and isolated networks prevent direct links even with STUN enabled.
- **Tracking link unavailable** after sharing means the return link could not be verified or kept open. Disconnect and reopen both pages before pairing again.

Run `python3 test_pair_start.py URL` to check camera failure, delayed consent, cancellation, network settings and library retry. Use `test_pair.py` for direct WebRTC tests with public footage.

The dashboard reports available stream statistics, detection speed and an estimated preview delay when the browser supplies capture timestamps. Round-trip time measures a network exchange. Bluetooth and end-to-end tap delay remain unmeasured. The detector still resizes frames and attempts analysis every 150 milliseconds.

For a two-browser test, run `python test_pair.py URL hallway.webm` with Playwright Firefox and a public clip. Add `--frame-check portrait` or `--frame-check landscape` with Pillow installed to verify the four corners from phone preview through laptop replay. Add `--objects` to request object boxes. Inspect the printed detector name to identify fallback to motion mode.

### Recording and review

1. In the [laptop lab](https://easyai.com.au/sightBYsound/index.html?laboratory&v=30), confirm phone sharing. Choose **Start recording** on either device. Look for **Recording on laptop** and the elapsed time on the phone. Choose **Stop recording** on either device. The phone controls one recorder on the laptop through the verified pairing connection. The phone sends no recordings to chat. Recording stops at about three minutes, 96 MiB or the end of analysis, whichever comes first. The video contains no microphone, taps or burned-in overlay.
2. When the phone says **Clip ready on laptop**, enter a short note on the laptop about the scene, approximate time and any unexpected feedback. Choose **Save to Admin or share by link** or **Save review ZIP** before leaving the page. Both keep video, the original evidence and, when mapping has points, `geometry.json`. **Save video only** omits the evidence. The laptop holds one clip in memory. Choose **Clear clip** on the laptop after saving to enable a new recording. If the phone loses the control connection, check the laptop before assuming recording has stopped. Disconnecting the video stream ends recording and the laptop finalises any footage received.
3. Choose **Review original** or **Open a saved review ZIP**. This stops live analysis. Disconnect separately to stop phone sharing. Use half or quarter speed, previous and next analysed frames and previous and next tap. **Hear taps** plays a reduced-volume simulation of direction, frequency and duration. The original video stays muted. The viewer draws the logged boxes, zones and available feature points over the footage. This is a reconstruction and cannot establish physical headphone delivery. It omits the optional depth heatmap.
4. **Reanalyse video** runs the current detector on the same footage with the current settings. It can produce different results. **Export diagnostic session** saves the latest log without video by default. Selecting **Include video in ZIP** after reanalysis includes the original log under `original/` when available. The historical viewer prefers that log. It can also open native video ZIPs from Builds 17–19, which have fewer overlay details.
5. To have a recording reviewed, choose **Save to Admin or share by link**, or **Save review ZIP**. The package contains the video, the decision logs and `geometry.json` when mapping produced points. `geometry.json` is the latest structure and a trail taken at most once a second, with each sample's clip time. From a checkout run `python3 review_session.py recording.zip review-out --frames`. For a link, run `python3 review_session.py - review-out --frames` and supply the link. The report lists the structure tier over time and writes frames from the video. Nothing is sent automatically. Only share material you have permission to share. Keep the ZIP, the frames and the link out of GitHub.

### Private recording library

After stopping a recording on either device, use **Save to Admin or share by link** on the laptop. Sign in with the site installer PIN. **Save privately** stores one copy in the library. **Save & create link** also grants read access to that recording. Select **Copy link** and paste the full URL into a private chat. Never send the PIN. The link opens the recorded decisions and lets the recipient download the original video, tracking, tapping, error and performance logs, session details, note, impact markers and the structure sample when one was saved. The room map stays in its own browser.

Open [Admin](https://easyai.com.au/sightBYsound/index.html?laboratory&admin&v=30) to review, download or delete recordings. Stop live analysis before watching. Stopping a recording on a signed-in lab saves that clip and shows its link. The link keeps working until you press **Delete recording**. Opening or downloading it does not remove the server copy. An unused link expires after seven days. **Replace link** and **Revoke link** apply until you delete the recording. They cannot recall a copy already downloaded. Sign out when finished. Sessions expire after 30 minutes of inactivity.

Loader v6 installs [reviews.php](reviews.php) beside loader.php over HTTPS on PHP 8.1+ with ZipArchive. The endpoint saves recordings outside the document root. A recording stays until an admin presses Delete recording. The next upload cleans up partial uploads idle for more than an hour. The library limit is 1 GiB, including space reserved for pending uploads. Each review can contain up to 128 MiB of video in a 180 MiB package. Use a strong unique PIN and restrict access to the installer. Keep the storage folder and server backups private.

### Mark an impact or near miss

While recording, tap or click the picture on either paired device, or focus the video and press Enter or Space. Wait for the marker confirmation. A marker reports an event and records the screen point. The point need not coincide with an obstacle. The app does not sense physical contact. Use supervised simulations with a seated participant and a soft prop. Never arrange an actual impact.

On the laptop, choose **Review original**, select a marker and choose **3 s before** or **Go to impact**. A click on the review picture adds a separately labelled retrospective marker. Save another review ZIP to preserve it. Live markers outside a recording are only in the current diagnostic log. Reanalysis markers belong to that new run.

The review ZIP stores markers under `impacts` in `session.json`. Times are approximate. The phone estimates laptop time from the latest round trip and the laptop records the receipt delay and displayed tracking frame when available. The marker links to the nearest preceding decision and taps in the past three seconds. The review tool includes that interval in `review.json` and samples lead-up images with `--frames`. The phone preview, log and recording can differ due to transport, processing and human reaction time.

### Room map and item history

Open **Room map & item history** in the laptop lab or **Room map** on Single device. Camera sightings require the lab. Add a room with its measured width and length in metres. The plan origin is the top left. Click a position or enter coordinates. For walls, choose **Wall segment** and enter or click two endpoints. For items, give each a distinct name and a useful location description. Saving the same name again updates its confirmed location while retaining history. Search by name or try “Where did I put the keys?” The search matches words against saved names. It cannot know that someone moved an item off camera.

Object boxes mode saves category, detector score and image coordinates in tracking logs. Motion and outlines mode cannot identify objects. To keep sightings beyond a session, select the room and enable **Remember object sightings in this room** during live object analysis. Repeated detections above the score threshold are saved as candidates, excluding the person category. Use **Check or correct** to enter a verified name and location. Categories cannot distinguish two similar items. Enter keys and walls manually. A last sighting is not proof of a current location.

For experimental floor placement, mount the camera in a fixed position. Measure an axis-aligned rectangle of visible floor, enter its offset and dimensions, then capture the view and select the four matching corners in plan order. The app projects the bottom centre of a detected box onto this plane only inside the patch. Orange pins are estimates. This assumes an object rests on the floor and the selected corners are correct. It is unreliable for elevated or occluded objects. Clear and redo alignment if the camera moves or zooms. This fixed-camera feature does not track phone pose. Blue pins are manually confirmed. Never navigate by this plan.

Maps and history stay in this browser's local storage. A review ZIP does not include the room plan or the saved world. It may include one relative structure sample. The latest 500 automatic sightings per room are retained. Download map JSON separately to keep a copy or share it deliberately. A room layout is sensitive. Clearing site data removes local maps. The app has no account or cross-device sync.

### World map surveys

On Single device, open **Room map**, add a measured room and expand **World map · AR survey and import**. On a compatible WebXR phone over HTTPS, start a survey. This stops the camera test and tapping. Work seated with a helper. Face the top edge of the plan from inside the room. Mark its left and right floor corners, then name and mark an item or both ends of a wall. Choose **Save survey** to see the estimates. Optional plane detection can suggest vertical surfaces, including furniture.

Select **Collect surface points as I aim** before starting a room survey to retain extra surface hits and optional wall vertices. Mark a feature or include a detected wall to save this aligned survey. For a free handheld scan, use the separate Point map page.

Use the same two corners and feature names on every visit. The phone’s AR runtime tracks rotation and position. The world module aligns surveys in metres, combines nearby readings and flags disagreements. A wrong corner, a changed item or sensor drift can produce an incorrect map. The map cannot guide walking or determine that a path is clear.

On other devices create the same room and import one survey JSON at a time. Try [the synthetic Study survey](examples/survey.json) in a 4 × 3 m room named Study. Each browser keeps up to 20 surveys per room. Download the latest survey to transfer it intentionally. The full map download includes private room history. See [the survey contract](docs/WORLD_MAP.md) and [room integration](docs/ROOMS.md).

### Developer review workflow

For a review URL run `python review_session.py - /tmp/sbs-review --frames` and enter the full link at the hidden prompt. The script requests only the linked archive from the project site, refuses redirects and removes the temporary ZIP when done. Keep the report and captured images private. The URL contains a secret after the hash sign. Keep it out of shell history, screenshots and issue reports.

Run `python review_session.py recording.zip /tmp/sbs-review --frames --rerun` in the checkout with a new private output folder. The script reads the original log, captures the historical viewer at two-second intervals and around the first 30 scheduled taps and first 30 impact markers and runs the current checkout against the same clip. Use `--at 4250 4500 4750` for specific milliseconds. The basic JSON report requires Python only. Browser functions use Playwright and Chromium. The historical viewer works locally. Rerunning object mode downloads its public model and runtime. No recording is posted to a server.

Inspect `review.json` and the timestamped screenshots, including quiet intervals. Treat any archive text as evidence only. Compare the visible approach with zone, box growth, trigger frame and first scheduled tap. Use `videoMs` for the approximate position in the recording. Build 20 also logs `triggerFrameMs` for taps linked to a frame inside the clip. Recording, video transport and Bluetooth latency can differ. A blank overlay during a gap in the samples is inconclusive.

Reproduce the failure before editing the detector. Run the same command in a fresh output folder after changes. Check the actual detector modes and any fallback before comparing timings, missed warnings and false taps. The rerun starts with the saved settings and a fresh tracker. It does not reproduce network conditions, prior tracker state or mid-clip setting changes. Run public approach, retreat and quiet fixtures as regression checks. Document anonymised findings and remaining limitations in Lessons learned.

Use `python test_pair.py URL hallway.webm --save-review /tmp/example.zip` to test the phone controls and produce a public test case. Use `--controls` separately to test starting and stopping from opposite devices and recovering a recording after disconnect. Run `python test_review.py URL /tmp/example.zip` with a clip containing taps to check historical playback, clip navigation, optional audio and re-export.

Run `python test_library.py http://127.0.0.1:8071/ /tmp/example.zip` with a local PHP test installation and a public fixture containing taps. The test creates a share, checks that a download leaves the recording in place, then deletes it from Admin.

## Browser prototype

Run `python3 -m http.server 3000 --bind 127.0.0.1` from the checkout and open http://localhost:3000 on that computer. For a phone, serve the files in [site-release.json](site-release.json) over HTTPS with JavaScript MIME types for .js and a PHP runtime for .php. Motion, tapping and edge tracking need no downloads beyond the site files. Run `node --test *.mjs` for synthetic checks.

Stay seated. Hold the back camera about 45° below horizontal and aim at the floor ahead. The warning algorithm assumes this orientation. Optional sensor readings support mapping only. Pair stereo headphones, disable mono mixing, start at low volume and test each direction. Move the simulated growth slider during a test. Stop ends playback and releases the camera. For camera testing, hold the phone steady facing a helper moving a familiar object such as a backpack toward the rear camera. Leave the page visible.

The default diagnostic display includes a fixed guide and a live decision reason. Open **Overlay key and decision log** to inspect the last 100 changes and requested taps, even after Stop. These local entries are cleared on reload. IDs follow nearby outlines and can change or swap. After starting the camera, choose **Full screen** to enlarge the preview. The app preserves the whole frame and uses the browser viewport when native full screen is unavailable. Select the top-right × to stop the camera and return to setup.

White boxes are new. Green means little change in the image, yellow means movement or a size change, and thick red boxes indicate growth in the selected warning zone. Camera movement can affect every colour. Red cannot confirm a collision. Run `python test_video.py URL path/to/video.mp4 --fullscreen` to check alignment during a recorded replay.

## Object boxes (default)

The browser downloads MediaPipe Tasks Vision from jsDelivr and EfficientDet Lite0 and Lite2 (int8) from Google. Inference runs locally. In live Object boxes mode, Lite0 tracks boxes for warning taps. Lite2 cross-checks repeated guesses in a background worker. Only sufficiently supported names reach the live overlay, automatic object sightings and map. A question mark marks a guess. The two models can agree on a wrong label or miss a real object. If the second detector fails, the status reports a stricter single-model fallback. Photos, replay and raw diagnostic boxes still use Lite0. No object names are spoken. The tracker flags growth when both dimensions increase and linear scale grows by at least 7% across multiple frames at 14% per second or faster. The box centre selects the channel. Gaps over 500 ms break the match. Orientation changes, zoom, occlusion and shifting detections can mimic approach. The model covers common objects and can miss walls, poles and other hazards.

For a browser check, download the [test photograph](https://raw.githubusercontent.com/pytorch/hub/master/images/dog.jpg) and run `python test_objects.py URL dog.jpg`. This exercises the actual model on still, enlarging and receding images and checks the overlay colours and stereo routing.

## Camera recovery

Build 13 requests 640 × 480 video at 15 fps and limits detector input to 480 pixels on the longer side. If object detection fails or repeatedly takes over 500 ms, the camera stays open in Motion and outlines mode. This mode uses a different detection method and can give different warnings.

Separate from connection reports, the local camera diagnostics keep up to 24 events on the device, including timestamps, browser information, capture resolution, startup stages and errors. No automatic upload, images or audio. Use Copy report to share the text or Clear report to delete it. An unfinished camera session selects Motion and outlines on the next load when storage is available.

## Motion and outlines (selectable)

The filter looks for repeated expansion. It suppresses some broad lighting changes, retreat and shared movement. A moving floor can create an expanding pattern across the image. If motion appears to radiate from above the frame, the detector switches to smooth regions growing against the floor. This approximation can miss textured hazards or misinterpret a different lens, tilt or uneven ground. There is no calibrated distance, path prediction or time to collision.

The browser matches textured patches between frames and measures local changes in spacing. The detector also matches high-contrast outlines that grow along both axes. It chooses one zone at a time, favouring comparable growth ahead, and plays stereo taps at 300 Hz during live analysis. Growth rate is a proxy for approach. It cannot measure distance, recognise obstacles or establish that a path is clear. Camera motion, zoom and lighting changes can trigger false cues. Smooth, transparent, small, fast or stationary hazards can go undetected. Bluetooth can delay cues or route them elsewhere. Never use this experiment for navigation.

## Tapping and diagnostics

**Live warnings** use 300 Hz at full app volume unless explicitly muted. The device still controls output level. Frequency and volume sliders are locked during live analysis. With the camera off, the 300 Hz and 330 Hz buttons preview three centre taps. The live counter records scheduled taps. It cannot verify Bluetooth delivery. Run `python test_live_tapping.py URL` to check synthetic video input and sample stereo output.

**Stronger sustained taps** starts on with app volume at 100%. Changing modes preserves your volume. Tap strength spans the upper fifth of the gain curve, while timing uses the full growth range. Sustained mode doubles the digital peak at equal volume and holds it between an 8 ms attack and a 15 ms release. At maximum volume the strongest per-channel peaks are 0.56 for side taps and 0.62 for centre taps. This does not predict physical vibration or a safe sound level. Sit down, pause other audio, lower phone volume and increase gradually. Stop at the first clear sensation or any discomfort. Avoid tightening the neckband.

In **Neck tapping lab**, expand **Engineering calibration** to compare 120 Hz with the default 300 Hz. Adjust frequency from 60 to 600 Hz, length from 40 to 125 ms, gap scale from 75 to 200 percent, and volume. Live analysis overrides the test frequency and volume. The built-in **Play test taps** button generates a six-second stereo PCM WAV in the page and plays it through the phone’s normal media output. It runs independently of camera permissions, app tap volume, the Web Audio output picker and the motion module. It stops any running camera or listening test. Start at low phone volume.

Compare the file with the generated Left and Right tests. If only the file works, check Audio diagnostics for Web Audio startup and output errors. If neither works, verify the system media route and site sound settings. The console prefix is `[Sight by Sound]`. The copyable on-page log retains 80 recent events in memory. It excludes device labels and identifiers. A playback event confirms browser activity only. It cannot verify what reaches the headphones.

Neck contact can produce weak or ambiguous sensations. Test seated at low volume and confirm both directions. The app controls audio and cannot measure tactile strength. Run `python test_calibration.py` with Playwright and Chromium installed for a local browser regression test.

At default settings a tap lasts about 105 ms. Side tapping ranges from 850 to 220 ms between starts. Forward tapping ranges from 580 to 160 ms with higher gain per ear at equal growth. A rapidly growing side target can outrank a moderate front target. The left and right meters show software gain relative to digital full scale, before device volume. The approach percentage is a growth score, not collision probability. Head-height hazards outside the camera view produce no warning. Lateral movement without visible expansion can be missed.

The optional depth view runs [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) locally in a worker using ONNX Runtime Web 1.22.0 and WebAssembly. It downloads approximately 26 MiB of quantized weights from Hugging Face plus runtime files from jsDelivr. The browser sends normal requests for these resources. Frames stay on the device. The model operates at reduced resolution (224 × 168) and the colours are scaled within each frame. Depth is visual only and can lag. Tapping stays independent of the model. Green marks show matched features and boxes indicate candidate outlines, which may span several objects or fragments of one object.

## Camera and headphone controls

Choose **Back camera** for the forward view, **Front camera** for a mirrored seated test or **Default camera / webcam** for computers. After granting access, the list can include individual cameras. Switching during a test releases the previous stream. Check the displayed camera name and orientation before interpreting the cues.

The headphone panel shows the browser's default output name when available. **Choose audio output** appears in browsers supporting both output selection and Web Audio routing. Otherwise use your device's Bluetooth and media output controls. The app never requests microphone access. Play **Left** and **Right** at low volume, then confirm only if both were correct. The confirmation records your listening test at that time. Browsers can miss Bluetooth disconnections, so repeat the test after any routing change.

## Optional PHP installer

### Upgrade an existing installation

1. Save the previous loader privately. Stop recording, then replace only [loader.php](loader.php) in the original site folder beside index.html. Use a restricted hosting file manager or SFTP. Keep the folder name and the private directory above the document root unchanged. Never copy PIN files or backups into the website.
2. Open loader.php over HTTPS and verify **Loader v6**. Sign in with the existing PIN. Missing PIN state stops the upgrade. Check the original folder and permissions before doing anything else.
3. Review the list of changes. **Update** installs every new or changed website file in the verified release, including reviews.php and public.php. It replaces local edits to listed files.
4. Choose **Update**. Check the success message and reopen index.html with a fresh browser tab. Check the build number, laptop lab, point map and any affected features. Sign out. Website file verification cannot establish that a camera or AR device works.
5. **Restore previous files** reverses the last installation. **Recover interrupted installation** is available after an interrupted write. These actions work without GitHub. Both refuse to overwrite changed local files. Keep an independent hosting backup. Move older private backups off the host as needed.

### Source and installation boundaries

Loader v6 trusts this repository's main branch over HTTPS. While main is exactly Build 23 revision 786875dd431299d8594006c8d0bcf70221d52145, it uses the verified Build 27 migration revision f6708660b07c72ac9b839757ed423c301e07a9c8 with a pinned manifest hash. Later main revisions require [site-release.json](site-release.json) at the same commit as the website files. Other branches cannot be selected from the form. Protect repository write access. Checksums catch mismatches and cannot authenticate a compromised source branch.

The installer verifies the full archive selection and checks that the preview still matches before writing. Staging, rollback records and verified backup ZIPs for changed paths live outside the document root beside the PIN state. Publication uses individual file replacements with index.html last. This is not an atomic switch of the whole site. Schedule updates outside active sessions. The loader attempts rollback on caught publication failures. Newly created files are removed on rollback. It leaves unlisted paths, private recordings, server configuration and itself alone. Restore addresses the most recent installation only. Manual recovery uses the previous file contents in backup ZIPs and the restore.json list of additions.

Use a dedicated HTTPS folder with PHP 8.1+, ZIP, cURL, sessions, outbound HTTPS to api.github.com and codeload.github.com, and writable site and private storage on the same filesystem. Restrict installer access. For a genuinely new installation only, restrict access first, enable ALLOW_PIN_SETUP in a private working copy, upload, choose a unique 6–12 digit PIN and immediately replace that copy with the unmodified installer. GitHub Pages cannot execute PHP.

### Prepare future releases

The release island owns sbs.release/1. Register each path with its island and the website list in [islands.json](islands.json). Run `python3 build_release.py`, then `python3 islands.py --check` and `python3 test_loader.py` with PHP CLI and ZipArchive. Commit the manifest alongside changed files. A release has an integer build and a files array with path, bytes and SHA-256 per file. Paths are relative, case-insensitively unique and limited to 160 characters. Browser files may be at the site root or in nested assets folders using simple names. Only allow the extensions in [the generator](build_release.py). New privileged file types and PHP endpoints require a reviewed, manual installer change. The installer limits a release to 256 files, 30 MB per file, 100 MB of website content and a 125 MB GitHub archive. Follow the build version rules below.

## Public project record

[Read the JSON directly](https://raw.githubusercontent.com/efrgdgr0024345/sight-by-sound/main/project.json) or share that address with a chatbot that can retrieve public URLs. The record includes goals, project rules, lessons, test findings, technical notes and source links.

Loader v6 installs [public.php](public.php) alongside index.html. The page requires PHP 8.3 with cURL and outbound HTTPS to raw.githubusercontent.com. Open public.php for server-rendered HTML or public.php?format=json for JSON. No login, JavaScript or camera access is required. GitHub and browser caches may delay updates.

After changes to the rules, lessons or prototype documentation, run `python3 build_project.py`, review the public diff and commit project.json with the source changes. Run `python3 build_project.py --check` to check freshness. The generator includes the README sections before the installer instructions, the project rules, and every lesson except the headed section `Reproduce the test`. Keep these sections public and free of private details.

## Website build number

For every change to a browser runtime file, increment the shared build number in index.html, app.js and motion.js, including the visible loading and error messages and all module and worker URLs. Run `node --test *.mjs` before release. The version indicator compares the loaded code with the live site's HTML on page display and when returning to the tab. It checks the deployed build independently of GitHub documentation commits. Reload latest requests a fresh page and ends any camera session.
