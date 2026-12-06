# Upgrade test transcript

Run: 2026-12-06T12:33:31.190Z

Server sends `Cache-Control: max-age=600` on every file, like GitHub Pages.

Current tree: v0.1.2 build 5fed857f27d6

### Installed 0.1.0 (first release) → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.0
✔ 0.1.0 (first release): after ONE reopen the app updated itself to v0.1.2 (v0.1.2 · 5fed85, 2822 ms)
✔ 0.1.0 (first release): the service worker running is the new one (5fed857f27d6)
✔ 0.1.0 (first release): old caches are gone (local-friend-app-5fed857f27d6)

### Installed 0.1.1 (first fix) → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.1
✔ 0.1.1 (first fix): after ONE reopen the app updated itself to v0.1.2 (v0.1.2 · 5fed85, 2821 ms)
✔ 0.1.1 (first fix): the service worker running is the new one (5fed857f27d6)
✔ 0.1.1 (first fix): old caches are gone (local-friend-app-5fed857f27d6)

### Open app, new build published while it is open (no reopen)
Installed copy is controlled by its service worker: true
Before: v0.1.2 · 5fed85; next build 671e0966d0ed
✔ an open app picked up the new build by itself, no reopen (v0.1.2 · 671e09, 1159 ms)

**All upgrade checks passed**
