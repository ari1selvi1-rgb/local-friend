// Does an INSTALLED older copy of the app replace itself? Serves the old build exactly like GitHub Pages does
// (Cache-Control: max-age=600 on every file, including sw.js), lets its service worker install, then swaps the files
// on the server and checks the open app updates without anybody clearing anything.
//   node scripts/upgrade-test.mjs                      old builds from git history -> the current working tree
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const TMP = `/tmp/friend-upgrade-${Date.now()}`;
mkdirSync(TMP, { recursive: true });
const OUT = join(repo, "docs", "real-test");
mkdirSync(OUT, { recursive: true });
const LOG = join(OUT, "upgrade-transcript.md");
writeFileSync(LOG, `# Upgrade test transcript\n\nRun: ${new Date().toISOString()}\n\nServer sends \`Cache-Control: max-age=600\` on every file, like GitHub Pages.\n\n`);
const say = (s) => { console.log(s); appendFileSync(LOG, `${s}\n`); };
let failures = 0;
const check = (ok, what) => { say(`${ok ? "✔" : "✖"} ${what}`); if (!ok) failures++; };

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png" };
let siteRoot = null;
const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    path = normalize(path).replace(/^(\.\.[/\\])+/, "");
    let file = join(siteRoot, path);
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "public, max-age=600" });
    res.end(body);
  } catch { res.writeHead(404).end("Not found"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://localhost:${server.address().port}/`;

function checkout(commit, name) {
  const dir = join(TMP, name);
  mkdirSync(dir, { recursive: true });
  const tar = execFileSync("git", ["-C", repo, "archive", commit], { maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", dir], { input: tar });
  return dir;
}
function currentTree(name) {
  const dir = join(TMP, name);
  mkdirSync(dir, { recursive: true });
  for (const f of ["index.html", "safe.html", "manifest.webmanifest", "sw.js", "css", "js", "icons", "vendor", "scripts", "package.json"]) cpSync(join(repo, f), join(dir, f), { recursive: true });
  return dir;
}
const buildOf = (dir) => /BUILD = "([^"]+)"/.exec(readFileSync(join(dir, "js/build.js"), "utf8"))?.[1];
const appVersionOf = (dir) => /APP_VERSION = "([^"]+)"/.exec(readFileSync(join(dir, "js/app.js"), "utf8"))?.[1];

const iPhone = {
  viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
};
const browser = await chromium.launch({ executablePath: CHROME });

async function openInstalled(dir, label) {
  siteRoot = dir;
  const ctx = await browser.newContext(iPhone);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  if (process.env.DEBUG) { page.on("framenavigated", (f) => f === page.mainFrame() && console.log("  nav", f.url())); page.on("console", (m) => console.log("  console", m.text().slice(0, 160))); page.on("pageerror", (e) => console.log("  pageerror", e.message)); }
  await page.goto(`${url}?mock-ai`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: "domcontentloaded" }); // now the service worker serves the app, like an installed copy
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  say(`\n### ${label}\nInstalled copy is controlled by its service worker: ${controlled}`);
  return { ctx, page };
}
async function versionText(page) { return (await page.locator("#ver").count()) ? (await page.textContent("#ver")).trim() : "(no version shown)"; }
async function waitVersion(page, want, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if ((await versionText(page)).includes(want)) return Date.now() - t0; } catch { /* navigating */ }
    await page.waitForTimeout(250);
  }
  return -1;
}

const NEW = currentTree("new");
const newBuild = buildOf(NEW), newVer = appVersionOf(NEW);
say(`Current tree: v${newVer} build ${newBuild}`);

// A, B, D: older released builds. Count every page load so a reload loop cannot hide.
for (const [commit, label, maxOpens] of [["b57dec6", "0.1.0", 2], ["4805722", "0.1.1", 2], ["2fa9ae2", "0.1.3", 1], ["7b01357", "0.1.4", 1]]) {
  const old = checkout(commit, `old-${commit}`);
  const { ctx, page } = await openInstalled(old, `Installed ${label} → current`);
  say(`Before: header = ${await versionText(page)}; app version in code = ${appVersionOf(old)}`);
  await page.screenshot({ path: join(OUT, `upgrade-${commit}-before.png`), timeout: 20000 }).catch((e) => say(`(screenshot skipped: ${e.message.split("\n")[0]})`));
  let loads = 0;
  page.on("load", () => { loads += 1; });
  siteRoot = NEW; // the new version is published
  let opens = 0, took = -1;
  while (opens < maxOpens && took < 0) {
    opens += 1;
    await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); // the user opens the app
    took = await waitVersion(page, newBuild.slice(0, 6), 15000);
  }
  check(took >= 0, `${label}: updated itself to v${newVer} after ${opens} open(s) by the user (${await versionText(page)})`);
  loads = 0;
  await page.waitForTimeout(20000); // then leave it alone: nothing may reload any more
  check(loads === 0, `${label}: no further reloads in the 20 s after updating (counted ${loads})`);
  const swBuild = await page.evaluate(async () => { const c = navigator.serviceWorker.controller; if (!c) return null; return new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data?.version); c.postMessage({ type: "version" }, [ch.port2]); setTimeout(() => res(null), 2000); }); });
  check(swBuild === newBuild, `${label}: the service worker running is the new one (${swBuild})`);
  const caches = await page.evaluate(() => caches.keys());
  check(caches.length === 1 && caches[0].endsWith(newBuild), `${label}: old caches are gone (${caches.join(", ")})`);
  await page.screenshot({ path: join(OUT, `upgrade-${commit}-after.png`), timeout: 20000 }).catch((e) => say(`(screenshot skipped: ${e.message.split("\n")[0]})`));
  await ctx.close();
}

// F: an older release that stays OPEN (no reopen) while the new version is published: coming back to it is enough.
for (const [commit, label] of [["2fa9ae2", "0.1.3"], ["7b01357", "0.1.4"]]) {
  const old = checkout(commit, `open-${commit}`);
  const { ctx, page } = await openInstalled(old, `Installed ${label}, left open, new version published (no reopen)`);
  await page.evaluate(async () => {
    // a chat and a note made in the old version must survive the update
    const db = await new Promise((res, rej) => { const r = indexedDB.open("local-friend", 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res) => { const tx = db.transaction(["notes", "chats"], "readwrite"); tx.objectStore("notes").put({ id: "n1", text: "I play football", createdAt: 1 }); tx.objectStore("chats").put({ id: "c1", title: "old chat", createdAt: 1, updatedAt: 1, messages: [{ role: "user", text: "hello from the old version", ts: 1 }] }); tx.oncomplete = res; });
    db.close();
  });
  const before = await versionText(page);
  let loads = 0;
  page.on("load", () => { loads += 1; });
  siteRoot = NEW;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the user comes back to the app
  const took = await waitVersion(page, newBuild.slice(0, 6), 40000);
  check(took >= 0, `${label} left open: picked up v${newVer} by itself (${before} → ${await versionText(page)}${took >= 0 ? `, ${took} ms` : ""})`);
  const loadsAtUpdate = loads;
  await page.waitForTimeout(15000);
  check(loads === loadsAtUpdate && loadsAtUpdate <= 2, `${label} left open: no reload loop (${loadsAtUpdate} reload(s) to update, then none)`);
  await page.waitForSelector("body[data-ready='1']", { timeout: 30000 });
  await page.evaluate(() => document.querySelector(".tab[data-tab='me']").click()); // DOM clicks: the first-run note may cover the screen
  const keep = await page.evaluate(() => ({ notes: document.querySelector("#notes")?.textContent || "", tools: !!document.querySelector("#tab-tools") }));
  check(/I play football/.test(keep.notes) && keep.tools, `${label} left open: About me from the old version is still there and the new Tools tab exists`);
  await page.evaluate(() => { document.querySelector(".tab[data-tab='chat']").click(); document.getElementById("openHistory").click(); });
  await page.waitForFunction(() => document.querySelectorAll("#historyList li").length > 0, null, { timeout: 5000 }).catch(() => {});
  check(/old chat/.test(await page.textContent("#historyList").catch(() => "")), `${label} left open: chats from the old version are still in History`);
  await page.screenshot({ path: join(OUT, `upgrade-open-${commit}-after.png`), timeout: 20000 }).catch(() => {});
  await ctx.close();
}

// E: a broken deploy (the server's sw.js never matches the app files): the app must NOT reload in a loop.
{
  const cur = currentTree("loop");
  const { ctx, page } = await openInstalled(cur, "Broken deploy: server sw.js always newer than the app files");
  let loads = 0;
  page.on("load", () => { loads += 1; });
  await ctx.route("**/sw.js", async (route) => {
    const body = readFileSync(join(cur, "sw.js"), "utf8").replace(/const VERSION = "[^"]+"/, `const VERSION = "ffff${Date.now().toString(16).slice(-8)}"`);
    route.fulfill({ status: 200, contentType: "text/javascript", body, headers: { "cache-control": "no-store" } });
  });
  for (let i = 0; i < 4; i++) { await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))).catch(() => {}); await page.waitForTimeout(9000); }
  check(loads <= 1, `broken deploy: at most one automatic reload in 36 s of update checks (counted ${loads})`);
  check(await page.evaluate(() => !!document.querySelector("#ver")).catch(() => false), "…and the app is still usable");
  await ctx.close();
}

// C: a copy that stays open (no reopen) when a newer build is published
{
  const cur = currentTree("cur");
  const { ctx, page } = await openInstalled(cur, "Open app, new build published while it is open (no reopen)");
  const before = await versionText(page);
  const next = currentTree("next");
  appendFileSync(join(next, "css/app.css"), "\n/* next build */\n");
  // precache.mjs works on the tree it lives in: run the copy that sits in the temp tree
  cpSync(join(repo, "scripts"), join(next, "scripts"), { recursive: true });
  execFileSync(process.execPath, [join(next, "scripts/precache.mjs")], { stdio: "ignore" });
  const nextBuild = buildOf(next);
  say(`Before: ${before}; next build ${nextBuild}`);
  siteRoot = next;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the user comes back to the app
  const took = await waitVersion(page, nextBuild.slice(0, 6), 40000);
  check(took >= 0, `an open app picked up the new build by itself, no reopen (${await versionText(page)}${took >= 0 ? `, ${took} ms` : ""})`);
  await ctx.close();
}

await browser.close();
server.close();
rmSync(TMP, { recursive: true, force: true });
say(failures ? `\n**${failures} check(s) FAILED**` : "\n**All upgrade checks passed**");
process.exit(failures ? 1 : 0);
