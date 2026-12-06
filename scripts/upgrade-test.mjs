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
  for (const f of ["index.html", "manifest.webmanifest", "sw.js", "css", "js", "icons", "vendor", "scripts", "package.json"]) cpSync(join(repo, f), join(dir, f), { recursive: true });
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

// A and B: older released builds, one reopen of the app
for (const [commit, label] of [["b57dec6", "0.1.0 (first release)"], ["4805722", "0.1.1 (first fix)"]]) {
  const old = checkout(commit, `old-${commit}`);
  const { ctx, page } = await openInstalled(old, `Installed ${label} → current`);
  say(`Before: header = ${await versionText(page)}; app version in code = ${appVersionOf(old)}`);
  await page.screenshot({ path: join(OUT, `upgrade-${commit}-before.png`), timeout: 20000 }).catch((e) => say(`(screenshot skipped: ${e.message.split("\n")[0]})`));
  siteRoot = NEW; // the new version is published
  await page.reload({ waitUntil: "domcontentloaded" }); // the user reopens the app ONCE
  const took = await waitVersion(page, newBuild.slice(0, 6));
  check(took >= 0, `${label}: after ONE reopen the app updated itself to v${newVer} (${await versionText(page)}${took >= 0 ? `, ${took} ms` : ""})`);
  const swBuild = await page.evaluate(async () => { const c = navigator.serviceWorker.controller; if (!c) return null; return new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data?.version); c.postMessage({ type: "version" }, [ch.port2]); setTimeout(() => res(null), 2000); }); });
  check(swBuild === newBuild, `${label}: the service worker running is the new one (${swBuild})`);
  const caches = await page.evaluate(() => caches.keys());
  check(caches.length === 1 && caches[0].endsWith(newBuild), `${label}: old caches are gone (${caches.join(", ")})`);
  await page.screenshot({ path: join(OUT, `upgrade-${commit}-after.png`), timeout: 20000 }).catch((e) => say(`(screenshot skipped: ${e.message.split("\n")[0]})`));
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
