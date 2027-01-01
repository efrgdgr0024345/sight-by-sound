# Shared interface rules · version 1

These rules apply inside Sight by Sound and at its boundaries with other repositories. An island owns a behaviour. A repository owns its release and lists its islands. A change can affect several owners even when only one file changes.

## Decide who needs to be involved

1. Describe the proposed input, output, failure case and user-visible effect. Read the project rules, then scan every `consult` field in [the registry](../islands.json). File ownership alone misses new features.
2. Run `python3 islands.py <id or file> ...`. Read the returned rules and tests. A `uses` edge points from a consumer to a provider. The command follows one hop in both directions. Shared files can match several owners.
3. For each boundary whose meaning changes, repeat from the affected neighbour. Stop where existing behaviour, timing, permissions and stored data remain compatible. Review release for packaging or version changes. Include architecture for new islands and cross-repository changes.
4. For an external producer or consumer, read its read-first guide, registry and local rules at a known revision. Record repository, revision, contact point or module, contract version and fixture in the change description. When the source is unavailable, mark compatibility unverified and keep that integration optional. No external mapping provider is currently configured.
5. Summarise the affected islands, exclusions, compatibility, migration, tests and remaining device checks in the change description. A review trigger identifies code and rules to consult. It does not send messages or grant access.

For example, a new native phone pose provider involves world, rooms, the provider, architecture and packaging. Consult XR if it shares the coordinate convention. Involve pairing if the survey travels over WebRTC. Tapping is outside that change while estimates remain display-only. Using an estimate to trigger a warning would change the safety design and require tracking, tapping, runtime, studio and user testing.

## Contract checklist for every island

- Keep one owner for each data format. Publish the callable API or message schema, a valid example, rejection cases, units, axes, timestamps, identity scope, limits and retention. Document the receiver's expectations beside the sender's responsibilities.
- Pass data explicitly. Keep hardware access, UI, persistence and transport outside reusable calculations. Let a missing optional provider fail locally. Give the user a readable reason and end stale output.
- Version external formats independently of site builds. Add optional fields without changing existing meaning. For a breaking change use a new major, keep a reader or conversion path for old data, and document rollback. Reject unknown major versions. Test producer and consumer with the same fixture.
- Preserve original observations, provenance and uncertainty. A detector category is not an item ID. An image point needs calibrated geometry before it can become a metric point. A timestamp from one device cannot establish latency on another without clock alignment.
- Request the minimum permissions. Keep processing and storage local by default. Never put private evidence into a repository, public brief or unrelated export. Review retention, deletion and deliberate sharing whenever a boundary changes.

Build 43 preserves [area connections](WORLD_LAYOUT.md#model-lines) through local storage, alignment and display. They reuse the optional lines and loops of `sbs.estimate/1`. The upload, phone channel, warnings and metric survey formats are unchanged.

## Existing connections

| Provider → consumer | Contract | On failure |
|---|---|---|
| Tracking → runtime and studio | 160 × 120 top-left image grid. Box centre x,y and extents w,h in grid units. Zone 0 left, 1 centre, 2 right. | Drop stale results, show detector fallback or fault |
| Tapping → studio | Scheduled side, frequency in Hz, gain and duration in ms, linked to a tracked frame when available | Report playback faults. Never infer what was heard |
| Pairing → pair-logs → private Admin | [sbs.pair/1](PAIR_LOGS.md), optional attempt ID in call metadata, authenticated report inspection | Preserve independent failure logs. Exclude codes, addresses and media. Never make pairing wait for storage |
| Pairing ↔ studio | [Verified direct video and optional STUN discovery](../README.md#two-device-experiment), tracking-v1 JSON. See attachTracking and phoneRecorder for polling, acknowledgements and expiry | Clear stale overlays and require fresh confirmation after disconnect |
| Studio ↔ archive ↔ library | diagnosticZip takes name/Blob pairs. readReview takes a Blob and host W, H, boxColours. It returns blob and recorded. See [ZIP reader](../review-zip.js) and [Python reader](../review_session.py) | Reject invalid archives. Keep original logs distinct from reanalysis |
| Live studio → rooms | [Sightings and lifecycle](ROOMS.md) | Disable memory on failure and continue live detection |
| Studio → lab map → reconstruction | [sbs.observations/1](RECONSTRUCTION.md) with aligned detector boxes, pixels and optional relative depth | Skip busy frames and reject mixed sources |
| Runtime → lab map | feed(on, preview) starts once with confirmed video. offer samples aligned frames | Keep a failed mapper independent of taps. End on feed loss |
| Point viewer → local world store → lab map | [Confirmed reset or delete and active epoch](WORLD_LAYOUT.md#reset-and-deletion) | Abort stale changes and reject previous-world writes. Keep separate scans, rooms, taps and recordings intact |
| Lab map ↔ live map ↔ points | [sbs.live/1, saved geometry and local matching](RECONSTRUCTION.md) | Remove stale camera markers. Keep earlier areas on mismatch. Exclude descriptors from snapshots and channels |
| Verified lab → phone preview | [Optional dots and dotAge on tracking-v1](RECONSTRUCTION.md#live-camera--build-35) | Expire dots independently of boxes. Exclude geometry and descriptors |
| Camera → verified lab | [Optional tracking-v1 mapStatus, attitude, mapFix, turns and posePing/poseEcho timing](WORLD_LAYOUT.md#live-sensor-status) | Require aligned capture time for remote rotation. Reject stale updates and unknown codes. Exclude raw readings and timing from uploads and recordings |
| Camera → world layout → points | [Optional mapFix, local visual joins and display transforms](WORLD_LAYOUT.md) | Continue with visual evidence alone. Never use GPS to infer metric object positions |
| Reconstruction → points | [sbs.estimate/1](RECONSTRUCTION.md) in arbitrary scene units | Freeze geometry on tracking loss. Never label estimates as metric points |
| Native iPhone → points | [User-exported ARKit endpoints](../ios/README.md) in one local sbs.points/1 snapshot | Reject invalid coordinates. Never combine sessions or assume a transform to video |
| Handheld → points | [sbs.points/1](POINTS.md) in a single local frame | Skip untracked frames. End on reference reset |
| Rooms and world → points | Selected room, metric surveys and plan-only records. Read-only adapter | Preserve missing heights and omit unmeasured pixels |
| XR or external file → world → rooms | [sbs.survey/1](WORLD_MAP.md) | Reject incompatible surveys before mutating storage |

## Add an island

Copy a card in islands.json. Use a unique stable ID. Supply `files` including its tests, `entry`, `consult`, `uses` with local provider IDs, and `rule`. Update consumers and the read-first table. Document any remote dependencies separately with their pinned versions and fixtures. Register new browser files in the website list in islands.json and version their URLs. Run python3 build_release.py and commit site-release.json alongside the code. Consult [the installer contract](../README.md#optional-php-installer) for changes to hosting, file types and permissions. Keep executable examples free of real personal data.

Run `python3 islands.py --check` with new files staged. It checks registered paths, tracked file coverage in Git, dependency IDs and the installer list. It cannot infer semantic dependencies. Review those manually. Run both sides' tests and verify that disconnecting the new feature leaves unrelated features usable.
