# Connection reports · sbs.pair/1

The pairing diagnostics island covers the phone and Laptop lab from the pairing button through verification, analysis and disconnect. Each browser sends its own report directly to the site over HTTPS. A failed camera request, unavailable laptop or failed WebRTC route can therefore leave evidence. A device that cannot reach the server can only provide a local report until connectivity returns.

## Using the reports

1. In Loader v5, install the Build 30 browser files **and select the optional reviews.php update**. Keep your existing PIN and private directory. Reopen both tabs and check their builds.
2. Leave **Save private connection reports** selected on both devices. Choosing Create code or Pair camera starts reporting. No sign-in on the phone is needed. Deselect before pairing to opt out on that device. Avoid leaving the phone page while the connection is starting.
3. Wait for **Saved privately** and the short report reference. If an upload fails, try **Retry upload** or **Download my report** on that device. An old reviews.php cannot store these reports.
4. Sign into **Admin** with the installer PIN. In **Connection reports**, use Refresh logs and Inspect. Check the browser and build, failing stage and timeline. Server receipt times are displayed in the admin browser's timezone. Look for the same Pair reference on both rows. Select both and use Download selected reports to export one JSON file. Treat exported files as private.
5. Delete individual reports in Admin when finished. Sign out. Review links cannot access connection reports.

## Interpreting a failed connection

| Evidence | What to check |
|---|---|
| Camera permission denied or camera-failed | Verify site access in the phone browser. Check the exception name and failed constraint. |
| Track live but no preview.playing | Inspect the preview layout, dimensions, visibility and video ready state. A camera track alone does not prove that preview frames reached the page. |
| Library timeout or failure | Verify the installed PeerJS asset, current build and connectivity to the site. |
| Service error or no service.open | Verify signalling reachability. A peer-unavailable result can also mean a stale code. |
| Outgoing call without an incoming call | Compare both reports by time. Check that the laptop was visible, waiting and using its current code. |
| rtc.checks shows zero remote routes or no replies | Inspect both peers' ICE states and candidate counts. Try a non-isolated shared network. Browser privacy restrictions can limit available stats. |
| Verification shown but no sharing.confirmed | Confirm the six digits on the devices. Never send these digits in a support report. |
| Video connected but no first overlay | Inspect tracking identity checks, first reply, analysis startup, detector fallback and frame counters. |

A candidate error on one route can coexist with a successful connection on another. Inspect later events before drawing conclusions. Device clocks may disagree. Server receipt includes network delay and offline retries. Use each browser's monotonic elapsed milliseconds to judge the order and duration within a single report.

## Boundaries and retention

[The client](../pair-log.js) starts only from a pairing action, samples device and network capabilities exposed by the browser and listens to the two WebRTC connections. Browser and OS versions, model where supported, screen, CPU count, approximate RAM, network estimates, camera permission, settings, capabilities, code-free signalling, media events, connection states, candidate types and counts, RTT, jitter, frame and packet counters and error categories can be present. Missing fields mean unavailable. The app does not request a microphone, GPS or new device permissions for diagnostics.

The reporting code excludes footage, audio, maps, object labels, raw user agents, names of devices, device IDs, exact addresses, SDP, ICE strings, certificate fingerprints, credentials, pairing and verification codes, raw exception text and URLs. Ordinary web server access logs may separately include addresses. Device details can still identify someone. A report is client-provided diagnostic evidence, never proof of identity or a safe route.

The phone includes its random report ID in the outgoing call metadata when logging is enabled. If the offer reaches the laptop, its report can reference the phone report before WebRTC succeeds. The reference conveys no read or update rights. Earlier failures have independent references. The verified tracking-v1 channel, recordings, review ZIPs, room maps and warning calculations are unchanged.

Snapshots are sent asynchronously during setup and on close. Reports capture up to 12 minutes. At 180 events or about 27 KB, the browser preserves early startup events and recent events and counts omissions. Up to four pending snapshots with private write keys are kept in site-local browser storage and retried on reconnect during the page session, manual retry or the next enabled pairing. Successful delivery removes the cached snapshot. Stale entries expire after 24 hours on queue access. Local downloads omit the write key.

[reviews.php](../reviews.php) keeps reports in a private pairing directory above the web root, separate from recordings. Reports expire seven days after the last accepted write. Expiry cleanup runs on the next report request. Explicit deletion immediately replaces the report with a timestamp-only marker so a late retry cannot recreate it. Server limits are 48 KiB per request, 300 active reports, 1,000 total files including markers, 20 new reports and 360 accepted writes per minute site-wide. Storage or connectivity problems must leave pairing usable.

## Interfaces

A minimal synthetic snapshot is shown below. The public ID is 32 lowercase hexadecimal characters. The optional phone field on a lab snapshot has the same form. The device clock supplies started in Unix milliseconds. Events have nondecreasing ms values relative to startup. Revision increases on each event. Unknown fields, nested data in device or event fields, oversized strings, malformed IDs and out-of-order event times are rejected.

```json
{"schema":"sbs.pair/1","id":"0123456789abcdef0123456789abcdef","role":"phone","started":1700000000000,"revision":2,"skipped":0,"device":{"appBuild":30,"browser":"Safari"},"events":[{"ms":0,"kind":"start"},{"ms":80,"kind":"end","reason":"camera-failed"}]}
```

- POST reviews.php?op=pairWrite uses same-origin JSON, no cookies and a separate random 64-hex X-SBS-Report write key in the header. The server stores a hash only. The first write binds the report. Repeated and older revisions cannot overwrite newer evidence. The response gives the saved revision. Anonymous writes are untrusted and rate limited.
- POST pairList, pairRead and pairDelete use the existing signed Admin session and X-SBS-CSRF header. Supply the report ID as id for read and delete. Returned received and saved are server Unix seconds. Download selected reports wraps up to ten records in sbs.pair-bundle/1 with a reports array. No public download endpoint exists.
- Run `LOCAL_TEST_PIN=... python3 test_pair_log.py` only against the isolated PHP fixture on 127.0.0.1 port 8071. Use a disposable test PIN. Run test_pair_start.py for camera and network failures and test_pair.py with a public WebM clip for direct transport.
