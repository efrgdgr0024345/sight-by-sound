# Laptop reconstruction · estimated scenes

The lab starts from pixels. The first image defines the origin. No corner, floor plan, known room or fixed mount is required. With one ordinary camera, several differently sized scenes can produce the same image. The map therefore uses **relative scene units (u)**. It can improve with new perspectives and can also drift or make a bad match.

## Data flow

1. [Studio](../app.js) passes the aligned detector input canvas and boxes to [lab-map.js](../lab-map.js). Photos use the fast detector. Motion mode supplies pixels without category labels. Live label checks run separately from the warning algorithm.
2. The lab adapter submits at most one frame per 150 ms live or 220 ms on replay, with one frame in flight. For 700 ms after a live depth result, it tracks pose and parallax between depth samples. It obtains a relative depth field for those same pixels from the existing [depth worker](../motion.js). Live matching starts while the model loads. On model failure the adapter retries after 30 seconds. A photo or replay can still show a provisional plane when model depth is unavailable.
3. [reconstruction.js](../reconstruction.js) owns feature matching, pose estimation, depth refinement and object hypotheses. Run it as a module worker or import createReconstruction in Node. Instantiate once per map.
4. The adapter sends snapshots to its own [viewer](../point-map.html) iframe. The receiver checks parent and origin. [readEstimate](../point-map.js) validates display fields. The viewer uses separate units, shows a pink camera and its forward direction, renders objects in amber and brightens features with multiple useful views. Opening an estimate file is read-only.

## Detector to mapper · sbs.observations/1

Pass one structured-clone object per frame. Each frame is self-contained. Transport adapters in other repositories must reconstruct the typed arrays before calling the module. Use these fields.

| Field | Type | Convention |
|---|---|---|
| schema | string | sbs.observations/1 |
| source | string | live, replay or photo. Never mix sources within an instance |
| seq, time | positive integers | Strictly increasing sequence per run and Unix milliseconds when the laptop sampled it. Replay uses processing time |
| ratio | number | Unstretched source width divided by height, 0.2 to 5. Persistent live frames may change aspect. Other sessions require a restart above a 2.5% change |
| rgba | Uint8ClampedArray | 160 × 120 full-frame RGBA, top left first, 76,800 bytes. Same orientation and crop as boxes |
| depth | optional Float32Array | 160 × 120 finite relative inverse-depth scores from this frame. Larger means nearer. No metric meaning |
| skipDepth | optional boolean | Internal live scheduling flag. A deliberately skipped sample preserves earlier floor evidence without adding a vote. Missing or unusable model output clears that evidence. |
| attitude | optional array | Fresh [rear camera angles](WORLD_LAYOUT.md#live-sensor-status) in degrees and reference flag. Invalid arrays are rejected |
| boxes | array | Up to 24 entries. Each has label, score, x, y, w and h. Centre and extents are fractions of image width and height. Origin top left. Score and centre in [0,1]. Extents positive and at most 1.5. Optional tentative=true allows masking without creating a named point |

For a smoke test with no browser, run this from the root. The empty image has no textured landmarks. The box alone produces a provisional object.

```sh
node --input-type=module <<'JS'
import {createReconstruction,frameSchema} from './reconstruction.js'
const update=createReconstruction()
const estimate=update({schema:frameSchema,source:'photo',seq:1,time:Date.now(),
  ratio:4/3,rgba:new Uint8ClampedArray(160*120*4),
  boxes:[{label:'cup',score:.8,x:.5,y:.5,w:.1,h:.12}]})
console.log(estimate.points)
JS
```

## Mapper to viewer · sbs.estimate/1

The snapshot contains schema, source, seq, time, accepted frame count, matched feature count, depth availability, state, pose, direction, points and hints. State is initial, tracking or lost. On loss the last geometry stays visible and pose and direction are null. The camera marker disappears. Live storage waits for at least 16 textured landmarks before starting an area. An isolated replay frame with fewer than ten landmarks can be replaced.

The native pose maps local map coordinates to the current camera as `R * point + t`. R is a row-major 3 × 3 rotation, t a three-component translation. Native axes are right, down, forward. For display, transform (X,Y,Z) to (x,y,height) = (X,−Z,−Y). Height is relative to the first camera centre. New areas can use gravity for vertical. Existing areas retain their axes. No floor height or scale is calibrated. The camera point is the transformed optical centre and direction the transformed forward vector.

Every displayed point carries source (feature, object or camera), id, name, x, y, height, time and views. Identify it by source and id within this instance. Views counts accepted geometric updates including the initial guess. It is not a probability. Objects add score, visible, clipped and the estimated apparent width and size (image height) in u, nullable. The camera point uses id 0. Previously visible items can move off screen. A familiar label does not confirm identity. The tracker keeps up to 96 object candidates, 720 active landmarks, 120 outline samples and 160 retired junctions for recovery. The oldest weak features are pruned. Old frames, appearance patches and pose history are excluded from downloads.

A snapshot can be reopened in Point map for inspection. It cannot initialise a measured room or restore a tracking session. Stop mapping releases the workers and retains saved areas. Photo and replay estimates are temporary unless downloaded.

## Connected structure · Build 36

An estimate may add optional `edges` and `structure`. `edges` is an array of `{a, b, tier}` joining feature point ids, with `a < b`. `structure` is `{tier, faces, sealed}`. A feature, and a nearby object estimate, may carry `structure` from 1 to 5:

| Score | Meaning |
|---|---|
| 1 | Corner with no verified connection |
| 2 | Point on a verified line |
| 3 | Point on a closed face, such as four connected sides |
| 4 | Side shared with another face |
| 5 | Face set joined into a sealed shell |

Lines are nearest boundary neighbours that also sit on contrast in the current picture. A face is a planar triangle or quad of those confirmed lines. Seven samples are taken along the line, and at least four must show the same side darker by 16 grey levels. A line shorter than 4 pixels is rejected. A previously confirmed line can remain while one end is outside the picture. Seeing both ends without that contrast removes it. A lost camera adds no new trail sample. The score uses relative units, never changes tapping, and is not a detector confidence. A sealed score is still not a measured object or a free-space claim.

## Sharing a structure sample · Build 37

The sample is one `sbs.estimate/1` object named `geometry.json`. It is the dots, lines and scores held by the laptop at save time. It is not a frame-by-frame mesh and it is not a measurement.

| Action | What is included |
|---|---|
| Save review ZIP, or Save to Admin | The finished recording plus `geometry.json` when the estimate had points at stop |
| Export diagnostic session | The current logs plus `geometry.json` when mapping still has points |
| Download estimate | The same sample alone, as `sbs-estimate.json` |

Open `geometry.json` in Point map, or send the review ZIP or the Admin link. Nothing is uploaded to a model by itself. A reviewer still has to receive the file.

The sample keeps display points, edges, the structure summary, an optional floor and the camera direction. It drops matching descriptors, image patches, GPS, room plans and the saved world database. A review without the file still opens. The score remains a relative-unit inspection aid. It does not change a warning and it does not prove that a physical object was sealed.

## Review package · Build 38

`geometry.json` may instead be `sbs.review-geometry/1`. `final` is the estimate at save time. `samples` holds up to 90 earlier estimates, at most one per second. Each sample has `videoMs` and `elapsedMs` so it can be compared with the video and the tracking log. A sample can include the camera pose, image ratio and matched point ids. Those fields project the dots back onto the picture. They are not descriptors.

`python3 review_session.py recording.zip review-out --frames` writes `review.json`. Its `structure.timeline` lists the tier, face count, edge count and named object scores at each sample. The frames are pictures from the same video. A code change should cite a repeated mismatch between those frames and the trail. Opening the package in Point map shows `final` only. An older file that is a plain `sbs.estimate/1` object still opens.

## Boundaries and relative floor spacing · Build 31

The optional feature field kind is edge or corner. For example, a point can carry `{"source":"feature","kind":"corner","name":"Corner","id":32,"views":2,"time":1700000000000,"x":0.1,"y":-1,"height":-0.2}`. Sixteen short rays test contrast on either side of the boundary. Two non-collinear arms indicate a possible corner. Extra outline samples in low-texture tiles have no descriptor and cannot vote for pose. Retired junctions seen more than once can help recover a lost view with at least 16 geometric matches. Texture, reflections and shadows can resemble object boundaries.

An optional scene field such as `"floor":{"normal":[0,0,-1],"offset":0.5,"views":4}` describes a candidate plane in display coordinates. The normal is a finite unit vector pointing down, offset is the signed plane constant in u and views counts consistent accepted frames, including stationary repeats. The reader requires at least three. For a point P, signed height is offset minus the dot product of normal and P. Project P and the camera centre onto the plane along the normal. Their separation gives relative spacing, independent of height. A missing camera suppresses spacing. Missing or null floor leaves the first-camera grid. Readers reject malformed plane or boundary data and accept earlier snapshots without either field.

The worker samples relative inverse depth across the lower image outside detected boxes. It tests plane hypotheses for slope, breadth and at least 55% support, then refits the inliers and transforms the normal into the area frame. Recent desktop objects close to the proposed surface veto the fit. Agreement needs similar tilt and camera height in the same frame. Flat fallback depth cannot generate a floor. Lack of supporting depth removes the estimate. Without gravity and absolute scale, a tabletop, ramp or stairs may be mistaken for a floor. The grid is an extrapolation, never evidence of walkable space. This estimate cannot calibrate rooms or change warning taps.

## Live viewing and storage · Build 28

The analysis browser calls feed for an active camera or verified shared preview. Confirmed sharing unlocks automatic analysis on the laptop. If tapping is stopped, the confirmed preview can keep supplying frames. Only one source supplies each live tracker. Replay is isolated. Hiding the sender or hiding the analysis page without a visible viewer stops the link. Browser background throttling can slow updates.

[live-map.js](../live-map.js) uses BroadcastChannel under sbs.live/1, scoped by origin and site directory. A viewer sends find, the producer announces available with a random ID, and a per-producer channel accepts watch and leave messages with a watcher ID. A feed fragment pins the viewer. A request returns the current state. Map messages contain run, sent time in milliseconds, state and an optional sbs.estimate/1 scene. Loading starts a run. Frame carries geometry, optionally with a local area ID. Paused, resuming, ended and stale suppress the camera. Visible viewers renew every second. A 3.5 second timeout drops stale presence. There are no frames, audio, credentials or matching descriptors in viewer messages.

[world-store.js](../world-store.js) keeps areas, points and anchors in a site-directory-specific sbs.world/1 IndexedDB database. Each accepted live frame updates geometry by area, source and stable ID. Retiring a feature from the active tracker leaves its point stored. One transaction saves metadata, changed points and the latest bounded matching checkpoint. The checkpoint contains sensitive normalised 7 × 7 descriptors, landmark rays, object hypotheses, poses and counters. No raw frames are stored. Only the private worker adapter handles checkpoint data. No automatic upload, recording inclusion or use in warnings. Storage failure or concurrent revision conflict leaves the last saved data intact and reports temporary updates.

At startup, after an aspect change above 2.5% or after ten consecutive lost samples, try up to four recent compatible areas. A unique geometric fit with at least 16 inliers can resume an area. Repeated textures can still cause false matches. Without sufficient support, keep earlier areas separate. After tracking loss, keep the current geometry while looking for a known area. Before opening an unrelated area after loss, require a second view with 16 matches to the tentative one. The tentative frame is never saved. A persistent area ID or temporary segment ID scopes the two viewers. Both keep a bounded sample of up to 4,096 older points plus the active set, preserve the viewing angle through reconnection and replace the displayed coordinate frame only on an area change. Stored points are paged separately. Area and segment IDs are excluded from downloads. The [world layout](WORLD_LAYOUT.md) reads older geometry across pages. It can align visual regions, show approximate GPS pins and turn the top view towards north. No absolute metric coordinate frame is inferred.

## Depth recovery · Build 34

When live depth is missing or has too little contrast, the initial unit-depth seed stays in the private matching checkpoint as `pending`. Live geometry and registration exclude pending features. A successful triangulation replaces the seed directly. If model depth arrives first, reproject a matched patch at its estimated depth and reset its reference ray. Estimate relative scale from resolved matches when possible. This correction keeps the same point ID. Never shift already triangulated landmarks onto a new model surface. A plain edge has no unique match along its length and waits for a depth field. A detected object can use support from resolved landmarks.

On a recognised older checkpoint, reconsider single-view features near the unit-depth fallback. Only revisited matches can be corrected. Retired points and old observations without usable correspondences can stay flat. The optional live scene fields `pending` (unresolved count) and `depthState` (loading, unavailable or weak) inform the viewer. The depth flag records whether the current frame supplied a usable relative depth field. A value of true establishes neither scale nor physical accuracy.

The viewer samples at most 256 feature positions and tests up to 36 planes. A warning appears if at least 85% of the sample lies within 5% of a representative span of one plane. This heuristic is independent of viewer angle, excludes object labels and camera positions, and changes no coordinates. A real wall can trigger it.

## Live camera · Build 35

The first detector supplies raw tracks and diagnostic labels. A live name requires at least two successive scores of 0.52 or more and an overlapping Lite2 detection of the same category scoring at least 0.5. Both detector agreement and transfer to the current track require intersection over union above 0.45. The optional classic worker accepts one ImageBitmap at a time, closes it, and returns box centres and extents in 160 × 120 image units. The host checks the same track ID, resets on an aspect change and discards support after 850 ms. Failed verification leaves the box unnamed. If the worker is unavailable, three successive observations and a current score of 0.7 or more permit a tentative name. Detector scores are model outputs, not probabilities of physical identity.

**Build 42** uses [frame timing](WORLD_LAYOUT.md#live-sensor-status) before matching. Live aspect changes preserve the mapper and adjust both focal scales. Given compatible readings on successive accepted frames, use the rear-camera Z-X-Y rotation corrected for screen angle. Rotate the camera basis and translation together to preserve the optical centre. Use the predicted perspective change to compare patches in the earlier view. Require at least ten inliers, at least 52% of proposed correspondences and coverage of three image quadrants. A small residual keeps the centre fixed. Larger motion needs visual support. The fallback still tests ordinary matches, pans, rolls, quarter turns and older keyframes.

A fit more than 6° from the predicted turn freezes the map. A conflicting frame cannot save points or start a replacement area. New live areas with suitable first-frame orientation use gravity for vertical and retain a local yaw. Nearly vertical views keep the original camera axes. A levelled area rejects a pose tilted over 10° from gravity and rejects candidate floors whose normal differs from vertical by over 18°. Checkpoints store the levelled flag and ordinary geometry. Raw sensor samples stay transient. These tolerances are engineering choices that still need handheld testing.

The live overlay extracts features again from each current detector image. Private worker output `pixelMatches` contains resolved image coordinates, descriptors and point IDs. Only matches under 950 ms old with the same aspect can suggest an ID. Between updates, use compatible orientation readings to predict a search location through turns of up to 18°. A fresh patch must agree within two grid pixels of the prediction at correlation above 0.9. The screen clears existing marks on a further turn over 3°. A live line requires two matched endpoints and current contrast along the segment. Every side of a filled loop must pass. Candidate dots are opt-in. Delayed worker coordinates are drawn only on their matching processed snapshot. Live marks expire within 200 ms of sampling the picture and clear on loss, pause or stop. When the detector runs slowly, a video frame callback can recheck the current picture against the last matches. It uses recent moving-object masks for at most 500 ms and never writes to the map or warning loop. The lab strips private matches before storage, broadcast or export. Review samples use the clock of the submitted frame.

The verified tracking-v1 reply may carry `dots`, at most 300 integer triples [x,y,type] in the current 160 × 120 display grid. For example `[[80,60,1]]` marks a corner. Types 0, 1 and 2 indicate ordinary features, corners and edges. Add 3 for a recent match. Only send 2D marks. The optional `dotAge` gives milliseconds since estimated capture at reply time. Without capture time or on a delay of 200 ms or more, the lab omits the dots. The phone adds its full round trip as a conservative delay bound. It skips dots with missing timing, age of 200 ms or more, invalid coordinates or a different aspect. Boxes and warnings retain the separate 600 ms deadline. The field is optional in both directions.

## Frame overlay

Build 27 adds optional ratio (the image width divided by height) and matchedIds (an array of existing feature IDs matched in this sample) to sbs.estimate/1. The ordinary point viewer ignores them. Call projections(scene) on a trusted mapper result to get normalised top-left x and y, id, optional object label and refined flag. With no pose, loss of tracking or missing projection metadata it returns an empty list. It only includes matched features and current object hypotheses in front of the camera and inside the image. Do not project old files onto new scenes. The same approximate focal length is used in both directions, so visual overlap cannot independently establish position accuracy.

`overlayModel(scene)` uses that same rule for the processed snapshot and review playback. It returns the projected points, the lines whose two ends are both in this view, and the faces whose corners are all in this view. A lost camera returns no lines and no faces. The drawing does not change tapping.

The lab keeps a single in-flight copy of the detector image. It draws the matching sequence on its own processed preview. Orange and blue identify matched corner and edge candidates. White and green show other matched and triangulated features respectively. Amber identifies a current object guess. Live marks expire one second after local mapping submission. The displayed processing time excludes capture, transport and detection. Pause, stop, expiry and the end of replay clear the preview. A photo remains for inspection up to Clear or replacement. A lost observation displays the analysed image without marks. No image enters the estimate JSON, room history, peer connection or review archive through this adapter.

## What the estimates mean

- The first pass uses an approximate pinhole focal length of 0.8 times the longer image side and a bounded relative shape from the depth model. The initial translation and orientation are arbitrary. Zoom, stabilisation, lens distortion and unknown camera calibration can all bias the result.
- A textured patch descriptor is matched against projected landmarks. Detected people and several other moving categories are masked. A robust six-parameter reprojection fit needs at least ten inliers across three image quadrants and at least 52% agreement. On failure the worker tries earlier poses with appearance matches. This can recover a familiar view within a session. Repetitive rooms and moving objects can still mislead it.
- New rays refine existing coordinates by triangulation after a sufficient baseline, positive depth and consistency checks. Stationary repeats and pure turns cannot supply translation parallax. New features use depth scaled against established matches. Repeated views do not guarantee convergence. There is no global bundle adjustment. The world viewer and live store handle visual joins and revisits separately.
- Object association uses category, predicted image position and rough depth consistency. Unclear matches are skipped. Extents average recent eligible box projections. They represent visible spans, not full 3D dimensions. The detector threshold is 0.42. Below 0.50 the UI marks the label tentative and does not update its size.
- A cup can supply a weak scale example. Require a cup score of at least 0.65, a box height of at least 6% of the image, a table score of at least 0.50, both uncropped, horizontal overlap, a cup base near the table's upper box and estimated depths within 30%. Compute the apparent table width divided by cup height in scene units. Multiply by an illustrative 0.065–0.14 m cup height range. Each hint includes the table id, contributing cup ids and low/high spans in metres. This assumption is deliberately explicit. The range is neither a confidence interval nor proof the cup rests on the table. It never rescales the world or supplies a measured distance.

## Verify

Run `node --test test_reconstruction.mjs`. Run `python3 test_turn.py URL desk.mp4` with the TUM desk clip to hold one frame, inject a roll and verify visual portrait and upside-down recovery without orientation access. With Chromium and Playwright, run `python3 test_lab_map.py URL photo.png clip.mp4` on a short public clip with a textured static background. Use `python3 test_map.py URL photo.jpg --map-feed` for the simulated phone connection. Serve the checkout and use a trailing slash. The object and depth runtimes need network access. The optional --model argument to test_lab_map.py accepts the exact pinned depth file for local testing.

Run `python3 test_mapping_video.py URL xyz.mp4 desk.mp4 room.mp4` to count accepted and lost observations, refined features, object IDs and peak camera displacement in relative units. Pass local videos on a trusted test deployment. The optional --model argument works as above. Reanalysis samples in real time, so counts vary with hardware and model load. The script does not fit motion-capture ground truth or store pixels. See [video trial findings](../LESSONS_LEARNED.md#build-27-video-trials-and-measurement).

Before physical use, compare independent measurements against estimated camera motion and object spans on a supervised route. Test changes of angle, lighting, repeated objects, occlusion, moving people, interruptions and revisits. Keep normal mobility aids in use. The experiment cannot establish a safe path.
