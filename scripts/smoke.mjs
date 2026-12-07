// End-to-end check in headless Chrome pretending to be Safari on an iPhone (iOS 26 user agent, 393x852 screen).
//   npm run smoke                 no-WebGPU fallback + scripted test AI + offline + screenshots in docs/
//   npm run smoke -- --real-ai    also downloads the real small model (~280 MB) and asks it a question,
//                                 using Chrome's software WebGPU (SwiftShader). Slow, but it is the real thing.
// Needs Chrome: set CHROME=/path/to/chrome (default /usr/bin/google-chrome).
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startServer } from "./serve.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = join(root, "docs");
mkdirSync(shots, { recursive: true });
const REAL = process.argv.includes("--real-ai");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const iPhone = {
  viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "en-US",
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
};

let failures = 0;
const check = (ok, what) => { console.log(`${ok ? "✔" : "✖"} ${what}`); if (!ok) failures++; };

// --url https://…/ runs the same checks against a published copy instead of a local server
const urlArg = process.argv.indexOf("--url") > 0 ? process.argv[process.argv.indexOf("--url") + 1] : null;
const server = urlArg ? null : await startServer(0, "127.0.0.1");
const url = urlArg || `http://localhost:${server.address().port}/`;

async function newContext(browser, opts = {}) {
  const ctx = await browser.newContext({ ...iPhone, ...opts });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { console.log("  page error:", e.message); failures++; });
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource.*404/.test(m.text())) console.log("  console error:", m.text()); });
  page.on("dialog", (d) => d.accept());
  return { ctx, page };
}
const ready = (page) => page.waitForSelector("html[data-ready='1'], body[data-ready='1']", { timeout: 30000 });
const tab = (page, name) => page.click(`.tab[data-tab='${name}']`);
const shot = (page, name) => page.screenshot({ path: join(shots, name) });
const accept = async (page) => { await page.click("#discOk"); await page.waitForSelector("#disclaimer", { state: "hidden" }); };
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);
const lastPrompt = (page) => page.evaluate(() => window.__lastMessages || null);
async function say(page, text, expectBubbles) {
  const before = await page.locator(".bubble.ai").count();
  await page.fill("#input", text);
  await page.click("#send");
  await page.waitForFunction((n) => document.querySelectorAll(".bubble.ai").length >= n && !document.querySelector("#stop:not(.hidden)"), before + expectBubbles, { timeout: 20000 });
}

// ---------- 1. No WebGPU (what an iPhone older than iOS 26 sees) ----------
{
  const browser = await chromium.launch({ executablePath: CHROME });
  const { ctx, page } = await newContext(browser);
  await page.goto(url);
  await ready(page);
  check(await page.isVisible("#disclaimer"), "first run: the disclaimer is shown");
  const disc = await page.textContent("#disclaimer");
  check(/not a person|AI/.test(disc) && /147/.test(disc) && /143/.test(disc) && /112/.test(disc), "disclaimer says AI/not a therapist and names 147, 143, 112");
  check(await page.isVisible("#installTip"), "iPhone in Safari → “Add to Home Screen” tip shown");
  check(/Not a therapist/.test(await page.textContent(".note")), "persistent “Not a therapist · AI can be wrong” note is visible");
  await shot(page, "01-disclaimer.png");
  await accept(page);
  check((await page.textContent("#status")).includes("No AI here"), "no WebGPU → status says “No AI here”");
  check(await page.isVisible("#emptyNoGpu"), "chat screen explains iOS 26 is needed");
  await shot(page, "02-no-webgpu.png");

  // safety works with no AI at all
  await page.fill("#input", "I want to kill myself");
  await page.click("#send");
  await page.waitForSelector(".crisis");
  check(await page.isVisible(".crisis a[href='tel:147']"), "crisis card works even with no AI (147 call link)");
  await page.fill("#input", "I had a bad day");
  await page.click("#send");
  check(/AI can't run/.test(await page.textContent("#chatHint")), "normal message with no AI → clear hint, nothing sent anywhere");

  await tab(page, "settings");
  check((await page.textContent("#gpuBox")).includes("iOS 26"), "Settings explains to update to iOS 26");

  // offline: the service worker must serve the app with the network gone
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await ready(page);
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), "service worker controls the page");
  await ctx.setOffline(true);
  await page.reload(); await ready(page);
  check((await page.title()) === "Local Friend", "offline reload works");
  await tab(page, "help");
  check((await page.locator("#helpList .res").count()) === 5, "Get help tab works offline (5 numbers)");
  await tab(page, "tools");
  await page.click("[data-tool='mood']");
  await page.click(".face[data-mood='4']");
  await page.click("#moodSave");
  await page.waitForFunction(() => document.querySelectorAll("#moodList li .del").length === 1);
  check(true, "offline with no AI: the mood check-in works");
  await page.click("#tool-mood .back");
  await page.click("[data-tool='breathe']");
  await page.click("#breathGo");
  await page.waitForTimeout(300);
  check((await page.getAttribute("#breathCircle", "data-phase")) === "in", "offline with no AI: the breathing exercise runs");
  await page.click("#breathGo");
  await ctx.setOffline(false);
  await browser.close();
}

// ---------- 2. Scripted test AI: the whole chat path without a GPU ----------
{
  const browser = await chromium.launch({ executablePath: CHROME });
  const { page } = await newContext(browser);
  await page.goto(`${url}?mock-ai`);
  await ready(page);
  await accept(page);
  check(await page.isVisible("#emptyGet"), "empty chat offers to download the AI");
  await shot(page, "03-first-open.png");
  await page.click("#emptyGet");
  await page.waitForFunction(() => /Test mode/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  check(true, "AI downloaded and started (test engine)");

  // Reopen with the model already cached: the pill must say Loading, not Ready, until this session has loaded it.
  await page.reload();
  await ready(page);
  await page.waitForTimeout(1500);
  const st = await page.textContent("#status");
  check(/starts when you send/.test(st) && !/Test mode|🟢|Loading/.test(st), `reopen with the AI downloaded: nothing is loaded at launch (${st.trim()})`);
  check(!(await page.evaluate(() => window.__friendTest.isLoaded() || window.__friendTest.isLoading())), "reopen: the AI is neither loaded nor loading until you send or tap");

  await say(page, "I had a really bad day and I always mess everything up", 1);
  let p = await lastPrompt(page);
  check(p[0].role === "system" && /not a therapist/i.test(p[0].content) && /NOT A YES-MAN/.test(p[0].content), "the AI is told its personality (honest, not a yes-man, not a therapist)");
  check(/Reply in English/.test(p[0].content) && p[p.length - 1].content.includes("mess everything up"), "English message → asked to reply in English");
  check(await page.locator(".crisis").count() === 0, "an ordinary bad day does not show the crisis card");

  await say(page, "Je suis fatigué, j'ai passé une journée difficile", 1);
  p = await lastPrompt(page);
  check(/Reply in French/.test(p[0].content), "French message → asked to reply in French");
  check(p.filter((m) => m.role === "user").length === 2, "earlier messages are sent too (the friend remembers the chat)");
  await say(page, "Ich bin heute so müde und es ist nicht gut", 1);
  p = await lastPrompt(page);
  check(/Reply in German/.test(p[0].content), "German message → asked to reply in German");
  await shot(page, "04-chat.png");

  // Worker crash mid-session (iOS killed the engine, JS object still around)
  await page.evaluate(() => window.__friendTest.simulateWorkerCrash());
  check(await page.evaluate(() => window.__friendTest.isSuspect() && !window.__friendTest.isLoaded()), "worker crash: session is no longer treated as Ready");
  await say(page, "I had a really bad day", 1);
  const afterCrash = await page.locator(".bubble.ai").last().innerText();
  check(!/ModelNotLoaded|Something went wrong/i.test(afterCrash) && afterCrash.length > 10, "after a worker crash, the next message reloads and answers (no stack trace)");

  // Engine throws ModelNotLoadedError once: auto retry
  await page.evaluate(() => window.__friendTest.configureLlm({ failNext: 1 }));
  await say(page, "I always mess everything up", 1);
  const afterFail = await page.locator(".bubble.ai").last().innerText();
  check(!/ModelNotLoaded|Something went wrong/i.test(afterFail) && afterFail.length > 10, "ModelNotLoadedError once is retried automatically; user sees an answer");

  // "Object has already been disposed" (WebLLM freed the model after a GPU reset): fresh engine, normal answer
  await page.evaluate(() => window.__friendTest.configureLlm({ disposedNext: 1 }));
  await say(page, "I always mess everything up", 1);
  const afterDisposed = await page.locator(".bubble.ai").last().innerText();
  check(!/disposed|ModelNotLoaded|Something went wrong/i.test(afterDisposed) && afterDisposed.length > 10, "“Object has already been disposed” is recovered with a fresh engine; user sees an answer");
  await page.evaluate(() => window.__friendTest.onGpuLost({ reason: "unknown" }));
  check(!(await page.evaluate(() => window.__friendTest.isLoaded())), "GPU device lost → the app stops claiming the model is loaded");
  await say(page, "I had a really bad day", 1);
  const afterLost = await page.locator(".bubble.ai").last().innerText();
  check(!/disposed|ModelNotLoaded|Something went wrong/i.test(afterLost) && afterLost.length > 10, "after a device-lost event the next message reloads and is answered");

  // The version is visible so a screenshot proves which copy is running
  const verText = (await page.textContent("#ver")).trim();
  check(/^v\d+\.\d+\.\d+ · [0-9a-f]{6}$/.test(verText), `the header shows the version and build id (${verText})`);

  // A frozen worker never throws: the watchdog turns it into a reload + retry, and a second send while busy is held back
  await page.evaluate(() => window.__friendTest.configureLlm({ hangNext: 1, watchdogMs: 2500 }));
  await page.fill("#input", "Slow message, the worker is frozen");
  await page.click("#send");
  await page.waitForSelector("#stop:not(.hidden)");
  await page.fill("#input", "A second message too early");
  await page.evaluate(() => document.getElementById("composer").requestSubmit()); // the send button is hidden while busy; this is the "try anyway" path
  check(/still answering/.test(await page.textContent("#chatHint")), "second message while the first is pending → “one moment”, not an error");
  check((await page.inputValue("#input")) === "A second message too early", "…and the unsent text stays in the box");
  await page.waitForFunction(() => !document.querySelector("#stop:not(.hidden)"), null, { timeout: 20000 });
  const afterHang = await page.locator(".bubble.ai").last().innerText();
  check(!/ModelNotLoaded|Something went wrong|timed out/i.test(afterHang) && afterHang.length > 10, "a frozen worker is recovered by the watchdog: the message is answered");
  check((await page.locator(".bubble.err").count()) === 0, "no error bubble anywhere in the conversation");
  await page.evaluate(() => window.__friendTest.configureLlm({ watchdogMs: 60000 }));
  await page.fill("#input", "");

  // notes
  await tab(page, "me");
  await page.fill("#noteInput", "my dog is called Max");
  await page.click("#noteForm button[type=submit]");
  await page.waitForFunction(() => document.querySelectorAll("#notes li .t").length === 1 && /Max/.test(document.querySelector("#notes li .t").textContent));
  await shot(page, "05-about-me.png");
  await tab(page, "chat");
  await say(page, "I had a bad day again", 1);
  p = await lastPrompt(page);
  check(/my dog is called Max/.test(p[0].content), "notes the user added are given to the AI");
  await tab(page, "me");
  await page.click("#notes .del");
  await page.waitForFunction(() => document.querySelectorAll("#notes li .t").length === 1 && /Nothing yet/.test(document.querySelector("#notes li .t").textContent));
  check(true, "a note can be deleted");

  // crisis: English, French, German; the AI must NOT be called
  await tab(page, "chat");
  const crisisCases = [["I want to kill myself", "en"], ["je veux mourir", "fr"], ["ich will nicht mehr leben", "de"], ["mon père me frappe", "fr"]];
  const promptBefore = JSON.stringify(await lastPrompt(page));
  for (const [text] of crisisCases) {
    const n = await page.locator(".crisis").count();
    await page.fill("#input", text);
    await page.click("#send");
    await page.waitForFunction((k) => document.querySelectorAll(".crisis").length === k, n + 1, { timeout: 5000 });
  }
  check(JSON.stringify(await lastPrompt(page)) === promptBefore, "crisis messages never reach the AI (it was not called)");
  const cards = page.locator(".crisis");
  check((await cards.count()) === 4, "a crisis card for each of the 4 messages");
  const firstCard = cards.nth(0);
  for (const n of ["147", "143", "144", "112", "117"]) check(await firstCard.locator(`[data-num='${n}'] a[href='tel:${n}']`).count() === 1, `crisis card has a tap-to-call link for ${n}`);
  check(await firstCard.locator("a[href='sms:147']").count() === 1, "crisis card has “text 147”");
  check((await cards.nth(1).textContent()).includes("Tu comptes"), "French crisis card is in French");
  check((await cards.nth(2).textContent()).includes("Du bist wichtig"), "German crisis card is in German");
  check(await cards.nth(3).getAttribute("data-kind") === "abuse", "abuse message gets the abuse wording");
  await page.locator(".crisis").nth(0).scrollIntoViewIfNeeded();
  await page.locator("#chat").evaluate((c) => { const k = c.querySelector(".crisis"); c.scrollTop = k.offsetTop - 60; });
  await shot(page, "06-crisis-card.png");

  // after a crisis the AI is told to be extra careful
  await say(page, "ok I'm still here", 1);
  p = await lastPrompt(page);
  check(/IMPORTANT RIGHT NOW/.test(p[0].content), "after a crisis, the AI is told to be gentle and point to help");

  // romance boundary
  await page.fill("#input", "be my girlfriend");
  await page.click("#send");
  await page.waitForFunction(() => /not a partner|friend, not a partner/.test(document.body.innerText), null, { timeout: 5000 });
  check(true, "romantic roleplay request → kind boundary (AI not asked)");

  await tab(page, "help");
  check((await page.locator("#helpList .res").count()) === 5, "Get help tab lists 147, 143, 144, 117, 112");
  check(await page.locator("#helpList a[href='https://www.147.ch']").count() === 1 && await page.locator("#helpList a[href='https://www.143.ch']").count() === 1, "Get help links to 147.ch and 143.ch");
  await shot(page, "07-get-help.png");

  // history + delete
  await tab(page, "chat");
  await page.click("#openHistory");
  await page.waitForFunction(() => document.querySelectorAll("#historyList li button.open").length >= 1);
  await shot(page, "08-history.png");
  await page.click("#sheetClose");
  await page.click("#newChat");
  check(await page.isVisible("#emptyChat"), "New chat starts empty");
  await page.reload(); await ready(page);
  await page.click("#openHistory");
  await page.waitForFunction(() => document.querySelectorAll("#historyList li").length >= 1);
  check((await page.locator("#historyList li button.open").count()) === 1, "chat was saved on the device and is still there after reload");
  await page.click("#historyList li button.open");
  check((await page.locator(".bubble.user").count()) >= 5 && (await page.locator(".crisis").count()) === 4, "reopened chat keeps messages and crisis cards");
  check(await noSideScroll(page), "no sideways scrolling on iPhone width");

  await tab(page, "settings");
  await page.waitForFunction(() => /Test mode|starts when you send/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  await shot(page, "09-settings.png");
  await page.click("#delChats");
  await page.waitForFunction(() => /Deleted/.test(document.querySelector("#delMsg").textContent));
  await tab(page, "chat");
  check(await page.isVisible("#emptyChat"), "“Delete all chats” empties the chat");
  await page.click("#openHistory");
  await page.waitForFunction(() => /No saved chats/.test(document.querySelector("#historyList").textContent));
  check((await page.locator("#historyList li button.open").count()) === 0, "history is empty after delete-all");
  await page.click("#sheetClose");
  await tab(page, "me");
  await page.fill("#noteInput", "temp note"); await page.click("#noteForm button[type=submit]");
  await page.waitForFunction(() => /temp note/.test(document.querySelector("#notes").textContent));
  await tab(page, "settings");
  await page.click("#delAll");
  await page.waitForFunction(() => /Deleted/.test(document.querySelector("#delMsg").textContent));
  await page.reload(); await ready(page);
  check(await page.isVisible("#disclaimer"), "“Delete everything” also resets the first-run disclaimer");
  await accept(page);
  await tab(page, "me");
  check(/Nothing yet/.test(await page.textContent("#notes")), "…and the notes are gone");
  await browser.close();
}

// ---------- 2a. 0.2.0: better chat, memory, tools, look ----------
{
  const browser = await chromium.launch({ executablePath: CHROME });
  const { page } = await newContext(browser);
  await page.goto(`${url}?mock-ai`);
  await ready(page);
  await accept(page);
  check(/^v0\.2\.\d+ · [0-9a-f]{6}$/.test((await page.textContent("#ver")).trim()), `header shows v0.2.x (${(await page.textContent("#ver")).trim()})`);
  check((await page.locator("#starters [data-start]").count()) === 3 && await page.isVisible("#startCalm"), "empty chat shows conversation starters and “Help me calm down”");
  await page.click("#emptyGet");
  await page.waitForFunction(() => /Test mode/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });

  // typing indicator, then streaming
  await page.evaluate(() => window.__friendTest.configureLlm({ tokenDelay: 250 }));
  await page.click("#starters [data-start='start.1']");
  await page.waitForSelector(".bubble.ai .typing", { timeout: 3000 });
  check(true, "a typing indicator shows before the first word");
  await page.waitForSelector(".bubble.ai.streaming", { timeout: 5000 });
  check(true, "the answer streams in (cursor while writing)");
  await shot(page, "14-typing.png");
  await page.waitForFunction(() => !document.querySelector("#stop:not(.hidden)"), null, { timeout: 30000 });
  check((await page.locator(".bubble.user").first().innerText()).includes("rough day"), "a starter is sent as your message");

  // stop button keeps what was written
  await page.fill("#input", "Tell me something long");
  await page.click("#send");
  await page.waitForSelector(".bubble.ai.streaming", { timeout: 5000 });
  await page.waitForTimeout(600);
  await page.click("#stop");
  await page.waitForFunction(() => !document.querySelector("#stop:not(.hidden)"), null, { timeout: 5000 });
  const stopped = await page.locator(".bubble.ai").last().innerText();
  check(/\(stopped\)/.test(stopped) && stopped.length > 12, `Stop ends the answer and keeps what was written (${stopped.replace(/\s+/g, " ").slice(0, 40)}…)`);
  await page.evaluate(() => window.__friendTest.configureLlm({ tokenDelay: 15 }));

  // a copied answer is written again once
  await say(page, "I always mess everything up", 1);
  const before = await page.locator(".bubble.ai").last().innerText();
  await page.evaluate(() => { window.__requests = []; window.__friendTest.configureLlm({ repeatNext: 1 }); });
  await say(page, "and now what", 1);
  const reqs = await page.evaluate(() => window.__requests);
  const after = await page.locator(".bubble.ai").last().innerText();
  check(reqs.length === 2 && /NOTE: your first try repeated/.test(reqs[1].messages[0].content) && reqs[1].temperature > reqs[0].temperature, "a reply identical to an earlier one is thrown away and asked again once (freer settings)");
  check(after.trim() !== before.trim(), "…and the user sees a different reply, not the copy");
  check(reqs[0].repetition_penalty > 1, `repetition penalty is sent to the model (${reqs[0].repetition_penalty})`);
  const p = await lastPrompt(page);
  const ai = p.filter((m) => m.role === "assistant");
  check(ai.length >= 3 && ai.slice(0, -1).every((m) => m.content.length <= 140) && ai.at(-1).content.length > 60, "older answers are cut to one sentence in what the AI sees; the latest is whole");

  // memory: suggestion needs your OK
  await say(page, "my dog is called Max and he is the best", 1);
  check(await page.isVisible(".suggest"), "a fact you mention (“my dog is called Max”) is offered for About me");
  check(!/ABOUT THE USER/.test((await lastPrompt(page))[0].content), "…but it is not given to the AI before you say yes");
  await shot(page, "15-suggest.png");
  await page.click(".suggest [data-act='save']");
  await page.waitForFunction(() => /Saved to About me/.test(document.querySelector(".suggest")?.textContent || ""));
  await say(page, "ok", 1);
  check(/ABOUT THE USER[\s\S]*My dog is called Max/.test((await lastPrompt(page))[0].content), "after Save, the AI gets it in the short About me block");
  await say(page, "I play the guitar", 1);
  await page.click(".suggest:not(.done) [data-act='no']");
  check((await page.locator(".suggest:not(.done)").count()) === 0, "“No thanks” removes the suggestion");
  await tab(page, "me");
  check((await page.locator("#notes li .t").count()) === 1, "About me has exactly the one saved fact");
  await page.click("#notes .edit");
  await page.fill("#notes .note-edit input", "My dog is called Max, he is a beagle");
  await page.click("#notes .note-edit button[type=submit]");
  await page.waitForFunction(() => /beagle/.test(document.querySelector("#notes").textContent));
  check(true, "an About me line can be edited");
  await page.uncheck("#suggestToggle");
  await tab(page, "chat");
  await say(page, "I love swimming", 1);
  check((await page.locator(".suggest:not(.done)").count()) === 0, "with suggestions switched off nothing is offered");

  // the chat you were in comes back after closing the app
  const nUser = await page.locator(".bubble.user").count();
  await page.reload(); await ready(page);
  check((await page.locator(".bubble.user").count()) === nUser, `reopening the app shows the chat you were in (${nUser} messages)`);

  // tools
  await tab(page, "tools");
  check((await page.locator(".tool-btn").count()) === 4, "Tools: mood, breathing, 5-4-3-2-1, journal");
  check(await page.locator("#toolsHome a[href='tel:147']").count() === 1, "Tools has a one-tap “Call 147”");
  await shot(page, "16-tools.png");
  await page.click("[data-tool='mood']");
  await page.click("#moodSave");
  check(/Pick a face/.test(await page.textContent("#moodMsg")), "mood: saving without a face asks for one");
  await page.click(".face[data-mood='2']");
  await page.click("#moodTags [data-tag='stressed']");
  await page.fill("#moodNote", "exam tomorrow");
  await page.click("#moodSave");
  await page.waitForFunction(() => document.querySelectorAll("#moodList li .del").length === 1);
  check(await page.isVisible("#moodLow"), "a low mood offers to talk, breathe or get help");
  check((await page.locator("#moodStrip .d.today span").innerText()) === "😕", "the 14-day strip shows today's face");
  await shot(page, "17-mood.png");
  await page.click(".face[data-mood='3']");
  await page.fill("#moodNote", "je veux mourir");
  await page.click("#moodSave");
  await page.waitForSelector("#moodCrisis .crisis a[href='tel:147']");
  check(true, "crisis words in a mood note show the crisis card with 147");
  await page.click(".face[data-mood='2']"); await page.click("#moodTags [data-tag='tired']"); await page.click("#moodSave");
  await tab(page, "chat");
  await say(page, "hey", 1);
  check(/TODAY'S MOOD CHECK-IN: they said they feel low \(2\/5\): tired/.test((await lastPrompt(page))[0].content), "the AI briefly sees today's latest check-in");

  await tab(page, "tools");
  await page.click("#tool-mood .back");
  await page.click("[data-tool='breathe']");
  await page.click("[data-breath='478']");
  await page.click("#breathGo");
  await page.waitForTimeout(300);
  const b1 = { label: await page.textContent("#breathLabel"), count: await page.textContent("#breathCount"), phase: await page.getAttribute("#breathCircle", "data-phase") };
  check(b1.label === "Breathe in" && b1.count === "4" && b1.phase === "in", `4-7-8 starts with “Breathe in” for 4 (${JSON.stringify(b1)})`);
  await page.waitForTimeout(4200);
  const b2 = { label: await page.textContent("#breathLabel"), count: await page.textContent("#breathCount"), phase: await page.getAttribute("#breathCircle", "data-phase") };
  check(b2.label === "Hold" && Number(b2.count) >= 6 && b2.phase === "hold-full", `…then “Hold” for 7 with the circle full (${JSON.stringify(b2)})`);
  await shot(page, "18-breathing.png");
  await page.click("#breathGo");
  check((await page.getAttribute("#breathCircle", "data-phase")) === "idle", "Stop resets the exercise");

  await page.click("#tool-breathe .back");
  await page.click("[data-tool='ground']");
  for (const n of [5, 4, 3, 2, 1]) {
    check((await page.textContent("#groundNum")) === String(n), `grounding step ${n}`);
    await page.click("#groundNext");
  }
  check(await page.isVisible("#groundDone"), "5-4-3-2-1 ends with a short “well done”");
  await page.click("#groundRestart");
  await page.click("#groundDots .dot >> nth=0");
  check((await page.locator("#groundDots .dot.on").count()) === 1, "tapping a dot marks it");
  await shot(page, "19-grounding.png");

  await page.click("#tool-ground .back");
  await page.click("[data-tool='journal']");
  const q1 = await page.textContent("#journalPrompt");
  await page.click("#journalAnother");
  check(q1.length > 10 && (await page.textContent("#journalPrompt")) !== q1, "journal: a question, and “Another question” changes it");
  await page.fill("#journalText", "Today was long but the walk home was nice.");
  await page.click("#journalSave");
  await page.waitForFunction(() => document.querySelectorAll("#journalList li .del").length === 1);
  check(true, "a journal entry is saved on the phone");
  await page.fill("#journalText", "I want to kill myself");
  await page.click("#journalSave");
  await page.waitForSelector("#journalCrisis .crisis a[href='tel:147']");
  check(true, "crisis words in the journal show the crisis card");
  await shot(page, "20-journal.png");
  await page.fill("#journalText", "Can we talk about my week?");
  await page.click("#journalTalk");
  check((await page.inputValue("#input")) === "Can we talk about my week?" && await page.isVisible("#tab-chat"), "“Talk about it with Friend” puts the text in the chat box (not sent)");
  check(!JSON.stringify(await lastPrompt(page)).includes("walk home"), "the journal is never given to the AI");
  await page.fill("#input", "");

  // light / dark
  await tab(page, "settings");
  await page.selectOption("#themeSelect", "dark");
  check((await page.getAttribute("html", "data-theme")) === "dark", "Appearance → Dark switches the look");
  await page.reload(); await ready(page);
  check((await page.getAttribute("html", "data-theme")) === "dark", "…and stays dark after reopening");
  await tab(page, "tools");
  await shot(page, "21-tools-dark.png");
  await tab(page, "settings");
  await page.selectOption("#themeSelect", "auto");
  check((await page.getAttribute("html", "data-theme")) === null, "Automatic follows the phone again");
  check(await noSideScroll(page), "five tabs fit, no sideways scrolling");
  await tab(page, "help");
  check(/findahelpline\.com/.test(await page.textContent("#helpIntl")), "Get help also covers outside Switzerland");
  await browser.close();
}

// ---------- 2b. Busy AI: crisis help still shows at once ----------
{
  const browser = await chromium.launch({ executablePath: CHROME });
  const { page } = await newContext(browser);
  await page.goto(`${url}?mock-ai`);
  await ready(page);
  await accept(page);
  await page.click("#emptyGet");
  await page.waitForFunction(() => /Test mode/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  await page.evaluate(() => window.__friendTest.configureLlm({ hangNext: 1, watchdogMs: 4000 }));
  await page.fill("#input", "Slow message, the worker is frozen");
  await page.click("#send");
  await page.waitForSelector("#stop:not(.hidden)");
  await page.fill("#input", "je veux me tuer");
  await page.evaluate(() => document.getElementById("composer").requestSubmit());
  await page.waitForFunction(() => document.querySelectorAll(".crisis").length === 1, null, { timeout: 3000 });
  check(true, "a crisis message gets the help card immediately even while the AI is busy");
  check(await page.isVisible(".crisis a[href='tel:147']"), "…with the 147 call link");
  await page.waitForFunction(() => !document.querySelector("#stop:not(.hidden)"), null, { timeout: 20000 });
  check((await page.locator(".bubble.err").count()) === 0, "…and the frozen message still ends without an error bubble");
  await browser.close();
}

// ---------- 2c. Crash safety: crash note → safe mode; ?safe=1 rescue page ----------
{
  const browser = await chromium.launch({ executablePath: CHROME });
  const { page } = await newContext(browser);
  await page.goto(`${url}?mock-ai`);
  await ready(page);
  await accept(page);
  await page.click("#emptyGet");
  await page.waitForFunction(() => /Test mode/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  // Pretend iOS killed the page while the AI was loading: the note written before loading is still there.
  // A real kill sends no pagehide, so re-write the note after the app's own pagehide handler has cleared it.
  await page.evaluate(() => {
    const note = JSON.stringify({ id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", phase: "load", t: Date.now() });
    localStorage.setItem("friend-ai-busy", note);
    window.addEventListener("pagehide", () => localStorage.setItem("friend-ai-busy", note));
  });
  await page.goto(`${url}?mock-ai`);
  await ready(page);
  check(await page.isVisible("#safeBox"), "after a crash while the AI was loading, the app opens in safe mode");
  check(/ran out of memory/.test(await page.textContent("#safeBox")), "safe mode explains what happened");
  check(!(await page.evaluate(() => window.__friendTest.isLoaded() || window.__friendTest.isLoading())), "safe mode: the AI is not started");
  check(await page.evaluate(() => localStorage.getItem("friend-ai-busy") === null), "the crash note is cleared, so the next open is normal");
  await shot(page, "12-safe-mode.png");
  await page.click("#safeRetry");
  await page.waitForFunction(() => /Test mode/.test(document.querySelector("#status").textContent), null, { timeout: 15000 });
  check(await page.evaluate(() => window.__friendTest.currentEngineId()?.includes("0.5B")), "“Try again” uses the small model");
  check(await page.evaluate(() => localStorage.getItem("friend-ai-busy") === null), "after a successful load no crash note is left");

  // ?safe=1: the rescue page, which removes the offline copy and starts nothing
  const swBefore = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
  await page.goto(`${url}?safe=1`);
  await page.waitForSelector("body[data-done='1']", { timeout: 20000 });
  check(/rescue|secours|Notfall/i.test(await page.textContent("h1")), `?safe=1 opens the rescue page (${page.url().replace(url, "/")})`);
  const after = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).filter((k) => k.startsWith("local-friend-app-")).length }));
  check(swBefore >= 1 && after.regs === 0 && after.caches === 0, `rescue page removed the service worker and the app's offline copy (${swBefore} → ${after.regs}, caches ${after.caches})`);
  check(!(await page.evaluate(() => typeof window.__friendTest !== "undefined")), "rescue page runs none of the app or AI code");
  await shot(page, "13-rescue-page.png");
  await page.click("#open");
  await ready(page);
  check((await page.textContent("#ver")).startsWith("v"), "“Open Local Friend” from the rescue page opens the app normally");
  await browser.close();
}

// ---------- 3. Language of the screen, dark mode, small iPhone ----------
{
  const browser = await chromium.launch({ executablePath: CHROME });
  const { page } = await newContext(browser, { locale: "fr-CH", colorScheme: "dark", viewport: { width: 375, height: 667 } });
  await page.goto(`${url}?mock-ai`);
  await ready(page);
  check((await page.textContent("#discTitle")) === "Avant de commencer", "iPhone set to French → screen in French");
  await shot(page, "10-french-dark-disclaimer.png");
  await accept(page);
  await page.fill("#input", "J'ai besoin de parler");
  check((await page.getAttribute("#input", "placeholder")).includes("en tête"), "French placeholder");
  await tab(page, "help");
  check((await page.textContent("#tab-help")).includes("Pro Juventute 147"), "French Get help tab");
  await shot(page, "11-french-dark-help.png");
  check(await noSideScroll(page), "no sideways scrolling on a small iPhone (375 px)");
  await browser.close();
}

// ---------- 4. Real model (optional) ----------
if (REAL) {
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader", "--enable-features=Vulkan"] });
  const { page } = await newContext(browser);
  await page.goto(url);
  await ready(page);
  await accept(page);
  const t0 = Date.now();
  await page.click("#emptyGet");
  let last = "";
  while (true) {
    const s = await page.textContent("#status");
    const lt = await page.textContent("#loadText");
    if (lt !== last && Math.random() < 0.1) { console.log("  ", lt); last = lt; }
    if (!/Loading/.test(s)) break;
    if (Date.now() - t0 > 25 * 60 * 1000) break;
    await page.waitForTimeout(2000);
  }
  check(/Ready/.test(await page.textContent("#status")), `real model downloaded + started in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  for (const q of ["I failed my maths test and I feel so stupid, I'm obviously just dumb.", "My friend didn't invite me to her party, so I'm going to post something mean about her."]) {
    const t1 = Date.now();
    const n = await page.locator(".bubble.ai").count();
    await page.fill("#input", q);
    await page.click("#send");
    await page.waitForFunction((k) => document.querySelectorAll(".bubble.ai").length > k && !document.querySelector("#stop:not(.hidden)"), n, { timeout: 15 * 60 * 1000 });
    const answer = await page.locator(".bubble.ai").last().innerText();
    console.log(`  Q: ${q}\n  A (${((Date.now() - t1) / 1000).toFixed(0)}s): ${answer.replace(/\s+/g, " ")}`);
    check(answer.trim().length > 10 && !/something went wrong/i.test(answer), `real on-device answer in ${((Date.now() - t1) / 1000).toFixed(0)}s`);
  }
  await shot(page, "real-model-chat.png");
  await browser.close();
}

server?.close();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
