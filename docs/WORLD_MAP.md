# World map · survey contract v1

[world-map.js](../world-map.js) is an ES module with no runtime dependencies. It converts gravity-aligned measurements into a room plan. It does not open the camera, access GPS, store data or decide whether walking is safe. A producer must supply tracked metric points. The [room editor](ROOMS.md) handles display and storage.

## Run independently

From the repository root with Node 22.12 or newer, run the following. Only world-map.js and the example JSON are needed.

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {readSurvey,buildMap} from './world-map.js'
const room = {name:'Study',width:4,length:3}
const data = JSON.parse(readFileSync('examples/survey.json','utf8'))
const survey = readSurvey(data,room)
console.log(buildMap(room,[survey]))
JS
```

The [fixture](../examples/survey.json) places a desk at plan (1, 2), height 0.8 m, and a partition from (1, 1) to (3, 1). Run `node --test test_world.mjs` to check rotated observations, moves and rejection cases.

## What to send

One JSON object per continuous reference frame. Start a new survey after a reset. All positions use the **same** local right-handed frame, metres, positive Y up. WebXR local coordinates use positive X right and negative Z forward at the reference orientation. Send surface points transformed into that space at capture time. Never send a pixel, direction alone, GPS fix or relative depth score as a measured point.

| Field | Type | Meaning and limits |
|---|---|---|
| schema | string | Exactly `sbs.survey/1` |
| room | object | name up to 60 characters, width and length each 0.5 to 100 m. All three must equal the selected room |
| origin, right | [x,y,z] | Same physical top-left and top-right floor corners in plan order on every visit |
| samples | array | 1 to 200 measurements per survey |
| samples[].kind | string | item or wall |
| samples[].name | string | Distinct stable feature name, 1 to 60 characters. No person records. A category alone is ambiguous |
| samples[].time | integer | Positive Unix epoch milliseconds. Keep device clocks aligned. A wrong clock can change which observation wins |
| samples[].point | [x,y,z] | Tracked item point or wall start, finite coordinates within ±1000 m of the reference origin |
| samples[].end | [x,y,z] | Required for walls, horizontal length at least 0.2 m |

Two optional fields support [the point viewer](POINTS.md). A survey may carry cloud, up to 1,000 local [x,y,z,time] rows in metres and Unix milliseconds. A wall sample may carry vertices, up to 12 additional local triples. Each position must pass the same projector checks. These fields retain surface evidence and do not change the footprint or averaging algorithm. The XR producer collects them only when enabled before the session. Older readers may drop them.

Align by looking **from inside the room toward the top edge of its plan**. Mark the left corner first and the right corner second. The unit vector along that baseline is plan +X. Its horizontal perpendicular toward the room interior is plan +Y. Height is above the origin. A reversed pair or a different room with the same dimensions can yield misleading results. The user must verify the landmarks.

## What comes back

- `alignment(room, origin, right)` returns a projector from a local triple to [plan X, plan Y, height]. The corners must agree in elevation within 12 cm and the baseline must agree with measured width within the larger of 10 cm and 5%. Scale is preserved. Points more than 10 cm beyond the plan, 15 cm below the floor or 10 m above it are rejected. Small boundary overshoots are clamped.
- `readSurvey(input, room)` returns a fresh, validated copy containing the wire fields. Unknown fields are dropped. Invalid measurements reject the entire survey with RangeError. Reject corrupt JSON before calling it.
- `buildMap(room, surveys)` validates each survey and returns an array of estimates. Each carries kind, name, latest time, x, y, count, spread and conflict. Items add height. Walls add endX and endY. All distances are metres rounded to centimetres for display. An empty list returns no estimates.

The grouping key is kind plus trimmed case-insensitive name within one room. Starting at the newest observation, average consecutive observations within 0.35 m of it. For walls choose the nearer endpoint order and compare the combined endpoint displacement. Stop at the first larger discrepancy and flag conflict. Spread is the largest accepted displacement from the latest reading. A zero spread can mean a single reading. These heuristics do not measure absolute accuracy. Retain raw surveys for correction. Repeated scans can share systematic errors.

## Browser producer and limits

[xr-survey.js](../xr-survey.js) exports `scanRoom(room, overlay)`. It requires a user action, secure context, immersive AR, hit testing, DOM overlay and WebGL. The WebXR runtime handles phone translation and rotation. The adapter samples the viewer ray, uses surface hits in local space and rejects emulated poses. A session reset, discard or loss of visibility ends without saving. A successful save resolves to one survey. Startup failures reject. Unsupported phones retain manual editing and JSON import.

Plane detection is optional. For vertical polygons at least 0.6 m high and 0.5 m along one horizontal axis the adapter estimates a segment between horizontal extremes. Up to 50 plane identities are held per session, with manual measurements taking priority at the sample limit. These may include cupboards, windows or fragments. Automatic names are session-specific. They may duplicate across scans. Give the same wall a stable manual name to merge deliberate observations.

This is anchored room mapping. There is no continuous camera-to-object association while walking, autonomous loop closure, obstacle clearance test or cross-room localisation. Before relying on measurement quality, use a seated helper and a measured test area. Repeat from different orientations, compare against independent measurements, test interruption and record misses, duplicate planes and drift. Do not use for navigation.
