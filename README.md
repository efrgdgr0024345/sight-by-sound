# sight-by-sound

## Browser prototype

Run `python3 -m http.server 3000 --bind 127.0.0.1` from the checkout and open http://localhost:3000 on that computer. For a phone, serve index.html, app.js and motion.js over HTTPS with JavaScript MIME types for .js. No dependencies or model downloads are required. Run `node --test test.mjs` for synthetic checks.

Stay seated. Pair stereo headphones, disable mono mixing, start at low volume and test each direction. Move the simulated growth slider during a test. Stop ends playback and releases the camera. For camera testing, hold the phone steady facing a helper moving a patterned card toward the rear camera. Leave the page visible.

The browser matches textured patches between frames and measures local changes in spacing. The strongest expanding third (with preference for a similarly strong centre) controls a 330 Hz stereo pulse. Growth rate is a proxy for approach. It cannot measure distance, recognise obstacles or establish that a path is clear. Camera motion, zoom and lighting changes can trigger false cues. Smooth, transparent, small, fast or stationary hazards can go undetected. Bluetooth can delay cues or route them elsewhere. Never use this experiment for navigation.

## Camera and headphone controls

Choose **Back camera** for the forward view, **Front camera** for a mirrored seated test or **Default camera / webcam** for computers. After granting access, the list can include individual cameras. Switching during a test releases the previous stream. Check the displayed camera name and orientation before interpreting the cues.

The headphone panel shows the browser's default output name when available. **Choose audio output** appears in browsers supporting both output selection and Web Audio routing. Otherwise use your device's Bluetooth and media output controls. The app never requests microphone access. Play **Left** and **Right** at low volume, then confirm only if both were correct. The confirmation records your listening test at that time. Browsers can miss Bluetooth disconnections, so repeat the test after any routing change.

## Optional PHP installer

1. Use a dedicated HTTPS folder with PHP 8.3, sessions, cURL, ZipArchive and outbound HTTPS to api.github.com and codeload.github.com. PHP needs write access to the site folder and permission to create a private directory one level above the document root.
2. Restrict access to yourself before uploading [loader.php](loader.php). The first visitor can claim the PIN. Upload just that file, open it over HTTPS, and set a unique 6–12 digit PIN. Keep the installer restricted to administrators.
3. Open index.html to test. The installer reads the public main branch and installs only motion.js, app.js and index.html. Sign out after use.
4. Reopen loader.php to compare files and choose Update. The loader itself must be updated manually. Before replacements, existing app files are backed up to a ZIP in the private sight-by-sound-* directory alongside the PIN hash. To roll back, restore those files manually from a trusted backup. Keep this directory private and preserve it when migrating hosts.

The PHP installer runs on your web host. GitHub Pages can serve the static app directly but cannot execute PHP.
