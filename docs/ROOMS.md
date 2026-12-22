# Rooms · host integration

The [browser adapter](../room-map.js) owns the plan and local history. The [world module](WORLD_MAP.md) owns measurement validation and geometry. The host supplies browser controls from index.html. No user data is required to run the world module.

## App to room editor

On single-device and laboratory routes, app.js dynamically imports createRoomMap. Inject `{download, video, W, H, floorProjection, lab, live, stop}`. The video is the live element. W and H are analysis dimensions. The projection factory accepts four ordered image corners. The live predicate excludes replay. Stop ends the host's current test. Download accepts a Blob and filename.

- Call `observe(boxes)` only for live laboratory object frames. Each entry carries track id, category name, confidence, state and centre x,y plus width w and height h in analysis units. The editor requires opt-in and repeated observations. People are excluded. Track IDs expire and cannot identify a household item.
- Call `reset()` when analysis ends. It clears projection and temporary tracks. Change rooms or clear calibration before moving the camera. Manual placements and stored observations survive.
- Keep camera tracking operational if loading the map fails. The shared review and phone sender routes do not initialise the editor.

## Room editor to point viewer

The link opens point-map.html with a zero-based room index in the URL fragment. Only the index travels. The viewer reads the last saved room data in this browser and listens for storage changes from other tabs. It can also preview a full room export. See [point snapshots](POINTS.md). Handheld scans live in a separate database.

## Room editor to world

1. The user creates or selects a measured room. Pass only name, width and length to the XR adapter. Start it from a user gesture on Single device. For a separate provider import one survey file with exactly the same room identity.
2. Pass each result to `readSurvey(data, selectedRoom)`. Handle rejection before appending anything. Keep the returned canonical copy in room.surveys. The UI rejects exact duplicates and caps files at 256 KiB and history at 20 surveys per room.
3. Call `buildMap(room, room.surveys || [])` to rebuild the visible plan and search results. Render estimates in orange with time and disagreement. Confirmed blue placements remain separate. Removing the last added survey recomputes estimates from the remaining history.
4. The existing localStorage key is `sbs.rooms.v1`. Earlier rooms without surveys still work. A failed write leaves changes in memory and displays a warning. Use a single editing tab. Clear a room to delete its local history. Browser storage can be cleared or evicted.

**Download latest survey** exports one portable survey. **Download map JSON** contains the complete private room history and is a separate archive format. Only individual surveys can be imported here. Neither file belongs in recording ZIPs or the public brief. There is no automatic sync.

Run `python3 test_map.py URL [photo.jpg]` for the editor and fixed-camera projection, and `python3 test_survey.py URL` for the simulated XR and file path. Use a URL ending in a slash.
