# Point map · sbs.points/1

[The viewer](../point-map.html) has its own page and does not load the main camera or audio controllers. [point-view.js](../point-view.js) handles rendering, file selection, browser storage and the optional handheld session. [point-map.js](../point-map.js) is a DOM-free adapter. It imports only [world-map.js](../world-map.js). [handheld.js](../handheld.js) produces local snapshots. A second repository can supply the JSON directly.

## Inspecting a wireframe

**Model lines** defaults on for estimates. **Lines only** keeps the visible endpoints selectable, hides point symbols and fits the line view. Both endpoints must pass the active search and layer filters. The line count gives the number shown and the number available. Select a vertex to see linked IDs for this view. **Show all** clears isolation and filters. Thin dashed links include a provisional end. Solid links have two endpoints with more than one view. Endpoint refinement does not independently confirm the line or object identity.

Saved model lines and outlines are estimates in relative units. A lost view freezes the last structure and removes the current camera marker. Selecting a previously saved area can show lines outside the current image. The live camera overlay has a separate, stricter freshness test. Measured surveys and manual room points never acquire connections from this layer. See [World map](WORLD_LAYOUT.md#model-lines) for identity, sampling and recovery.

## Automatic live view

Open Point map in the same browser profile, origin and site directory as the active analysis page. The camera link follows that specific producer. Opening the viewer directly discovers a current producer. Live mode accepts only estimated geometry and shows a pink camera while a current pose exists. Choose Browse world & scans to browse without live updates taking over. Follow live map reconnects. An explicit room link opens that room.

The World map entry appears alongside rooms and handheld scans. It uses relative coordinates. The worker reads pages of 4,000 feature IDs with object estimates on the first page. Live display keeps a bounded window of points while older points stay on disk. See [the local transport and storage rules](RECONSTRUCTION.md).

## One world map

The [world layout](WORLD_LAYOUT.md) loads earlier saved point pages automatically, joins regions with matching landmarks and shows remaining groups together in the overview. Camera fixes can add approximate location and north. Measured scans and room plans retain their own frames.

## Laptop estimates are separate

The viewer also accepts [sbs.estimate/1](RECONSTRUCTION.md) via Open JSON and as the lab's embedded viewer. It uses relative scene units and a dedicated readEstimate path. Its points cannot pass the sbs.points/1 metric reader. Orange diamonds and blue squares show candidate corners and edges. A purple grid shows an [estimated floor and relative spacing](RECONSTRUCTION.md#boundaries-and-relative-floor-spacing--build-31) when available. The original lab owns snapshot downloads. The embedded route does not initialise the room or handheld stores.

## Which measurements are these?

- **Handheld** starts a local frame from the first tracked phone pose. No room, floor measurement, tripod or preselected corners are required. Different sessions may use different origins and headings. Keep them separate.
- **Room** uses the measured plan and the [survey transform](WORLD_MAP.md). It shows raw observations across visits, including older measurements. The editor separately calculates combined estimates. Survey filters exclude manual and fixed-view data.
- **Plan only** includes the latest manual placements and uncorrected calibrated floor sightings. Squares sit on the reference grid with unknown height. Image-only boxes, corrected sightings, relative depth colours, people detections and camera positions never become measured points.
- **Example** is generated in memory only on request. Its export is disabled. Files opened in the viewer are temporary previews. Nothing updates the editor.

## Interface

`roomPoints(rooms,index)` reads the room editor's array and zero-based selection. It needs all rooms to resolve moved items. `openMaps(data)` returns an array of snapshots from one survey, one snapshot or a full room export in metres with top-left origin. `readPoints(data)` validates and copies only contract fields. Reject an unsupported version or malformed observation as a whole. The page limits local JSON files to 24 MiB. No uploader or server is involved.

A minimal local snapshot follows.

```json
{
  "schema":"sbs.points/1",
  "frame":"local",
  "name":"Sample walk",
  "points":[
    {"x":0.3,"y":-1.8,"height":-0.6,"name":"Depth return","source":"depth","survey":1,"time":1700000000000}
  ]
}
```

All coordinates are metres. Each snapshot holds up to 100,000 observations. Every point has a name of 1–80 characters, source, x, y, height, survey and positive Unix time in milliseconds. Times describe capture, not freshness or confidence. A point is an observation, never an obstacle identity or a free-space claim.

| Frame | Reference | Sources and limits |
|---|---|---|
| local | name of 1–80 characters. Origin at initial phone position. X follows the projected initial right axis, Y toward the holder, height up. Nearly vertical right axes fall back to the XR local axes. | depth or surface, survey 1. Finite signed coordinates within ±1000 m. This format bound does not establish usable range. |
| room | Supply room with name, width and length instead of the top-level name. Plan X right, Y down, height above floor. Same dimensions as survey v1. | Inside room bounds. depth, surface, item and wall require a survey number 1–20 and height 0–10 m. manual and floor require null survey and null height. |

## Handheld producer

Call `walk(overlay)` from a user gesture with the controls defined in point-map.html. It requests immersive AR and DOM overlay. The browser needs to grant either CPU-readable metric depth or tracked hit testing. The code requests no GPS, microphone, selfie stream or photo storage. Support depends on OS, browser, device and permissions. Do not assume LiDAR or simultaneous front and rear camera access.

Every 180 ms the producer uses a tracked pose. With [WebXR depth sensing](https://immersive-web.github.io/depth-sensing/) it samples a staggered 20 × 14 grid. Depth from 0.25 to 6 m is measured along the view axis. Unproject using the current view's projection matrix, then multiply by the same frame's view-to-local transform. The device may estimate depth. If no usable depth is returned, a tracked viewer-ray hit supplies one sparse point where available. Aiming down and then forward changes the transform. Neither direction is assumed to be the floor.

The first return per 12 cm cell is kept, up to 60,000 per scan. This reduces duplication but cannot remove drift or moving objects. Untracked or emulated poses pause collection. A reference reset, hidden session or external exit discards the unsaved scan to avoid combining incompatible frames. Finish explicitly before switching apps. Save resolves a local snapshot. Discard resolves null. Errors reject.

The viewer stores finished handheld scans separately in IndexedDB database sbs.point-maps, store scans. A failed write leaves a temporary copy for download. Delete removes the selected local scan. Clearing browser data can erase all history. Download includes the whole selected map, including filtered observations, names and times. Protect exported files. Room measurements stay in the room store. No scan is added to the recording library or used for warnings.

## Two-point measurement

In a WebXR scan, Mark start and Mark end use the centre cross. The ruler takes the centre pixel from CPU depth or a tracked viewer hit 0.25 to 6 m away. It requires three consecutive readings from the same source within 3 cm of one another, with gaps up to 400 ms. A mark expires after 250 ms without a fresh sample. The endpoints are averages of raw local 3D coordinates before grid filtering. Report their straight-line distance, including height. This stability check cannot distinguish a foreground edge from a wall behind it. A tracking interruption cancels the pending start. Pause and reset clear the ruler. The reading is transient and does not change the scan format.

The [native iPhone experiment](../ios/README.md) instead raycasts onto detected plane geometry and supplies a local snapshot with two surface points. The viewer shows the 3D separation for any validated local snapshot with exactly two points. Test with [this synthetic pair](../ios/example.json). Never apply this operation to an ordinary video, a laptop estimate, unknown heights or different scans. Always check against independent measurements. Display precision is not an accuracy guarantee.

## Testing

Run `node --test test_points.mjs` and `python3 test_points.py http://127.0.0.1:3000/` with the repository served locally. Simulated poses test projection, tracking loss, reset, sparse capture, storage and UI. A normal video lacks XR pose and metric depth, so it cannot validate this producer. On supported hardware, first test seated with a sighted helper. Aim down, forward and up at independently measured stationary targets. Check repeated returns, blank surfaces, tracking loss, false surfaces, orientation changes and drift. Avoid people. This prototype has no loop closure, permanent street positioning, cross-session registration or validated navigation function.

## World controls

**Reset view** only changes the viewing angle and zoom. **Reset world map** archives the active world and starts a fresh one after confirmation. **Delete all world maps** asks before permanently removing the active world and all archives for this installation in this browser. It leaves separately stored scans, rooms, recordings and external files alone. See [reset and deletion](WORLD_LAYOUT.md#reset-and-deletion). [Depth recovery](RECONSTRUCTION.md#depth-recovery--build-34) explains thin-surface warnings and the limits of monocular depth.
