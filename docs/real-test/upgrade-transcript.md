# Upgrade test transcript

Run: 2026-12-06T14:31:37.211Z

Server sends `Cache-Control: max-age=600` on every file, like GitHub Pages.

Current tree: v0.1.4 build 5910f0eb9ac2

### Installed 0.1.0 → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.0
✔ 0.1.0: updated itself to v0.1.4 after 2 open(s) by the user (v0.1.4 · 5910f0)
✔ 0.1.0: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.0: the service worker running is the new one (5910f0eb9ac2)
✔ 0.1.0: old caches are gone (local-friend-app-5910f0eb9ac2)

### Installed 0.1.1 → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.1
✔ 0.1.1: updated itself to v0.1.4 after 2 open(s) by the user (v0.1.4 · 5910f0)
✔ 0.1.1: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.1: the service worker running is the new one (5910f0eb9ac2)
✔ 0.1.1: old caches are gone (local-friend-app-5910f0eb9ac2)

### Installed 0.1.3 → current
Installed copy is controlled by its service worker: true
Before: header = v0.1.3 · fdedfd; app version in code = 0.1.3
✔ 0.1.3: updated itself to v0.1.4 after 1 open(s) by the user (v0.1.4 · 5910f0)
✔ 0.1.3: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.3: the service worker running is the new one (5910f0eb9ac2)
✔ 0.1.3: old caches are gone (local-friend-app-5910f0eb9ac2)

### Broken deploy: server sw.js always newer than the app files
Installed copy is controlled by its service worker: true
✔ broken deploy: at most one automatic reload in 36 s of update checks (counted 1)
✔ …and the app is still usable

### Open app, new build published while it is open (no reopen)
Installed copy is controlled by its service worker: true
Before: v0.1.4 · 5910f0; next build ba3f49f83f97
✔ an open app picked up the new build by itself, no reopen (v0.1.4 · ba3f49, 1388 ms)

**All upgrade checks passed**
