// Checks that the offline file list, manifest and HTML point at files that exist, and that nothing phones home.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

test("sw.js file list is up to date and every file exists", () => {
  execFileSync(process.execPath, [new URL("scripts/precache.mjs", root).pathname, "--check"]);
  const list = JSON.parse(read("sw.js").match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]);
  for (const f of list.filter((f) => f !== "./")) assert.ok(existsSync(new URL(f, root)), f);
  for (const must of ["index.html", "js/app.js", "js/crisis.js", "js/llm-worker.js", "vendor/web-llm/index.js", "manifest.webmanifest", "icons/apple-touch-icon.png", "css/app.css"]) {
    assert.ok(list.includes(must), `${must} must be saved for offline use`);
  }
});

test("updates apply themselves: build id matches the service worker, version is visible, update code is in place", () => {
  const sw = read("sw.js"); const build = read("js/build.js"); const app = read("js/app.js"); const html = read("index.html");
  const swV = /const VERSION = "([^"]+)"/.exec(sw)[1];
  assert.equal(/BUILD = "([^"]+)"/.exec(build)[1], swV, "js/build.js and sw.js must carry the same id");
  assert.match(sw, /skipWaiting\(\)/); assert.match(sw, /clients\.claim\(\)/);
  assert.doesNotMatch(sw, /client\.navigate\(/, "only the page reloads (once per build); the worker never reloads windows: no ping-pong");
  assert.match(sw, /type === "version"/);
  assert.match(app, /updateViaCache: "none"/); assert.match(app, /reg\.update\(\)/); assert.match(app, /controllerchange/); assert.match(app, /visibilitychange/);
  assert.match(app, /cache: "no-store"/);
  assert.ok(html.includes('id="ver"'), "the version is shown in the header");
  assert.ok(JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]).includes("js/build.js"));
});

test("manifest and index.html are set up for the iPhone home screen", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "./");
  for (const i of m.icons) assert.ok(existsSync(new URL(i.src, root)), i.src);
  const html = read("index.html");
  for (const s of ["apple-mobile-web-app-capable", "apple-touch-icon", "viewport-fit=cover", 'rel="manifest"', "Content-Security-Policy"]) assert.ok(html.includes(s), s);
  assert.ok(!/https?:\/\/(?!huggingface|\*\.|raw\.githubusercontent)/.test(html.replace(/<meta http-equiv[^>]+>/, "")), "no external URLs in index.html");
});

test("no analytics, trackers or CDN code, no outside requests in our own code", () => {
  for (const f of ["index.html", "js/app.js", "js/llm.js", "js/store.js", "js/crisis.js", "js/prompts.js", "sw.js"]) {
    const src = read(f);
    assert.ok(!/google-analytics|gtag\(|googletagmanager|plausible|sentry|cdn\.jsdelivr|unpkg\.com|sendBeacon/i.test(src), f);
    assert.ok(!/fetch\(\s*["'`]https?:/.test(src), `${f} must not fetch outside URLs`);
  }
});

test("the privacy promise: no personal data in the repo files", () => {
  const files = ["README.md", "index.html", "manifest.webmanifest", ...readdirSync(new URL("js/", root)).map((f) => `js/${f}`)];
  for (const f of files) assert.ok(!/\b(ari|selvi|geneva|genève|1[45]\s?(years|ans|jahre)|age[sd]? 1[45])\b/i.test(read(f).replace(/ari1selvi1-rgb/gi, "")), `${f} mentions personal details`);
});

test("no crash loops: the AI never starts at launch, reloads are rationed, a crash note leads to safe mode, ?safe=1 exists", () => {
  const app = read("js/app.js"); const llm = read("js/llm.js"); const html = read("index.html"); const sw = read("sw.js");
  assert.doesNotMatch(app, /shouldAutoLoad|maybeReloadInBackground/, "no model load at launch or on resume");
  const init = app.slice(app.indexOf("async function init()"), app.indexOf("function showSafeMode"));
  assert.doesNotMatch(init, /startModel\(/, "init() never starts the model");
  assert.match(app, /function mayAutoReload/); assert.match(app, /r\.from === BUILD/, "one automatic reload per build");
  assert.match(app, /lastRunCrashed\(\)/); assert.match(llm, /crumbSet\(wantedId, "load"\)/); assert.match(llm, /crumbSet\(want, "answer"\)/);
  assert.match(llm, /context_window_size: 4096/);
  assert.ok(html.indexOf('src="js/boot.js"') > 0 && html.indexOf('src="js/boot.js"') < html.indexOf('src="js/app.js"'), "boot.js runs before the app");
  assert.match(read("js/boot.js"), /safe\.html/);
  assert.ok(JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]).includes("safe.html"));
  assert.match(sw, /safe\.html/, "the worker sends the rescue page from the network, not the cached app");
});
