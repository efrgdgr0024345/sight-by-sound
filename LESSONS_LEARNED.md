# Lessons learned

**Rule 1 — Use a real video feed whenever possible.** Test camera and tapping changes with recorded footage through the camera input or a physical camera. Review the footage alongside tap times and directions. Include quiet scenes and people moving away. If video is unavailable, document the gap. Use synthetic shapes and enlarging photographs for additional controlled checks.

## Build 43 · Verify connections after combining and reopening areas

The reconstruction worker could return lines while the combined world and saved area readers returned only points. Count the links drawn in the viewer and reopen the saved map before calling a wireframe successful. Keep verified endpoints scoped to their original area. Never replace an unavailable connection with a nearest-neighbour guess. A late restart can create an empty area. Open an available populated area first, while keeping the empty area accessible.

In Chromium 156, the public Build 41 received real TUM RGB-D Freiburg 1 recordings through a 15 Hz browser camera at normal speed. Only colour was supplied. Across two XYZ runs it tracked 17 of 27 processed inputs and 15 tracked updates reached the viewer before playback ended. Across two Desk runs it tracked 0 of 25. The saved world contained no connections. On XYZ, 10 of 31 worker lines with both ends matched agreed with an independent edge check. The check required 8 of 11 samples within about 3 pixels of a similarly oriented image edge. The control with the camera held fixed and a person walking past tracked all 9 inputs.

The local Build 43 comparison saved 176 and 177 lines on XYZ. Only 23 and 10 respectively had two refined endpoints. Tracking succeeded on 22 of 52 processed inputs on XYZ and 1 of 57 on Desk. In a separate final XYZ check, 186 links and four closed outlines survived a reload. Those links formed 60 separate groups. The result is fragmented. Rendering a line is not evidence of an object boundary. These counts depend on the device, model timing and selected inputs. They do not measure handset drift. Test with a real phone, an independently measured object and held-out image views before relying on geometry. The display changes do not alter warning decisions.

## Build 42 · Check camera turns against the image

A turn in place can move a corner many pixels while the camera centre barely moves. A late overlay and unconfirmed texture dots can both look like points sliding onto the floor. Check the current image before showing a match, and freeze the map if the picture contradicts the reported turn. A stable dot on a floor tile can be a genuine match. It does not establish the outline of an object.

In Chromium 156, a held textured image on a 640 × 480 camera stream tracked a simulated 25° roll and a return to zero. With orientation switched off it recovered a portrait 90° turn, a return and 180° in the same area. The first portrait run failed to recover reliably. Filtering the image during resize preserved more corners. On this fixture the first portrait match rose from 18 to 43 in a controlled comparison of the two sampling settings. A slower device can still show gaps. The display rechecks fresh pixels between detector runs and drops stale marks.

Synthetic perspective tests panned and tilted through −14°, 8° and 18° with no added translation or triangulated views. Across the six turns, 335 matched points were projected back into the 160 × 120 images. The 95th percentile of the error against detected pixel locations ranged from 0.44 to 0.53 pixels per turn. These synthetic images use the same focal length as the mapper and exclude unmatched features. A 25° sensor turn against a frozen picture blocked the write and recovered in the original area on return. A paired browser simulation used a five-second clock offset and tested missing capture time, alignment and opt-out. These are controlled inputs. Real handheld drift, camera calibration, sensor latency, floor height and walking accuracy still need independent measurement.

Recorded-camera checks used public Intel Hallway and People clips, object mode and a 390 × 844 Chromium viewport. In two runs of Hallway from 0–12 seconds the person was visible by 3.5 seconds. Centre tap requests came at 5.26 and 8.70 seconds on one run and 7.94, 8.92 and 9.72 seconds on the repeat. Both missed the early approach. At 9.72 seconds only the edge of the person remained at the right and the centre was clear. Count that as a late centre warning. No requests were logged in the empty opening or either People run from 12–22 seconds as people walked away and across the view. A generated check exercised left, centre and right stereo output. Tap timing varied. These tests measured browser requests. Physical headphone delivery remains unverified. Warning logic is unchanged. Do not rely on this experiment for navigation.

## Build 41 · A line has to appear in the picture

A 33-second kitchen recording scored 4/5 on every structure sample. It stored up to 173 lines and 56 faces. 698 of the feature points were seen once, and only 7 corners returned from a second position. The lines were nearby dots, not edges of the fridge, the door or the table. Tracking was lost for 17 of the 25 samples, and the same mesh was copied while the phone moved.

Keep the corner. Add a line only when the current frame shows the same side darker along that line: at least four of seven samples, with contrast of 16 levels, and the two ends at least 4 pixels apart. A short gap may remain. A blank gap, or a line that only crosses an edge, comes out. A line that has already passed can stay while either end is out of view, and it is removed if both ends are visible and the picture no longer supports it. Do not store another copy of the mesh while tracking is lost. This is not a measurement, and it does not change a warning. The next useful recording is one object, held in view, with the phone moved slowly sideways.

## Build 40 · Live lines, and a link when recording stops

The live picture and the review player draw a line only when both ends are matched in that view. A face is filled only when every corner of that face is matched. Tracking loss clears the drawing. Boxes stay on the warning overlay. Stopping a signed-in recording uploads the clip and shows the link. The server copy stays until Delete recording is pressed. No recording was uploaded while adding this.

## Build 39 · A review link works once

Save & create link still stores the video, logs and structure trail. The first completed download of that link deletes the server copy. Opening the link is that download. An unused link still expires after seven days. A download that stops early leaves the file in place so it can be tried again. No recording was uploaded while adding this rule.

## Build 38 · A review package can be checked against the video

Save review ZIP now keeps a structure trail, at most one sample per second, with the clip time on each sample. The video and the decision logs stay in the same ZIP. `python3 review_session.py recording.zip review-out --frames` writes the tier timeline and pictures from that video. A single snapshot was not enough to tell whether a line sat on the object. The trail is still relative units, not a measurement, and it does not change a warning. Descriptors, GPS and the room plan stay out. No device recording was available while adding the trail.

## Build 37 · Structure sample in a shared review

A saved review can now include `geometry.json` beside the video and logs. The file is the dots, lines and structure score at the moment recording stops, or at the moment a diagnostic session is exported. It is one snapshot, not a mesh for every frame. Descriptors, GPS and room plans stay out. Old reviews without the file still open. Sharing the ZIP or the Admin link is a deliberate act. Nothing is sent to a reviewer automatically. The score is still not a measured object and it does not change a warning.

## Build 36 · Connected structure scores

Boundary points can now be joined. A corner alone scores 1. A verified line scores 2. A closed face, such as four sides of a rectangle, scores 3. A side shared by another face scores 4. A shell whose sides are all shared by two faces scores 5. The point map draws those lines and shows the number. A synthetic cube scored 5 with six faces. A flat rectangle scored 3 and was not treated as sealed. An open chain stayed at 2. These are software checks in relative units. They do not measure a real object, and they do not change warning taps. Shadows, print and repeated texture can still look like a boundary. Live video overlay of the same score is not in this build.

## Build 35 · Image points, object names and camera turns

Local Chromium tests used recorded footage and simulated sensors. With one TUM Freiburg 1 Desk frame held in a camera stream, the same map tracked a 25° roll, a return to zero, a 90° portrait switch, another return and a 180° inversion. Sensor access was off from the portrait turn onwards. The test checks roll, visible dots and camera dimensions. A different random texture still causes tracking loss. Reversing the original greyscale buffer now correctly tests inversion.

The TUM Freiburg 1 Room colour walk exposed a continuing failure. Only 3 of 61 mapping samples during 28 seconds of playback located the camera, most recently near 3.5 s. This excludes the stationary start and end frames. The saved area had 549 feature points, 29 refined by parallax, no named objects and no floor. Six views showed no coherent room. Image features remained visible during loss. There were no physical phone readings, calibrated distances or safety tests. A passing turn test does not imply reliable navigation.

Lite2 on its own still made mistakes on sampled footage and took longer than Lite0. Both sometimes guessed the same wrong category. Cross-checking cuts down names and can miss useful objects. Compare against annotated clips before claiming an accuracy improvement. A simulated phone link checked the rotation status, 2D marks, label transfer to room sightings and map recovery. Hardware timing and physical screen orientation remain unverified.

On the first eight seconds of Hallway the browser requested two centre taps at 6.24 and 7.72 seconds, still late for the approaching person. Retreat had no taps in eight seconds. A held dog photograph stayed quiet, growing versions triggered the expected left, centre and right requests, and a shrinking version stayed quiet. No headphone output was measured.

## A person can approach for several seconds before the first tap

The [live site](https://easyai.com.au/sightBYsound/index.html) running [a53e4fc](https://github.com/efrgdgr0024345/sight-by-sound/commit/a53e4fc) gave a late warning in both replays of a single person walking toward the camera. **Treat this as an unresolved miss for early warning.** A successful tap near the end of an approach gives little time to react.

| Recorded scene | What the video shows | What the app scheduled |
| --- | --- | --- |
| Hallway, 0–12 s | A person enters around 2 s, approaches near the centre and passes out of view around 9–10 s. | One centre tap at 8.88 s on the first run. On replay, two centre taps at 7.62 and 8.97 s. |
| Same hallway, 12–27 s | Empty corridor, then two people approaching together from around 18 s. | No taps in the empty interval. Seven taps from 21.93 to 24.77 s, switching between centre, right and left. |
| Overhead view, 12–22 s | Two people enter from the bottom and walk away. | No taps. At least one box appeared in 15 of 49 detector updates. Only one update showed multiple boxes. |

Times are approximate positions in the source videos. The first hallway run produced 179 detector updates, 66 with boxes and 29 with multiple boxes. The 12-second repeat produced 74 updates, 30 with boxes. The test counts boxes without identifying their contents. A quiet result can also mean a missed detection.

### What to check next

- Log the first visible box, its dimensions and each lost match. Determine whether the delay comes from detection gaps, matching or the growth threshold before changing sensitivity.
- Replay the same single-person approach several times. Compare the first useful warning with the time the person passes. Check that earlier warnings do not add taps during retreat.
- Review the rapid direction changes with two people. At 23.58 s the app tapped right and at 23.88 s it tapped left. The clip alone cannot establish which person posed the greater risk.
- Test a handheld phone tilted 45° down with a seated user and a helper. These fixed-camera clips do not establish performance during walking or physical delivery through Shokz headphones.

## A model failure can look like a camera crash

Blocking the detector library in Chromium closed the Build 12 stream. This reproduced one failure path. The original phone failure remains unconfirmed. Build 13 keeps the feed open in motion mode when the detector fails. Test this with `python test_camera_recovery.py URL`. In a local 12-second hallway replay with the model available, Build 13 processed 64 updates and scheduled its first centre tap at 6.89 seconds. Warning timing still needs work.

## A visible box does not guarantee a warning

A local Build 14 full-screen replay of the first 12 seconds of the hallway clip showed boxes in 27 of 66 updates and produced no taps. A separate controlled test with an enlarging photograph produced all three box colours and the expected stereo directions. A missed warning in real footage remains an unresolved issue.

## Pairing and analysis are separate tests

Two Firefox sessions exchanged a recorded hallway video directly and the receiver scheduled 330 Hz taps in motion mode. A local run requesting object boxes fell back to motion. Cloud Chromium connected to signalling but offered no direct network candidates. A short pairing code alone cannot prove that video will pass through a specific hotspot. Verify the picture, detector name and warning timings on the devices.

## Compare the clip with both sets of timings

In a local Build 17 test, paired Firefox browsers sent a hallway clip over WebRTC. The lab recorded the stream and analysed it again after disconnecting. In one run the original and replay logged 71 and 63 frames and scheduled three and four taps respectively. Different sampling and video encoding can affect the result. Check the original logs when investigating a reported warning.

A cold first inference took 1,014 ms in Chromium. Replay now warms up the object detector before starting playback. In a repeat of the 12-second hallway clip, 31 of 75 analysed frames contained boxes. The first of four centre taps was at 6.31 s, several seconds after the person appeared. In the ten-second retreat clip, nine of 64 frames had boxes and there were no taps. These are individual runs. Early warning remains unresolved.

The logs alone can reveal slow analysis or a tap issued in the wrong zone for a tracked box. To judge an untracked obstacle or an unnecessary warning, compare the video with tracking and tapping times. Use the optional video ZIP only when the footage can be shared safely.

## Check framing separately from video resolution

Build 17 stretched a 432 × 768 portrait replay into a 506 × 307 panel at a 1024 × 720 laptop viewport. Build 18 fits it at 243 × 432 and keeps the overlay and direction zones aligned. Empty space around a portrait frame is expected. In a local paired Firefox test the incoming stream was reduced to 270 × 480. Coloured markers at all four corners remained visible in both previews, analysis and replay. This test checks framing in the browser. A physical phone camera can crop before sharing.

## The phone preview needs a separate check for tracking

Build 18 sent video in one direction only. Build 19 sends the laptop's results back to the phone. A local Firefox test with recorded hallway footage produced new, still, moving and approach states on the phone. Interrupting tracking requests cleared the coloured panels and canvas while the camera kept running. Resuming the requests restored tracking. The laptop replay did not put recorded warnings over the live phone image. The overlay may lag during a fast approach, so compare the original laptop tracking timestamps with recorded footage for diagnosis.

## Inspect quiet intervals as well as tap times

A local Build 20 paired hallway test captured a person already in view at 4.0 s while motion mode reported no consistent approach. The first centre tap was scheduled at 7.796 s from expanding feature spacing. The only tracked outline at that time was on the right. A fresh run on the same video scheduled its first tap at 7.809 s. A close match in tap timing does not establish adequate warning time. Review the video before the first warning.

The historical viewer also opened a Build 19 ZIP containing both original and replay data. It selected the original centre tap at 7.686 s. Archive the original data before changing settings or code. Use the review script to compare reruns against the original, including sections with no taps.

## Confirm recording on the receiving laptop

Build 21 uses laptop acknowledgements for phone recording controls. In a paired Firefox test with recorded hallway footage the phone started and stopped recording with its own MediaRecorder disabled. A second test started on one device and stopped on the other in both directions. Disconnecting the phone while recording left a playable clip and tracking log on the laptop. A stalled control link can leave a recording running on the laptop, so the phone disables both buttons and marks the status unknown until a fresh reply arrives. The laptop is the place to check and save the review ZIP.

## Review the situation before a marker

In a paired hallway test, a phone click and a laptop click created separate markers at 4.247 and 7.216 seconds. Both decisions were quiet. The second cited growth awaiting confirmation. The first tap came at 8.746 seconds. These were deliberate test clicks, not real impacts. Review the lead-up and the visible scene before attributing a cause.

## A detector score cannot establish ownership or position

The detector assigned a cat label with a score of 0.84 to a still photograph of a white dog. The fixed-view projection test verified geometry and local storage using a controlled image. It did not measure physical accuracy. Keep candidate sightings distinct from confirmed placements, preserve corrections and avoid inferring that a named item has moved based solely on similar detector labels. Check a measured plan with `python test_map.py URL path/to/public-object.jpg` using a visible, detectable non-person subject.

## Test shared recordings from a separate browser

A signed-in admin session can hide broken sharing permissions. In a local Build 23 test, a signed-out mobile-sized browser opened a recorded hallway clip, reconstructed the overlay and stepped to the original scheduled tap. The review tool retrieved the same video bytes and matching tracking, tapping, performance, error and impact entries. Replacing and revoking links each blocked the previous URL. A recipient who already downloaded the video can still keep it.

## Build 25 handheld coordinates and camera regression

Local Chromium 156 replayed both public Intel clips through the camera input. In the 27-second hallway run (181 detector updates), centre taps arrived at 7.76 and 8.78 s for the first approach. The early warning miss persists. The empty interval was quiet. For the pair, eight taps from 21.26 to 24.86 s switched between centre, right and left. The overhead retreat from 12 to 22 s produced no taps in 67 updates. No false taps were observed during those empty and retreat intervals.

These clips have no synchronised phone poses or metric depth. The point page runs separately from warning taps. Synthetic camera poses and depth returns exercised handheld projection, tracking loss, sparse hits, session reset and persistence. Physical accuracy, heading changes during walking, outdoor range and drift remain unverified. Use seated, supervised tests first.

## Build 26 laptop estimates

The public [scikit-image coffee photograph](https://github.com/scikit-image/scikit-image/blob/v0.22.0/skimage/data/coffee.png) produced a cropped dining table (0.61) and cup (0.48). Dropping every score below 0.50 hid the cup. The lab now marks this label tentative. It supplied no table scale because of the low score and missing edges. A two-plane synthetic translation test changed existing point coordinates, while repeated stationary views did not earn parallax credit. These are software checks, not evidence of physical accuracy.

A 61-second local reanalysis of the Intel hallway video accepted 161 of 173 sampled mapping frames in one run. A simulated paired stream with a stationary photograph recovered the same view after pause and resume. Neither test measured a walking phone trajectory. The separate warning regression on Chromium 156 scheduled centre taps at 6.27, 7.79 and 8.85 s in the first approach. The empty interval was quiet. Seven taps from 22.05 to 24.88 s switched between centre, right and left for the pair. The 12–22 s retreat clip produced no taps. The late first warning remains unresolved. A mapping match says nothing about a safe route.

## Build 27 video trials and measurement

Five public clips ran through the laptop lab in Chromium 156 with object detection and relative depth. The instrumented runs replayed the same Build 26 observations through Build 27. Every sample kept the same tracking state, match count and acceptance count. The first image counts as accepted. Reanalysis is asynchronous, so independent runs sample different images. These figures describe one captured set.

- [TUM RGB-D Freiburg 1](https://cvg.cit.tum.de/data/datasets/rgbd-dataset/download) colour videos were transcoded to H.264. XYZ accepted 46/67 samples, with 78 features updated by parallax still present at the end. Six TV IDs accumulated. Object counts and persistent identity are unreliable.
- Desk accepted 1/47 and the first 28 seconds of room accepted 2/71. The room estimate last updated around 3.16 s. In an earlier run both tracked only their first frame. The displayed clouds stayed frozen through most of the motion.
- A separate Build 27 desk replay stretched fivefold accepted 94/253. More overlap helped, but 159 sampled images still failed. Collecting a denser stream of tracked poses and synchronised sensor data is a priority.
- Intel fixed-camera controls accepted 56/61 samples in the first 27 s of the hallway and 22/22 in the 12–22 s retreat excerpt. No features earned parallax credit at the end. Peak false displacement was 0.0335 and 0.0038 scene units respectively. Static success does not validate handheld performance.

The TUM motion-capture data was reserved for evaluation. Matching timestamped RGB frames to the AVI and interpolating times gave approximate reference poses. After fitting one global scale, rotation and translation to accepted positions on the same run, camera position RMS differences were about 5 cm for XYZ and 26 cm for slow desk. These optimistic figures exclude all lost samples and include clock uncertainty. They do not estimate object or distance accuracy. A trial displacement filter raised XYZ acceptance to 64/67 while RMS difference rose to 13 cm on that different accepted set. It was left out.

Separate camera replay on Chromium 156 scheduled centre taps at 6.39, 7.75 and 8.80 s on approach. The empty interval was quiet. Six requests from 22.08 to 24.70 s included centre, right and left for the approaching pair. No taps occurred in the 12–22 s retreat excerpt. The first warning remains late. No headphones or walking user were tested.

Simulated WebXR depth and surface measurements returned 1.25 m and 0.75 m. A synthetic two-endpoint file supplied a 1.30 m check. The native iPhone source and Xcode project received structural checks only. Physical distance, phone tracking, spoken feedback and navigation remain unverified.

## Build 28 automatic live mapping and taps

Chromium 156 used the recorded hallway clip through the camera path with automatic mapping enabled. Across 27 seconds the detector processed 180 updates. Centre taps began at 6.39, 7.74 and 8.77 seconds. The empty interval stayed quiet. Seven more requests from 21.24 to 24.67 seconds included centre, right and left. The second group began earlier than in Build 27. The 12–22 second retreat excerpt produced no taps in 67 updates. All requests used 300 Hz. The late first warning, changing direction for the pair and lack of precise collision ground truth remain limitations. No additional false tap was apparent in the quiet or retreat intervals. The synthetic stereo test sampled the intended output channels at full app volume. These tests cannot establish physical delivery, headphone latency or safety.

Two Firefox contexts sent a public WebM fixture over direct WebRTC with a virtual audio sink. Confirming sharing started analysis without the laptop start button. The run logged two 300 Hz requests and 91 tracking updates. Stopping and disconnecting, mixed phone and laptop recording controls, replay and export passed. The fixed-image reconnect test resumed a saved area. One Chromium XYZ run reopened 2,688 and 181 points in two separate areas. Counts include speculative and possibly duplicated visual features. They do not establish coverage or accuracy.

Run `python3 test_live_map.py URL clip.mp4` on a public video and `python3 test_map.py URL scene.jpg --map-feed` on a textured public image. Both take an optional `--model path/to/depth.onnx`. The first exercises early and late viewers, hiding tabs, stop and restart. The second simulates a confirmed peer for deterministic recognition and verifies that the room plan stays out of review ZIPs. A structure sample may be included separately. Real phone sensor alignment and blind-user testing remain outstanding.

## Build 29 phone pairing

Both live Build 28 pages delivered the expected JavaScript. Firefox paired successfully. A WebKit phone viewport with a simulated rear camera reached the six-digit check, while a separate canvas-only WebKit run failed to establish a direct ICE path. The cause on the reported handset remains unknown. The previous 25-second service timeout also ran during the camera permission prompt. Build 29 separates those stages, serves the verified library locally and adds optional Cloudflare STUN address discovery. Direct-only video still requires a working network route.

The WebKit simulated rear camera and a Firefox laptop reached live tracking on the development build. A separate canvas-only WebKit feed without real camera capture still timed out on this network. Two Firefox sessions using the public hallway clip recorded 90 tracking updates and two 300 Hz requests. Recording controls, marker export, disconnect and replay passed. These are transport checks. The detector and tapping logic are unchanged. Physical iPhone, Android, hotspot and audio delivery checks remain outstanding.

## Build 30 connection diagnostics

The first WebKit phone simulation with the new diagnostics displayed a preview timeout. The private timeline showed granted permission, a live rear track at 640 × 480 and a stalled preview with zero video width. With the additional status controls, the preview top was 673.5 px on a 664 px viewport. Collapsing the setup text and exposing the camera before playback moved it to 369.5 px. The same WebKit viewport then played 640 px video with logging on and off. A WebKit simulated camera and Firefox lab reached live tracking with logging enabled. Physical iPhone behaviour remains unverified.

A separate canvas-only WebKit test failed direct connectivity after signalling. Both private reports were saved and linked. The lab reported two local routes and zero remote routes at the last check. In a successful run a STUN error coexisted with a working route. Diagnose the whole sequence. These controlled runs cannot identify the cause on another network.

Two Firefox sessions using the public hallway WebM recorded 91 tracking updates and three 300 Hz requests. The transport, marker, replay, disconnect and mixed recording tests passed. The warning algorithm is unchanged. Chromium and a local PHP server verified opting out, denial before connection, retry after a blocked upload, administrator access, selection, export and deletion. Loader v5 required a separate selection to update reviews.php for server logging. Loader v6 installs it with the browser changes.

## Build 31 point map continuity

Replaying previously sampled public video through the live mapper accepted 56/61 hallway, 22/22 retreat and 46/67 XYZ observations without changing areas. Rapid changes of viewpoint still caused gaps. Room accepted 7/71 across two areas and desk 5/47 across three. Slowing desk fivefold yielded 209/253 across five areas. Counts include each new origin and do not establish a continuous trajectory or position accuracy.

A desk sometimes passed the geometric floor test. Rejecting planes close to recently detected desktop objects removed these candidates on the desk and XYZ fixtures. The retreat clip retained a possible floor in 7/22 samples. Neither the floor nor the spacing has been validated against physical distances. A blank grid or missing point never indicates a clear route.

## Build 32 world map joins

Seven independent observations from the public hallway, retreat and XYZ recordings produced four visual joins. The three unrelated scenes remained separate in the overview. A synthetic bridge connected two previously unaligned regions after another observation arrived. Reopening the viewer preserved the links and original geometry. Brief fast desk samples lacked enough consistent matches. These checks demonstrate association, not real-world positioning accuracy.

A paired Firefox test used a recorded hallway feed and a simulated location. The watch began after confirmation and stopped when disabled. The laptop saved the fix locally. The exported diagnostic session excluded the location. Actual phone GPS, compass and indoor accuracy remain unverified.

## Reproduce the test

The [replay script](test_video.py) uses Chromium and Python Playwright. It holds the opening frame during model loading, then plays the selected segment at normal speed through a canvas camera stream. The deployed detector and tapping code run unchanged. The script observes the overlay statistics and Web Audio starts. It does not measure Bluetooth latency. Use public footage on a trusted page only.

The clips come from [Intel's sample videos](https://github.com/intel-iot-devkit/sample-videos). Both are 768 × 432 at 12 fps. The recorded runs used Chromium 156.0.8078.79. Timing and counts may vary.

```sh
base=https://raw.githubusercontent.com/intel-iot-devkit/sample-videos/master
curl -fL "$base/face-demographics-walking.mp4" -o /tmp/walk.mp4
curl -fL "$base/people-detection.mp4" -o /tmp/people.mp4
url=https://easyai.com.au/sightBYsound/index.html
python test_video.py "$url" /tmp/walk.mp4 --seconds 27
python test_video.py "$url" /tmp/walk.mp4 --seconds 12
python test_video.py "$url" /tmp/people.mp4 --start 12 --seconds 10
```

Each tap entry contains the clip time in seconds, stereo pan (−1 left, 0 both, 1 right) and frequency in Hz. A successful script exit means the replay completed. Judge warning quality by reviewing the timestamps against the recording.

## Build 33 sensor status

Compass and tilt can be checked even while location is missing. Keep numeric changes out of the live announcement so turning a phone does not cause continuous speech. A browser can confirm readings or permission errors. It cannot identify a powered-off physical sensor from silence.

A Firefox pair used a recorded hallway clip and simulated location and orientation. Both screens detected the near-vertical lens and opt-out. Exported session logs contained neither coordinates nor sensor status. Chromium tested permission denial, retry, stale and coarse location, relative tilt without heading, unsupported APIs and stop. The 360 px test exposed long camera labels overflowing the screen. Wrap them. The existing synthetic left, centre and right tapping checks passed at 300 Hz. No approach thresholds changed. Physical phone sensor accuracy and VoiceOver and TalkBack behaviour remain unverified.

## Build 34 · Thin point clouds and world controls

A camera view can look flat edge-on. The old fallback also assigned every missing depth a value of one. Matching the same image after the depth model became available could leave those points on the original plane. Live world mapping now keeps unsupported positions in the tracker and revises matched seeds when depth arrives. Old features which are never matched again can still stay flat.

Tests used a public TUM XYZ frame with the first two depth fields withheld, followed by eight observations of that same image with relative depth. The 10th to 90th percentile forward-depth span of features changed from 0.000 u in the previous implementation to 0.966 u. This measures spread, not accuracy. Hallway and Retreat clips also exercised changing views. In a separate browser run the first model request was deliberately blocked. The viewer showed the camera alone, then recovered automatically with 221 displayed points including the camera. Measurements against a real room and independent camera motion remain outstanding.

The recorded Retreat feed exercised automatic restart on reset and confirmed deletion while the camera stayed active. An older writer could not restore deleted data in the updated build. Update all tabs before use. Camera analysis and the warning algorithm are unchanged.
