# sight-by-sound

See [Project rules 1.2](PROJECT_RULES.md) for the agreed design and release criteria.

[Lessons learned and recorded video tests](LESSONS_LEARNED.md)

## Two-device experiment

Use a phone for video and a laptop for analysis and stereo tapping. Keep both pages visible during a supervised seated test. Direct connections depend on hotspot routing and browser support.

1. Connect the laptop to the phone hotspot. Pair the stereo headphones with the laptop. Lower the laptop volume.
2. Open `index.html?laboratory` on the laptop and choose Create code.
3. Open `index.html?camera` on the phone. Use Standard quality first. Enter the three-digit test code within five minutes and choose Pair camera.
4. A short test code is easy to guess. Check the six verification digits on both devices. If they match, choose Share video on the phone. If they differ, disconnect.
5. On the laptop wait for a picture, then choose Start analysis and tapping. The existing detection methods, overlay, volume and frequency controls work on the laptop. Stop or × ends analysis. Disconnect ends sharing. Hiding either page also closes the link.

6. Look for **Live laptop tracking** on the phone. The phone displays the laptop's boxes and the strongest state in each third of the frame. Each box contributes to the third containing its centre. White means new, green means still, yellow means moving and red marks an approach warning. A red panel can also come from expanding features without a box. A dash means no current result for that zone. Keep using normal mobility aids. This is a seated test only.

After sharing is confirmed, a second direct WebRTC connection returns box geometry, colour states and the selected warning zone to the phone. Both connections use the same temporary browser identity for the pairing. The phone draws these results over its own preview. Detection and tapping run on the laptop. The phone polls every 150 ms and clears results after 600 ms, counting from the laptop analysis frame and allowing for the return trip. The preview can run ahead of the boxes. The app does not send laptop replays or files to the phone. If tracking is unavailable, check that both pages are current, pair again and start live analysis.

Pairing loads a pinned PeerJS library from jsDelivr and exchanges connection metadata through PeerJS Cloud. The camera track remains disabled for transmission until confirmation. The app uses a direct encrypted WebRTC video connection with no audio input or TURN relay. The receiving laptop can optionally record the video locally. If direct connection fails, try a shared Wi-Fi network without client isolation. Do not share pairing codes.

The dashboard reports available stream statistics, detection speed and an estimated preview delay when the browser supplies capture timestamps. Round-trip time measures a network exchange. Bluetooth and end-to-end tap delay remain unmeasured. The detector still resizes frames and attempts analysis every 150 milliseconds.

For a two-browser test, run `python test_pair.py URL hallway.webm` with Playwright Firefox and a public clip. Add `--frame-check portrait` or `--frame-check landscape` with Pillow installed to verify the four corners from phone preview through laptop replay. Add `--objects` to request object boxes. Inspect the printed detector name to identify fallback to motion mode.

### Recording and replay

1. In the [laptop lab](https://easyai.com.au/sightBYsound/index.html?laboratory&v=19), start phone analysis. Choose **Start recording** and then **Stop recording**. The raw received video excludes the overlay, microphone and taps. Recording stops at about three minutes, 96 MiB or the end of analysis, whichever comes first.
2. Choose **Save video** to keep a copy. The lab holds one clip in memory. Download before reloading or leaving the page. **Clear clip** releases it so another can be recorded or loaded.
3. Choose **Replay & analyse** or open a local video and replay it. This runs detection and schedules taps again using the current controls. You can pause, resume or stop. Disconnect the phone to end sharing if you no longer need it. A phone connection is optional for replay.
4. **Export diagnostic session** saves the latest analysis as a ZIP. Export before starting another analysis. It contains session settings, performance samples, tracked boxes and decisions, scheduled taps and errors in JSON. Look up `videoMs` to compare an event with the clip. Live recording times are approximate. Samples outside recording have a null clip time. Long runs retain the latest 2,400 frames, 2,400 taps, 600 performance samples and 200 errors.
5. Select **Include video in ZIP** before export to investigate missed or false taps. When replaying a clip recorded on this page, the ZIP also includes the original live logs in `original/`. The video must match the session and be at most 128 MiB. Imported files are included intact, even if they contain audio or location metadata. Only share footage you have permission to share. The app never uploads the ZIP or recording.

## Browser prototype

Run `python3 -m http.server 3000 --bind 127.0.0.1` from the checkout and open http://localhost:3000 on that computer. For a phone, serve index.html, app.js and motion.js over HTTPS with JavaScript MIME types for .js. Motion, tapping and edge tracking need no downloads beyond the three site files. Run `node --test test.mjs` for synthetic checks.

Stay seated. Hold the back camera about 45° below horizontal and aim at the floor ahead. The app assumes this orientation and does not measure tilt. Pair stereo headphones, disable mono mixing, start at low volume and test each direction. Move the simulated growth slider during a test. Stop ends playback and releases the camera. For camera testing, hold the phone steady facing a helper moving a familiar object such as a backpack toward the rear camera. Leave the page visible.

The default diagnostic display includes a fixed guide and a live decision reason. Open **Overlay key and decision log** to inspect the last 100 changes and requested taps, even after Stop. These local entries are cleared on reload. IDs follow nearby outlines and can change or swap. After starting the camera, choose **Full screen** to enlarge the preview. The app preserves the whole frame and uses the browser viewport when native full screen is unavailable. Select the top-right × to stop the camera and return to setup.

White boxes are new. Green means little change in the image, yellow means movement or a size change, and thick red boxes indicate growth in the selected warning zone. Camera movement can affect every colour. Red cannot confirm a collision. Run `python test_video.py URL path/to/video.mp4 --fullscreen` to check alignment during a recorded replay.

## Object boxes (default)

The browser downloads MediaPipe Tasks Vision from jsDelivr and EfficientDet Lite0 (int8) from Google on first use. Inference runs on the device. The tracker matches overlapping boxes of the same class across frames without showing or speaking names. The tracker flags growth when both dimensions increase and linear scale grows by at least 7% across multiple frames at 14% per second or faster. The box centre selects the channel. Gaps over 500 ms break the match. Orientation changes, zoom, occlusion and shifting detections can mimic approach. The model covers common objects and can miss walls, poles and other hazards.

For a browser check, download the [test photograph](https://raw.githubusercontent.com/pytorch/hub/master/images/dog.jpg) and run `python test_objects.py URL dog.jpg`. This exercises the actual model on still, enlarging and receding images and checks the overlay colours and stereo routing.

## Camera recovery

Build 13 requests 640 × 480 video at 15 fps and limits detector input to 480 pixels on the longer side. If object detection fails or repeatedly takes over 500 ms, the camera stays open in Motion and outlines mode. This mode uses a different detection method and can give different warnings.

Camera diagnostics keep up to 24 events on the device, including timestamps, browser information, capture resolution, startup stages and errors. No automatic upload, images or audio. Use Copy report to share the text or Clear report to delete it. An unfinished camera session selects Motion and outlines on the next load when storage is available.

## Motion and outlines (selectable)

The filter looks for repeated expansion. It suppresses some broad lighting changes, retreat and shared movement. A moving floor can create an expanding pattern across the image. If motion appears to radiate from above the frame, the detector switches to smooth regions growing against the floor. This approximation can miss textured hazards or misinterpret a different lens, tilt or uneven ground. There is no calibrated distance, path prediction or time to collision.

The browser matches textured patches between frames and measures local changes in spacing. The detector also matches high-contrast outlines that grow along both axes. It chooses one zone at a time, favouring comparable growth ahead, and plays stereo taps at the selected frequency (default 330 Hz). Growth rate is a proxy for approach. It cannot measure distance, recognise obstacles or establish that a path is clear. Camera motion, zoom and lighting changes can trigger false cues. Smooth, transparent, small, fast or stationary hazards can go undetected. Bluetooth can delay cues or route them elsewhere. Never use this experiment for navigation.

## Tapping and diagnostics

**Live tap setup** offers 300 Hz and 330 Hz (default). With the camera off, each choice plays three centre taps at maximum simulated growth. With the camera on, it changes the next detected tap without interrupting video or inserting preview sounds. The live counter records scheduled taps. It cannot verify Bluetooth delivery. Run `python test_live_tapping.py URL` in Chromium with Playwright to check synthetic video input and sample stereo output.

**Stronger sustained taps** starts on with app volume at 100%. Changing modes preserves your volume. Tap strength spans the upper fifth of the gain curve, while timing uses the full growth range. Sustained mode doubles the digital peak at equal volume and holds it between an 8 ms attack and a 15 ms release. At maximum volume the strongest per-channel peaks are 0.56 for side taps and 0.62 for centre taps. This does not predict physical vibration or a safe sound level. Sit down, pause other audio, lower phone volume and increase gradually. Stop at the first clear sensation or any discomfort. Avoid tightening the neckband.

In **Neck tapping lab**, expand **Engineering calibration** to compare 120 Hz with the default 330 Hz. Adjust frequency from 60 to 600 Hz, length from 40 to 125 ms, gap scale from 75 to 200 percent, and volume. Settings apply to both camera and test tapping until reset or reload. The built-in **Play test taps** button generates a six-second stereo PCM WAV in the page and plays it through the phone’s normal media output. It runs independently of camera permissions, app tap volume, the Web Audio output picker and the motion module. It stops any running camera or listening test. Start at low phone volume.

Compare the file with the generated Left and Right tests. If only the file works, check Audio diagnostics for Web Audio startup and output errors. If neither works, verify the system media route and site sound settings. The console prefix is `[Sight by Sound]`. The copyable on-page log retains 80 recent events in memory. It excludes device labels and identifiers. A playback event confirms browser activity only. It cannot verify what reaches the headphones.

Neck contact can produce weak or ambiguous sensations. Test seated at low volume and confirm both directions. The app controls audio and cannot measure tactile strength. Run `python test_calibration.py` with Playwright and Chromium installed for a local browser regression test.

At default settings a tap lasts about 105 ms. Side tapping ranges from 850 to 220 ms between starts. Forward tapping ranges from 580 to 160 ms with higher gain per ear at equal growth. A rapidly growing side target can outrank a moderate front target. The left and right meters show software gain relative to digital full scale, before device volume. The approach percentage is a growth score, not collision probability. Head-height hazards outside the camera view produce no warning. Lateral movement without visible expansion can be missed.

The optional depth view runs [Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small) locally in a worker using ONNX Runtime Web 1.22.0 and WebAssembly. It downloads approximately 26 MiB of quantized weights from Hugging Face plus runtime files from jsDelivr. The browser sends normal requests for these resources. Frames stay on the device. The model operates at reduced resolution (224 × 168) and the colours are scaled within each frame. Depth is visual only and can lag. Tapping stays independent of the model. Green marks show matched features and boxes indicate candidate outlines, which may span several objects or fragments of one object.

## Camera and headphone controls

Choose **Back camera** for the forward view, **Front camera** for a mirrored seated test or **Default camera / webcam** for computers. After granting access, the list can include individual cameras. Switching during a test releases the previous stream. Check the displayed camera name and orientation before interpreting the cues.

The headphone panel shows the browser's default output name when available. **Choose audio output** appears in browsers supporting both output selection and Web Audio routing. Otherwise use your device's Bluetooth and media output controls. The app never requests microphone access. Play **Left** and **Right** at low volume, then confirm only if both were correct. The confirmation records your listening test at that time. Browsers can miss Bluetooth disconnections, so repeat the test after any routing change.

## Optional PHP installer

1. Use a dedicated HTTPS folder with PHP 8.3, sessions, cURL, ZipArchive and outbound HTTPS to api.github.com and codeload.github.com. PHP needs write access to the site folder and permission to create a private directory one level above the document root.
2. Restrict access to yourself before uploading [loader.php](loader.php). The first visitor can claim the PIN. Upload just that file, open it over HTTPS, and set a unique 6–12 digit PIN. Keep the installer restricted to administrators.
3. Open index.html to test. The installer reads the public main branch and installs only motion.js, app.js and index.html. Sign out after use.
4. Reopen loader.php to compare files and choose Update. The loader itself must be updated manually. Before replacements, existing app files are backed up to a ZIP in the private sight-by-sound-* directory alongside the PIN hash. To roll back, restore those files manually from a trusted backup. Keep this directory private and preserve it when migrating hosts.

The PHP installer runs on your web host. GitHub Pages can serve the static app directly but cannot execute PHP.

## Public project record

[Read the JSON directly](https://raw.githubusercontent.com/efrgdgr0024345/sight-by-sound/main/project.json) or share that address with a chatbot that can retrieve public URLs. The record includes goals, project rules, lessons, test findings, technical notes and source links.

To publish the HTML version, upload [public.php](public.php) once alongside index.html on a PHP 8.3 host with cURL and outbound HTTPS to raw.githubusercontent.com. Open public.php for server-rendered HTML or public.php?format=json for JSON. No login, JavaScript or camera access is required. The existing installer does not manage this page. GitHub and browser caches may delay updates.

After changes to the rules, lessons or prototype documentation, run `python3 build_project.py`, review the public diff and commit project.json with the source changes. Run `python3 build_project.py --check` to check freshness. The generator includes the README sections before the installer instructions, the project rules and lessons before the replay instructions. Keep these sections public and free of private details.

## Website build number

For every change to index.html, app.js or motion.js, increment the shared build number in all three files, including the visible loading and error messages and the module and worker URLs. Run `node --test test.mjs` before release. The version indicator compares the loaded code with the live site's HTML on page display and when returning to the tab. It checks the deployed build independently of GitHub documentation commits. Reload latest requests a fresh page and ends any camera session.
