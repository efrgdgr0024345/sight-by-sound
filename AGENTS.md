# Repository guide

Start with [READ_FIRST.md](READ_FIRST.md) and [PROJECT_RULES.md](PROJECT_RULES.md). Before changing a contract, follow [the shared rules](docs/INTERFACES.md) and read the relevant cards in [islands.json](islands.json). Check both producers and consumers, including other repositories. Keep private room layouts, video, credentials and review links out of source control. Run the focused checks and report which device behaviours remain unverified.

## How to change this repository

1. Read the project rules. A quiet camera, a remembered location or a high structure score does not establish a safe path.
2. Identify the island. Run `python3 islands.py <file or island id>` and read the returned entry, consult note and rule.
3. Read the contract the change crosses. Optional fields stay optional. Do not give relative estimates metres, and do not let maps or structure scores change tapping.
4. Check [LESSONS_LEARNED.md](LESSONS_LEARNED.md) for an earlier failure in the same behaviour.
5. Change the smallest module that owns the behaviour. `app.js` is a coordinator shared by several islands. Prefer a focused module.
6. Run the island's tests, then `python3 islands.py --check`, `python3 build_release.py --check` when a website file changes, and `python3 build_project.py --check` when rules, lessons or the public guide change.
7. For a browser file, increment the shared build in `index.html`, `app.js` and `motion.js`, and every `?v=` reference. Regenerate [site-release.json](site-release.json).
8. Say which device checks remain unverified. Software tests do not prove headphone delivery, phone sensors or a physical measurement.

## Structure score

Laptop estimates may include optional `edges` and `structure` on `sbs.estimate/1`. The score is 1 corner, 2 line, 3 face, 4 joined sides, 5 sealed shell. A live line is kept only when the current picture shows that edge. One look at nearby dots is not a side. It is a relative-unit inspection aid. It is not object-recognition confidence and it does not drive a warning.

A review ZIP or diagnostic export may include one `geometry.json` sample. Build 38 uses `sbs.review-geometry/1`: the latest estimate plus up to 90 samples, at most one per second, each with clip time. Do not put descriptors, GPS, room plans or the world database in it.

## Review a shared recording

Ask for the review link shown when a recording stops. Download it with `python3 review_session.py - review-out --frames` and the link on stdin. A download does not delete the server copy. The sender deletes it with **Delete recording** in Admin. Read `review-out/review.json` and the saved frames. Change the reconstruction only where the same failure repeats. A tier is not a measured object and it does not make a path safe. Do not commit the ZIP, the frames or the link.