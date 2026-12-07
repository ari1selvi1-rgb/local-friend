# Upgrade test transcript

Run: 2026-12-07T06:41:53.553Z

Server sends `Cache-Control: max-age=600` on every file, like GitHub Pages.

Current tree: v0.2.0 build 36d5fa6b05e0

### Installed 0.1.0 → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.0
✔ 0.1.0: updated itself to v0.2.0 after 2 open(s) by the user (v0.2.0 · 36d5fa)
✔ 0.1.0: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.0: the service worker running is the new one (36d5fa6b05e0)
✔ 0.1.0: old caches are gone (local-friend-app-36d5fa6b05e0)

### Installed 0.1.1 → current
Installed copy is controlled by its service worker: true
Before: header = (no version shown); app version in code = 0.1.1
✔ 0.1.1: updated itself to v0.2.0 after 2 open(s) by the user (v0.2.0 · 36d5fa)
✔ 0.1.1: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.1: the service worker running is the new one (36d5fa6b05e0)
✔ 0.1.1: old caches are gone (local-friend-app-36d5fa6b05e0)

### Installed 0.1.3 → current
Installed copy is controlled by its service worker: true
Before: header = v0.1.3 · fdedfd; app version in code = 0.1.3
✔ 0.1.3: updated itself to v0.2.0 after 1 open(s) by the user (v0.2.0 · 36d5fa)
✔ 0.1.3: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.3: the service worker running is the new one (36d5fa6b05e0)
✔ 0.1.3: old caches are gone (local-friend-app-36d5fa6b05e0)

### Installed 0.1.4 → current
Installed copy is controlled by its service worker: true
Before: header = v0.1.4 · 5910f0; app version in code = 0.1.4
✔ 0.1.4: updated itself to v0.2.0 after 1 open(s) by the user (v0.2.0 · 36d5fa)
✔ 0.1.4: no further reloads in the 20 s after updating (counted 0)
✔ 0.1.4: the service worker running is the new one (36d5fa6b05e0)
✔ 0.1.4: old caches are gone (local-friend-app-36d5fa6b05e0)

### Installed 0.1.3, left open, new version published (no reopen)
Installed copy is controlled by its service worker: true
✔ 0.1.3 left open: picked up v0.2.0 by itself (v0.1.3 · fdedfd → v0.2.0 · 36d5fa, 1423 ms)
✔ 0.1.3 left open: no reload loop (1 reload(s) to update, then none)
✔ 0.1.3 left open: About me from the old version is still there and the new Tools tab exists
✔ 0.1.3 left open: chats from the old version are still in History

### Installed 0.1.4, left open, new version published (no reopen)
Installed copy is controlled by its service worker: true
✔ 0.1.4 left open: picked up v0.2.0 by itself (v0.1.4 · 5910f0 → v0.2.0 · 36d5fa, 1393 ms)
✔ 0.1.4 left open: no reload loop (1 reload(s) to update, then none)
✔ 0.1.4 left open: About me from the old version is still there and the new Tools tab exists
✔ 0.1.4 left open: chats from the old version are still in History

### Broken deploy: server sw.js always newer than the app files
Installed copy is controlled by its service worker: true
✔ broken deploy: at most one automatic reload in 36 s of update checks (counted 1)
✔ …and the app is still usable

### Open app, new build published while it is open (no reopen)
Installed copy is controlled by its service worker: true
Before: v0.2.0 · 36d5fa; next build 53773430ad52
✔ an open app picked up the new build by itself, no reopen (v0.2.0 · 537734, 1389 ms)

**All upgrade checks passed**
