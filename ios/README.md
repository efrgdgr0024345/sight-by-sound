# SightMeasure for iPhone

An experimental companion for the Sight by Sound point viewer. This Xcode project has received source and project structure checks on Linux. It still needs an Apple SDK build and physical validation. It cannot determine a safe route or measure clearance for walking.

## Run a supervised test

1. On a Mac with Xcode 15 or later, open SightMeasure.xcodeproj. Select a signing team in Signing & Capabilities and change the bundle identifier if necessary. Select an ARKit-capable physical iPhone running iOS 16 or later and run. The simulator lacks the required sensors.
2. Stay seated with a sighted helper. Grant camera access and slowly scan a textured tabletop with two marks a known distance apart. Avoid shiny, transparent or moving surfaces.
3. Tap the first mark in the camera view or aim the centre cross and use **Mark start**. Confirm the yellow dot, then repeat for **Mark end**. The phone announces an approximate straight-line distance. The app requires a detected flat surface at each endpoint. It can hit the background behind an object. Confirm the dots independently.
4. **Reset** to start over. Compare repeated readings, including after a change of viewpoint, with a physical tape. Check for drift, wrong-plane hits, loss of tracking, camera permission denial, interruption, VoiceOver and rotation. A pending measurement must clear if tracking fails.
5. **Export points** opens a file picker. Transfer the JSON deliberately to the laptop, then use **Point map → Open JSON**. Check that Start and End appear and that the distance agrees. [example.json](example.json) is a synthetic 1.30 m exchange test. Keep exports private.

## Boundary

The native code owns camera permission, ARKit world tracking, plane detection and raycasting. It requests neither GPS nor network access. A tap supplies view coordinates to an [ARKit raycast](https://developer.apple.com/documentation/arkit/arraycastquery) against existing horizontal or vertical plane geometry. An endpoint requires normal tracking, a recent frame and a hit 0.25–6 m from the camera. This gate describes the implementation, not expected accuracy. The app uses no explicit LiDAR stream. Only the two chosen 3D points are exported. No images, anchor history, video or user location leave the app through this exchange.

The [point viewer](../docs/POINTS.md) reads sbs.points/1. A single gravity-aligned ARKit session supplies both surface points. Map ARKit (X,Y,Z) to (x,y,height) = (X,Z,Y) in metres, using the session's initial local frame. Each point has a capture time in Unix milliseconds, source surface, survey 1 and name Start or End. Compute Euclidean distance from the original coordinates before rounding. Reject unsupported point schemas on the receiving side. Neither an active laptop estimate nor another scan shares this origin. This is a file exchange only. No live pose link, object guidance, tap integration or website deployment is involved.
