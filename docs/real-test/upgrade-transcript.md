# Upgrade test transcript

Run: 2026-12-06T12:45:50.229Z

Server sends `Cache-Control: max-age=600` on every file, like GitHub Pages.

Current tree: v0.1.3 build fdedfda21cd7

### Installed 0.1.0 (first release) → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.0
✔ 0.1.0 (first release): after ONE reopen the app updated itself to v0.1.3 (v0.1.3 · fdedfd, 2825 ms)
✔ 0.1.0 (first release): the service worker running is the new one (fdedfda21cd7)
✔ 0.1.0 (first release): old caches are gone (local-friend-app-fdedfda21cd7)

### Installed 0.1.1 (first fix) → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.1
✔ 0.1.1 (first fix): after ONE reopen the app updated itself to v0.1.3 (v0.1.3 · fdedfd, 2829 ms)
✔ 0.1.1 (first fix): the service worker running is the new one (fdedfda21cd7)
✔ 0.1.1 (first fix): old caches are gone (local-friend-app-fdedfda21cd7)

### Open app, new build published while it is open (no reopen)
Installed copy is controlled by its service worker: true
Before: v0.1.3 · fdedfd; next build e9f2567145fb
✔ an open app picked up the new build by itself, no reopen (v0.1.3 · e9f256, 1168 ms)

**All upgrade checks passed**
