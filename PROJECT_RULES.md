# Sight by Sound project rules · 1.2

**First testing rule — use a real video feed whenever possible.** For camera or tapping changes, replay recorded footage through the camera input or use a physical camera. Check approaching people, quiet scenes and people walking away. Compare tap timing and direction with the video. Record missed approaches, false taps and the test setup in [Lessons learned](LESSONS_LEARNED.md). If video is unavailable, say why and identify what remains untested. Keep the live check focused on the change.

Help people with low vision or blindness move with greater independence. Communicate developing collision risks with the least sensory interruption possible. Users choose how to respond.

## First test position

Hold the phone with its rear camera facing forward and tilted approximately 45° below horizontal. Test with the user stationary and a helper moving a soft object in view. Include floor-only motion, texture, shadow and uneven lighting in test feeds. The actual viewing area depends on phone height, lens and tilt. Never claim coverage outside the frame.

## When to tap

- Evaluate relative approach. A walker heading towards a fixed pole and a person moving towards a seated user both warrant attention.
- Keep unchanged surroundings quiet. End feedback when approach ceases. Resume when it starts again.
- Give every obstruction equal consideration regardless of height, identity or type. Use proximity, closing rate and likely path overlap when supported by evidence. Consider competing risks before choosing a direction.
- Suppress camera shake, lighting changes, receding obstacles and safe passes. Test both false alerts and hazards missed by suppression.
- Avoid continuous descriptions, object names, spoken steering instructions and repeating alerts for the same unchanged scene.

## One tapping language

- Left and right identify the hazard side. Both sides together indicate ahead. Never switch to the opposite ear to signal urgency.
- Use wider gaps to the sides and shorter gaps ahead at equal urgency. Strength should reflect proximity when reliably measured. Shorten intervals as urgency rises.
- Keep one mapping during development. Isolate engineering calibration from normal use. Preserve environmental hearing and test interference from music.
- Treat a failed sensor, muted output or lost connection as a separate state. Announce detected faults accessibly and stop stale cues. Silence never establishes a clear path. Browsers cannot reliably detect every audio routing failure.

## Diagnostic screen and evidence

- Show the camera and overlay by default during testing. Mark matched points, candidate boundaries, expansion, movement and the zone selected for tapping. Label a centre guide as a reference until a user's actual path can be estimated.
- Make each tapping decision explainable. Retain a local review history with time, direction, measured evidence, decision reason, intensity and interval. Distinguish requests for sound from physical delivery. Show suppression reasons and make recent evidence reviewable after stopping.
- Where reliable, include a track ID, proximity, closing rate, time to collision and confidence. Keep unknowns explicit. Image growth alone does not establish a collision or a distance. Never derive metres from relative depth or label an uncalibrated score as probability.
- Process frames locally. In paired mode, transmit camera images only to the explicitly confirmed analysis browser over a direct encrypted connection. Do not upload or retain footage by default. Keep diagnostics separate from everyday operation in future releases.

## Release checks

Use separate development branches for camera tracking and tapping. Before deploying, test their combined behaviour with artificial feeds and real imagery. Exercise all directions, adverse lighting, shake, stops and restarts. Record misses, false alerts, latency and device limitations. Back up the previous release and verify the served files. Design and test with blind and low-vision participants.

Start with supervised seated tests at low volume. Keep existing mobility aids in use. This prototype has no validated collision prediction or safe-route capability and must not be relied on for navigation.

After each update, run a quick check of the changed feature on the live site. Run broader live tests when requested.
