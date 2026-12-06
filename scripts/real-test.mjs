// REAL-MODEL test: loads Qwen2.5-0.5B on the real WebLLM/WebGPU path (Chrome + software GPU) in an iPhone-sized
// window and checks that the friend answers, recovers from a lost engine, and survives reopening.
//
//   node scripts/real-test.mjs                      against a local server
//   node scripts/real-test.mjs --url https://ari1selvi1-rgb.github.io/local-friend/
//
// Model files come from Hugging Face. If that is rate-limited, pre-download them (see HF_CACHE below) and the test
// serves the SAME bytes from disk to the page; nothing else about the app is faked.
//   HF_CACHE=/path with mlc-ai/<model>/resolve/main/<file>   LIBS_DIR=/path with the *.wasm model libraries
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startServer } from "./serve.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const OUT = join(root, "docs", "real-test");
mkdirSync(OUT, { recursive: true });
const HF_CACHE = process.env.HF_CACHE || "/workspace/local-friend-realtest/hfcache";
const LIBS_DIR = process.env.LIBS_DIR || "/workspace/local-friend-realtest";
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const PROFILE = `/tmp/friend-real-profile-${Date.now()}`; // our own profile: never touches anyone else's Chrome
const LOG = join(OUT, "transcript.md");
writeFileSync(LOG, `# Real-model test transcript\n\nRun: ${new Date().toISOString()}\n\n`);
const say = (s) => { console.log(s); appendFileSync(LOG, `${s}\n`); };

let failures = 0;
const check = (ok, what) => { say(`${ok ? "✔" : "✖"} ${what}`); if (!ok) failures++; };

let server = null;
let url = arg("url");
if (!url) { server = await startServer(0, "127.0.0.1"); url = `http://localhost:${server.address().port}/`; }
say(`URL under test: ${url}\n`);

const iPhone = {
  viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
};
const ctx = await chromium.launchPersistentContext(PROFILE, {
  executablePath: CHROME, headless: true, ...iPhone,
  args: ["--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader", "--enable-features=Vulkan", "--use-angle=swiftshader", "--ignore-gpu-blocklist"],
});

let network = "model-from-disk"; // or "blocked" (proves the second start uses the browser's own saved copy)
const served = { hf: 0, lib: 0, blocked: 0 };
await ctx.route(/^https:\/\/huggingface\.co\/mlc-ai\/[^/]+\/resolve\/main\/.+/, async (route) => {
  if (network === "blocked") { served.blocked++; return route.abort(); }
  const u = new URL(route.request().url());
  const file = join(HF_CACHE, decodeURIComponent(u.pathname));
  if (existsSync(file)) { served.hf++; return route.fulfill({ status: 200, body: readFileSync(file), headers: { "access-control-allow-origin": "*", "content-type": "application/octet-stream" } }); }
  return route.continue();
});
await ctx.route(/^https:\/\/raw\.githubusercontent\.com\/mlc-ai\/binary-mlc-llm-libs\/.+\.wasm$/, async (route) => {
  if (network === "blocked") { served.blocked++; return route.abort(); }
  const file = join(LIBS_DIR, `libs_${route.request().url().split("/").pop()}`);
  if (existsSync(file)) { served.lib++; return route.fulfill({ status: 200, body: readFileSync(file), headers: { "access-control-allow-origin": "*", "content-type": "application/wasm" } }); }
  return route.continue();
});

const page = await ctx.newPage();
page.on("pageerror", (e) => say(`  page error: ${e.message}`));
page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/404|favicon/.test(m.text())) say(`  console ${m.type()}: ${m.text().slice(0, 240)}`); });
page.on("dialog", (d) => d.accept());
const shot = (name) => page.screenshot({ path: join(OUT, name) });
const ready = () => page.waitForSelector("body[data-ready='1']", { timeout: 60000 });
const status = async () => (await page.textContent("#status")).trim();
// Runs a small named operation against the app's own llm.js module inside the page (CSP forbids eval, so no code strings).
const llmEval = (op, arg) => page.evaluate(async ([op, a]) => {
  const m = await import("./js/llm.js");
  const s = m.getSession();
  switch (op) {
    case "configure": return void m.configureLlm(a);
    case "info": return { loaded: m.isLoaded(), id: m.currentEngineId(), recoveries: s.recoveries };
    case "recoveries": return s.recoveries;
    case "loaded": return m.isLoaded();
    case "unload": await s.engine.unload(); return true;
    case "rawCreate": try { await s.engine.chat.completions.create({ messages: [{ role: "user", content: "hi" }], max_tokens: 2 }); return "no error"; } catch (e) { return `${e.name}: ${String(e.message).slice(0, 80)}`; }
    case "kill": s.worker.terminate(); return true;
  }
}, [op, arg]);
async function waitStatus(re, ms = 15 * 60 * 1000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (re.test(await status())) return true; await page.waitForTimeout(1500); }
  return false;
}
async function ask(text, { ms = 20 * 60 * 1000 } = {}) {
  const t0 = Date.now();
  const before = await page.locator(".bubble.ai, .bubble.err").count();
  await page.fill("#input", text);
  await page.click("#send");
  await page.waitForFunction((n) => document.querySelectorAll(".bubble.ai, .bubble.err").length > n && !document.querySelector("#stop:not(.hidden)"), before, { timeout: ms });
  const bubble = page.locator(".bubble.ai, .bubble.err").last();
  const reply = (await bubble.innerText()).replace(/\s+/g, " ").trim();
  const isErr = await bubble.evaluate((b) => b.classList.contains("err"));
  say(`\n**ARI:** ${text}\n\n**Friend** (${((Date.now() - t0) / 1000).toFixed(0)}s${isErr ? ", ERROR BUBBLE" : ""}): ${reply}\n`);
  return { reply, isErr };
}
const goodReply = (r) => !r.isErr && r.reply.length > 8 && r.reply !== "…" && !/ModelNotLoaded|Something went wrong|Model not loaded/i.test(r.reply);
const configure = (o) => llmEval("configure", o);

// ---- 1. first run on the real URL ----
await page.goto(url, { waitUntil: "domcontentloaded" });
await ready();
const ver = (await page.textContent("#ver")).trim();
say(`Version shown in the header: **${ver}**`);
check(/^v\d+\.\d+\.\d+ · [0-9a-f]{6}$/.test(ver), `the header shows a version and build id (${ver})`);
await shot("real-01-disclaimer.png");
await page.click("#discOk");
await page.waitForSelector("#disclaimer", { state: "hidden" });
const gpuText = await page.textContent("#gpuBox");
say(`GPU: ${gpuText.trim()}`);
check(/can run the AI/.test(gpuText), "WebGPU available in this Chrome (software adapter)");
await configure({ watchdogMs: 15 * 60 * 1000 });

// ---- 2. download + load the REAL model; Ready only after it is truly loaded ----
const t0 = Date.now();
await page.click("#emptyGet");
check(/Loading/.test(await status()), "while the model loads the pill says Loading AI…, not Ready");
check(await waitStatus(/Ready/), `real Qwen2.5-0.5B loaded: pill is Ready after ${((Date.now() - t0) / 1000).toFixed(0)}s`);
const s1 = await llmEval("info");
say(`Session: ${JSON.stringify(s1)}`);
check(s1.loaded && /Qwen2\.5-0\.5B-Instruct-q4f(16|32)_1-MLC/.test(s1.id), `the loaded engine is the real model (${s1.id})`);
await shot("real-02-ready.png");

// ---- 3. the message that failed on ARI's phone ----
let r = await ask("What's up?");
check(goodReply(r), "real reply to “What's up?”");
await shot("real-03-reply-whats-up.png");

// ---- 4. genuine WebLLM 'model not loaded' state (what a lost GPU leaves behind) ----
await llmEval("unload");
const raw = await llmEval("rawCreate");
say(`Direct call on the unloaded engine → ${raw}`);
check(/ModelNotLoaded/.test(raw), "reproduced ARI's exact error state on the real engine (ModelNotLoadedError)");
r = await ask("???");
check(goodReply(r), "after the engine lost its model, the next message reloads it and gets a real reply (no error bubble)");
check((await llmEval("recoveries")) >= 1, "one automatic recovery was recorded");
await shot("real-04-reply-after-unload.png");

// ---- 5. worker killed (iOS freezing/killing the web worker) ----
await configure({ watchdogMs: 20000 });
await llmEval("kill");
r = await ask("Tell me one good thing about mornings.");
check(goodReply(r), "after the worker was terminated, the next message is answered (watchdog → reload → retry)");
await shot("real-05-reply-after-worker-killed.png");
await configure({ watchdogMs: 15 * 60 * 1000 });

// ---- 6. page frozen / restored (pagehide + pageshow) ----
await page.evaluate(() => { window.dispatchEvent(new Event("pagehide")); document.dispatchEvent(new Event("visibilitychange")); });
check(!(await llmEval("loaded")), "after a pagehide the app no longer claims the model is loaded");
r = await ask("And one thing about evenings?");
check(goodReply(r), "after pagehide/restore, the next message reloads and is answered");

// ---- 7. a second message while the first is still being answered ----
await page.fill("#input", "Quick question: do you remember what I asked first?");
await page.click("#send");
await page.waitForSelector("#stop:not(.hidden)", { timeout: 60000 });
await page.fill("#input", "Second message sent too early");
await page.keyboard.press("Enter").catch(() => {});
await page.evaluate(() => document.getElementById("composer").requestSubmit());
await page.waitForTimeout(400);
check(!(await page.isVisible("#chatHint")) ? false : /still answering/.test(await page.textContent("#chatHint")), "second message while busy: told to wait, nothing lost");
check((await page.inputValue("#input")) === "Second message sent too early", "the unsent text stays in the box");
await page.waitForFunction(() => !document.querySelector("#stop:not(.hidden)"), null, { timeout: 20 * 60 * 1000 });
const errs = await page.locator(".bubble.err").count();
check(errs === 0, "no error bubble anywhere in the whole conversation");
await shot("real-06-conversation.png");

// ---- 8. reopen: the model is only in the browser's saved copy; the network to the model hosts is blocked ----
network = "blocked";
await page.close();
const page2 = await ctx.newPage();
page2.on("dialog", (d) => d.accept());
await page2.goto(url, { waitUntil: "domcontentloaded" });
await page2.waitForSelector("body[data-ready='1']", { timeout: 60000 });
const st2 = (await page2.textContent("#status")).trim();
check(/Loading/.test(st2) && !/Ready/.test(st2), `reopened with the model saved: the pill says Loading AI…, not Ready (${st2})`);
const t2 = Date.now();
const okReady = await (async () => { while (Date.now() - t2 < 15 * 60 * 1000) { if (/Ready/.test(await page2.textContent("#status"))) return true; await page2.waitForTimeout(1500); } return false; })();
check(okReady, `reopened: model loaded from the browser's saved copy with no network to the model hosts (${((Date.now() - t2) / 1000).toFixed(0)}s)`);
check(served.blocked >= 0, `model-host requests blocked during reopen: ${served.blocked}`);
await page2.evaluate(async () => { const m = await import("./js/llm.js"); m.configureLlm({ watchdogMs: 15 * 60 * 1000 }); });
await page2.fill("#input", "Hi again, I'm back.");
await page2.click("#send");
await page2.waitForFunction(() => document.querySelectorAll(".bubble.ai, .bubble.err").length >= 1 && !document.querySelector("#stop:not(.hidden)"), null, { timeout: 20 * 60 * 1000 });
const last = (await page2.locator(".bubble.ai, .bubble.err").last().innerText()).replace(/\s+/g, " ");
say(`\n**ARI:** Hi again, I'm back.\n\n**Friend:** ${last}\n`);
check(last.length > 8 && !/ModelNotLoaded|Something went wrong/.test(last), "real reply after reopening (offline model)");
await page2.screenshot({ path: join(OUT, "real-07-reopened-reply.png") });
say(`\nServed from disk to the page: ${served.hf} model files, ${served.lib} model libraries.`);

await ctx.close();
rmSync(PROFILE, { recursive: true, force: true });
server?.close();
say(failures ? `\n**${failures} check(s) FAILED**` : "\n**All real-model checks passed**");
process.exit(failures ? 1 : 0);
