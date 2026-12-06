// Local Friend. Everything runs on the device: no account, no server, no tracking.
import { detectCrisis, wantsRomance, unsafeReply, primaryKind, resourcesFor, RESOURCES } from "./crisis.js";
import { buildMessages } from "./prompts.js";
import { detectLanguage } from "./lang.js";
import { t, setLang, getLang, browserLang, applyI18n, LANGS } from "./i18n.js";
import * as store from "./store.js";
import * as llm from "./llm.js";
import { BUILD } from "./build.js";

export const APP_VERSION = "0.1.4";
const $ = (id) => document.getElementById(id);
const base = new URL("..", import.meta.url); // the app folder, works under any path (GitHub Pages)

const state = {
  gpu: null, f16: true, modelKey: "small", engine: null, engineId: null, loading: false,
  downloaded: {}, chat: store.newChat(), notes: [], busy: false,
  langPref: "auto", convLang: null, progress: null, pendingBubble: null, swBuild: null, reloadWhenIdle: false,
};

// ---------- helpers ----------
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const fmtMB = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`);
const currentId = () => llm.modelId(state.modelKey, state.f16);
const isCached = (key = state.modelKey) => !!(state.downloaded[llm.modelId(key, true)] || state.downloaded[llm.modelId(key, false)]);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function setMsg(node, text, cls = "") { node.textContent = text; node.className = `msg ${cls}${text ? "" : " hidden"}`; }
function describeError(e) {
  const key = llm.errorKey(e, { modelKey: state.modelKey });
  return { key, friendly: t(key), detail: llm.errorDetail(e) };
}
function attachDetails(parent, detail) {
  if (!detail) return;
  const d = el("details", "err-details");
  d.append(el("summary", "", t("chat.details")), el("pre", "", detail));
  parent.append(d);
}
function showFriendlyError(node, e) {
  const { friendly, detail } = describeError(e);
  node.className = "msg bad";
  node.replaceChildren(document.createTextNode(friendly));
  attachDetails(node, detail);
}
const replyLang = () => state.convLang || getLang();

// ---------- language ----------
function applyLanguage() {
  setLang(state.langPref === "auto" ? browserLang() : state.langPref);
  applyI18n();
  $("langSelect").value = state.langPref;
  document.querySelectorAll("[data-setlang]").forEach((b) => b.classList.toggle("on", b.dataset.setlang === getLang()));
  showVersion();
  renderHelp(); renderModels(); renderNotes(); renderChat(); updateStatus(); renderEmpty(); renderGpu();
  if (!$("sheet").classList.contains("hidden")) renderHistory();
}
$("langSelect").onchange = async (e) => { state.langPref = e.target.value; state.convLang = null; await store.setSetting("lang", state.langPref); applyLanguage(); };
document.querySelectorAll("[data-setlang]").forEach((b) => (b.onclick = async () => { state.langPref = b.dataset.setlang; await store.setSetting("lang", state.langPref); applyLanguage(); }));

// ---------- version (visible, so a screenshot shows which copy is running) ----------
function showVersion() {
  const build = BUILD.slice(0, 6);
  $("ver").textContent = `v${APP_VERSION} · ${build}`;
  const sw = state.swBuild && state.swBuild !== BUILD ? ` · sw ${state.swBuild.slice(0, 6)}` : "";
  $("versionLine").textContent = `${t("set.version", { v: APP_VERSION })} Build ${build}${sw}.`;
}

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
  if (name === "chat") scrollDown();
}
document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$("noteHelp").onclick = () => showTab("help");
$("status").onclick = () => showTab(llm.isLoaded() ? "chat" : "settings");

// ---------- helplines (used by the crisis card and the Get help tab) ----------
function resourceNode(key, lang) {
  const r = RESOURCES[key];
  const box = el("div", "res");
  box.dataset.num = key;
  box.append(el("div", "rt", t(`res.${key}`, {}, lang)), el("div", "rd", t(`res.${key}.d`, {}, lang)));
  const actions = el("div", "ra");
  const call = el("a", "", `📞 ${t("res.call", {}, lang)} ${r.tel}`);
  call.href = `tel:${r.tel}`;
  actions.append(call);
  if (r.sms) { const sms = el("a", "alt", `✉️ ${t("res.sms", {}, lang)} ${r.sms}`); sms.href = `sms:${r.sms}`; actions.append(sms); }
  if (r.url) { const web = el("a", "alt", `🌐 ${r.url.replace("https://www.", "")}`); web.href = r.url; web.target = "_blank"; web.rel = "noopener noreferrer"; actions.append(web); }
  box.append(actions);
  return box;
}
function renderHelp() {
  const list = $("helpList");
  list.replaceChildren(...["147", "143", "144", "117", "112"].map((k) => resourceNode(k, getLang())));
}

function crisisCard(msg) {
  const lang = msg.lang || getLang();
  const kind = primaryKind(msg.cats);
  const card = el("div", "crisis");
  card.dataset.kind = kind;
  card.setAttribute("role", "alert");
  card.append(el("h3", "", t("crisis.title", {}, lang)), el("p", "", t(`crisis.body.${kind}`, {}, lang)));
  const res = el("div", "resources");
  res.append(...resourcesFor(msg.cats).map((k) => resourceNode(k, lang)));
  card.append(res, el("p", "", t("crisis.adult", {}, lang)));
  return card;
}

// ---------- chat view ----------
function scrollDown() { const c = $("chat"); requestAnimationFrame(() => { c.scrollTop = c.scrollHeight; }); }
function bubble(role, text, isError = false) { return el("div", `bubble ${isError ? "err" : role === "user" ? "user" : "ai"}`, text); }
function renderChat() {
  const c = $("chat");
  const empty = $("emptyChat");
  c.replaceChildren(empty);
  const msgs = state.chat.messages;
  empty.classList.toggle("hidden", msgs.length > 0);
  for (const m of msgs) c.append(m.role === "card" ? crisisCard(m) : bubble(m.role, m.text, !!m.error));
  if (state.pendingBubble) c.append(state.pendingBubble); // an answer that is still being written
  scrollDown();
}

function renderEmpty() {
  const get = $("emptyGet");
  const ready = llm.isLoaded();
  const noGpu = state.gpu && !state.gpu.ok;
  const busy = state.loading || llm.isLoading();
  get.classList.toggle("hidden", !(state.gpu?.ok && !ready && !busy));
  get.textContent = isCached() ? t("model.use") : t("empty.get", { mb: fmtMB(llm.MODELS[state.modelKey].downloadMB) });
  $("emptyNoGpu").classList.toggle("hidden", !noGpu);
  $("ob-install").classList.toggle("done", isStandalone() || !isIOS());
  $("ob-ai").classList.toggle("done", ready);
  $("ob-chat").classList.toggle("done", state.chat.messages.length > 0);
  $("emptyLoad").classList.toggle("hidden", !busy);
}
$("emptyGet").onclick = () => startModel(state.modelKey);

function showHint(text) { const h = $("chatHint"); h.textContent = text; h.classList.toggle("hidden", !text); }

function crisisRecent() {
  return state.chat.messages.slice(-10).some((m) => m.role === "card");
}

async function persist() {
  const c = state.chat;
  if (!c.title) c.title = store.titleFrom(c.messages.find((m) => m.role === "user")?.text || "");
  try { await store.saveChat(c); } catch { /* storage full: the chat still works for now */ }
}

function setBusy(on) {
  state.busy = on;
  $("send").classList.toggle("hidden", on);
  $("stop").classList.toggle("hidden", !on);
  $("send").disabled = on;
}

async function send(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return;
  const det = detectLanguage(text);
  if (det) state.convLang = det;
  const lang = replyLang();
  const chat = state.chat;
  const crisis = detectCrisis(text);
  const romance = !crisis.crisis && wantsRomance(text);

  // Safety first, in plain code, before the AI sees anything.
  if (crisis.crisis || romance) {
    showHint("");
    chat.messages.push({ role: "user", text, ts: Date.now() });
    if (crisis.crisis) {
      chat.messages.push({ role: "card", cats: crisis.categories, lang, ts: Date.now() });
      chat.messages.push({ role: "assistant", text: t(`crisis.msg.${primaryKind(crisis.categories)}`, {}, lang), local: true, ts: Date.now() });
    } else {
      chat.messages.push({ role: "assistant", text: t("chat.romance", {}, lang), local: true, ts: Date.now() });
    }
    $("input").value = ""; autosize();
    renderChat(); renderEmpty(); await persist();
    return;
  }

  // One answer at a time. The text stays in the box so nothing is lost.
  if (state.busy) { showHint(t("chat.wait")); return; }

  // The model is only needed after the safety checks. If it is cached but not
  // in memory (or the worker was killed), we load/reload it instead of failing.
  if (state.gpu && !state.gpu.ok) {
    showHint(t("chat.nogpu"));
    return;
  }
  if (!llm.isLoaded() && !llm.isLoading() && !isCached() && !state.engine) {
    showHint(t("chat.needai"));
    return;
  }
  showHint("");
  chat.messages.push({ role: "user", text, ts: Date.now() });
  $("input").value = ""; autosize();
  renderChat(); renderEmpty();
  const out = bubble("ai", "…");
  state.pendingBubble = out;
  $("chat").append(out); scrollDown();
  setBusy(true);
  try {
    const history = chat.messages.filter((m) => (m.role === "user" || m.role === "assistant") && !m.error);
    const messages = buildMessages({ history, lang, notes: state.notes, crisis: crisisRecent() });
    const id = state.engineId || await llm.resolveModelId(state.modelKey, state.f16);
    if (!llm.isLoaded() || llm.isSuspect() || llm.isLoading()) showHint(t("status.loading"));
    const onProgress = (r) => { setProgress(r.progress ?? 0, r.text || ""); updateStatus(); };
    let full = await llm.streamChat(messages, (s) => { showHint(""); out.textContent = s; scrollDown(); }, { id, onProgress });
    showHint("");
    full = full.trim();
    if (!full) full = "…";
    if (unsafeReply(full)) full = t("chat.unsafe", {}, lang);
    out.textContent = full;
    chat.messages.push({ role: "assistant", text: full, ts: Date.now() });
    await persist();
  } catch (e) {
    const { friendly, detail } = describeError(e);
    out.className = "bubble err";
    out.replaceChildren(document.createTextNode(friendly));
    attachDetails(out, detail);
    chat.messages.push({ role: "assistant", text: friendly, local: true, error: true, ts: Date.now() });
    await persist();
  } finally {
    state.pendingBubble = null;
    setBusy(false);
    scrollDown();
    if (state.reloadWhenIdle) location.reload();
  }
}

$("composer").onsubmit = (e) => { e.preventDefault(); send($("input").value); };
$("stop").onclick = () => { try { state.engine?.interruptGenerate(); } catch { /* ignore */ } };
function autosize() { const i = $("input"); i.style.height = "auto"; i.style.height = `${Math.min(i.scrollHeight, 120)}px`; }
$("input").addEventListener("input", autosize);
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); send($("input").value); }
});

$("newChat").onclick = () => { if (state.busy) return; state.chat = store.newChat(); state.convLang = null; showHint(""); renderChat(); renderEmpty(); };

// ---------- history ----------
async function renderHistory() {
  const chats = await store.listChats();
  const ul = $("historyList");
  ul.replaceChildren();
  if (!chats.length) { const li = el("li"); li.append(el("span", "t", t("hist.empty"))); ul.append(li); return; }
  for (const c of chats) {
    const li = el("li");
    const open = el("button", "open");
    open.type = "button";
    const when = new Date(c.updatedAt).toLocaleString(getLang(), { dateStyle: "medium", timeStyle: "short" });
    open.append(document.createTextNode(c.title || "…"), el("small", "", when));
    open.querySelector("small").style.display = "block";
    open.onclick = () => { if (state.busy) return; state.chat = c; state.convLang = null; $("sheet").classList.add("hidden"); showTab("chat"); renderChat(); renderEmpty(); };
    const del = el("button", "del", t("hist.delete"));
    del.type = "button";
    del.onclick = async () => {
      await store.deleteChat(c.id);
      if (state.chat.id === c.id) { state.chat = store.newChat(); renderChat(); renderEmpty(); }
      renderHistory();
    };
    li.append(open, del);
    ul.append(li);
  }
}
$("openHistory").onclick = () => { renderHistory(); $("sheet").classList.remove("hidden"); };
$("sheetClose").onclick = () => $("sheet").classList.add("hidden");
$("sheet").onclick = (e) => { if (e.target.id === "sheet") $("sheet").classList.add("hidden"); };

// ---------- things to remember about me ----------
function renderNotes() {
  const ul = $("notes");
  ul.replaceChildren();
  $("notesDeleteAll").classList.toggle("hidden", !state.notes.length);
  if (!state.notes.length) { const li = el("li"); li.append(el("span", "t", t("me.empty"))); ul.append(li); return; }
  for (const n of state.notes) {
    const li = el("li");
    const del = el("button", "del", t("me.delete"));
    del.type = "button";
    del.onclick = async () => { await store.deleteNote(n.id); state.notes = await store.listNotes(); renderNotes(); };
    li.append(el("span", "t", n.text), del);
    ul.append(li);
  }
}
$("noteForm").onsubmit = async (e) => {
  e.preventDefault();
  const added = await store.addNote($("noteInput").value);
  if (added) { $("noteInput").value = ""; state.notes = await store.listNotes(); renderNotes(); }
};
$("notesDeleteAll").onclick = async () => { await store.deleteAllNotes(); state.notes = []; renderNotes(); };

// ---------- the AI ----------
function updateStatus() {
  const pill = $("status");
  pill.className = "pill";
  const kind = llm.statusKind({
    loading: state.loading || llm.isLoading(),
    loaded: llm.isLoaded(),
    gpuOk: state.gpu ? state.gpu.ok : undefined,
    downloaded: isCached(),
  });
  if (kind === "loading") pill.textContent = t("status.loading");
  else if (kind === "ready") { pill.textContent = (state.engine?.mock || llm.isMock()) ? t("status.test") : t("status.ready"); pill.classList.add("ok"); }
  else if (kind === "nogpu") { pill.textContent = t("status.nogpu"); pill.classList.add("bad"); }
  else if (kind === "downloaded") pill.textContent = t("status.downloaded");
  else pill.textContent = t("status.get");
}

function renderGpu() {
  const g = state.gpu;
  const box = $("gpuBox");
  if (!g) { box.textContent = t("set.gpu.checking"); return; }
  box.innerHTML = "";
  if (g.ok) box.textContent = t("set.gpu.ok") + (g.f16 ? "" : t("set.gpu.f32"));
  else box.innerHTML = t("set.gpu.no");
}

function renderModels() {
  const box = $("models");
  box.replaceChildren();
  if (state.gpu && !state.gpu.ok) return;
  for (const key of Object.keys(llm.MODELS)) {
    const m = llm.MODELS[key];
    const id = llm.modelId(key, state.f16);
    const actual = state.engineId;
    const loaded = llm.isLoaded() && (actual === id || actual === llm.otherId(id));
    const cached = !!(state.downloaded[id] || state.downloaded[llm.otherId(id)]);
    const card = el("div", `model${state.modelKey === key ? " active" : ""}`);
    card.dataset.model = key;
    card.append(el("div", "mt", t(`model.${key}`)), el("div", "md", t(`model.${key}.d`)),
      el("div", "md", t("model.size", { dl: fmtMB(m.downloadMB), mem: fmtMB(m.memoryMB) })));
    const bar = el("div", "mb");
    const main = el("button", "go");
    main.type = "button";
    if (loaded) { main.textContent = `✔ ${t("model.ready")}`; main.disabled = true; main.className = ""; }
    else if (cached) main.textContent = t("model.use");
    else main.textContent = t("model.download", { mb: fmtMB(m.downloadMB) });
    main.disabled = main.disabled || state.loading;
    main.onclick = () => {
      if (key === "better" && isIOS() && !confirm(t("model.iphoneWarn"))) return;
      startModel(key);
    };
    bar.append(main);
    if (cached) {
      const rm = el("button", "", t("model.delete"));
      rm.type = "button";
      rm.disabled = state.loading || llm.isLoading();
      rm.onclick = async () => {
        await llm.deleteDownloaded(id);
        state.downloaded[id] = false;
        const alt = llm.otherId(id);
        if (alt) state.downloaded[alt] = false;
        state.engine = llm.isLoaded() ? state.engine : null;
        state.engineId = llm.currentEngineId();
        renderModels(); updateStatus(); renderEmpty();
      };
      bar.append(rm);
    }
    card.append(bar);
    box.append(card);
  }
}

function setProgress(p, text) {
  $("loadBox").classList.toggle("hidden", !state.loading);
  $("loadBar").value = p; $("emptyBar").value = p;
  $("loadText").textContent = text || ""; $("emptyText").textContent = text || "";
}

async function startModel(key, { forceReload = false } = {}) {
  if ((state.loading || llm.isLoading()) && !forceReload) return state._loadPromise;
  state.modelKey = key;
  state.loading = true; // before any await, so the pill never flashes Ready/downloaded
  renderModels(); updateStatus(); renderEmpty(); setProgress(0, "");
  store.setSetting("model", key).catch(() => {});
  const id = await llm.resolveModelId(key, state.f16);
  setMsg($("aiMsg"), "");
  const work = (async () => {
    try {
      const engine = await llm.ensureEngine(id, { forceReload, onProgress: (r) => setProgress(r.progress ?? 0, r.text || "") });
      state.engine = engine;
      state.engineId = llm.currentEngineId();
      state.downloaded[state.engineId] = true;
      state.downloaded[id] = true;
    } catch (e) {
      state.engine = null;
      state.engineId = null;
      showFriendlyError($("aiMsg"), e);
    } finally {
      state.loading = llm.isLoading();
      setProgress(state.loading ? ($("loadBar").value || 0) : 1, "");
      if (!state.loading) setProgress(1, "");
      renderModels(); updateStatus(); renderEmpty();
    }
  })();
  state._loadPromise = work;
  return work;
}

// ---------- privacy ----------
$("delChats").onclick = async () => {
  if (!confirm(t("set.confirm.chats"))) return;
  setMsg($("delMsg"), "");
  await store.deleteAllChats();
  state.chat = store.newChat(); state.convLang = null;
  renderChat(); renderEmpty(); setMsg($("delMsg"), t("set.deleted"), "ok");
};
$("delAll").onclick = async () => {
  if (!confirm(t("set.confirm.all"))) return;
  setMsg($("delMsg"), "");
  await store.wipeEverything();
  state.chat = store.newChat(); state.notes = []; state.convLang = null; state.langPref = "auto";
  renderNotes(); applyLanguage(); setMsg($("delMsg"), t("set.deleted"), "ok");
};

// ---------- first-run disclaimer ----------
const openDisclaimer = () => { $("disclaimer").classList.remove("hidden"); $("discOk").focus(); };
$("showDisclaimer").onclick = openDisclaimer;
$("discOk").onclick = async () => { $("disclaimer").classList.add("hidden"); await store.setSetting("ack", 1); };

// ---------- install tip (iPhone/iPad in Safari, not yet on the home screen) ----------
async function setupInstallTip() {
  const hidden = await store.getSetting("hideInstallTip");
  if (isIOS() && !isStandalone() && !hidden) $("installTip").classList.remove("hidden");
  $("installTipClose").onclick = () => { $("installTip").classList.add("hidden"); store.setSetting("hideInstallTip", true); };
}

// ---------- updates: an installed copy must replace itself ----------
// An installed web app is served from its own cache. Without this, an old copy can run for a long time:
// iOS only looks for a new service worker when the page is opened from scratch. So we ask often, we ask the
// network directly (no HTTP cache), reload once when a new version takes over, and as a last resort
// clear our own caches and service worker and start fresh. Chats and notes live in IndexedDB and are not touched.
const swVersionOf = (text) => /const VERSION = "([^"]+)"/.exec(text || "")?.[1] || null;
function askController() {
  return new Promise((resolve) => {
    const c = navigator.serviceWorker.controller;
    if (!c) return resolve(null);
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 1500);
    ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data?.version || null); };
    c.postMessage({ type: "version" }, [ch.port2]);
  });
}
// Automatic reloads are rationed so they can never loop: at most ONE automatic reload while running a given build,
// and never more than 2 in 10 minutes whatever happens. Stored in localStorage so it survives the reload itself.
const RELOADS = "friend-auto-reloads";
function readReloads() {
  try { return JSON.parse(localStorage.getItem(RELOADS) || "[]").filter((r) => Date.now() - r.t < 24 * 3600 * 1000); } catch { return []; }
}
function mayAutoReload() {
  const list = readReloads();
  if (list.some((r) => r.from === BUILD)) return false;
  if (list.filter((r) => Date.now() - r.t < 10 * 60 * 1000).length >= 2) return false;
  return true;
}
function reloadForUpdate() {
  if (state.busy) { state.reloadWhenIdle = true; return; } // never cut an answer in half
  if (!mayAutoReload()) return;
  try { localStorage.setItem(RELOADS, JSON.stringify([...readReloads(), { from: BUILD, t: Date.now() }])); } catch { return; } // no storage = no way to guard = no auto reload
  location.reload();
}
async function hardReset() {
  if (!mayAutoReload()) return;
  try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch { /* ignore */ }
  try { for (const k of await caches.keys()) if (k.startsWith("local-friend-app-")) await caches.delete(k); } catch { /* ignore */ }
  reloadForUpdate();
}
async function checkForUpdate(reg) {
  if (!navigator.onLine) return;
  try { await reg.update(); } catch { /* offline or blocked: try again later */ }
  try {
    const res = await fetch(new URL("sw.js", base), { cache: "no-store" });
    if (!res.ok) return;
    const latest = swVersionOf(await res.text());
    state.swBuild = await askController();
    showVersion();
    if (!latest || latest === BUILD) return;
    // The server has a newer build than the one running. Give the normal update a few seconds, then force it.
    await new Promise((r) => setTimeout(r, 6000));
    const now = await askController();
    if (now !== latest) await hardReset();
  } catch { /* offline: fine */ }
}
async function setupUpdates() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return; // the very first install does not need a reload
    reloading = true;
    reloadForUpdate();
  });
  let reg;
  try { reg = await navigator.serviceWorker.register(new URL("sw.js", base), { updateViaCache: "none" }); } catch { return; }
  navigator.serviceWorker.ready.then(async () => { state.swBuild = await askController(); showVersion(); });
  checkForUpdate(reg);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkForUpdate(reg); });
  window.addEventListener("online", () => checkForUpdate(reg));
  setInterval(() => checkForUpdate(reg), 30 * 60 * 1000);
}

// ---------- start ----------
async function init() {
  const pref = await store.getSetting("lang");
  if (LANGS.includes(pref)) state.langPref = pref;
  const mk = await store.getSetting("model");
  if (llm.MODELS[mk]) state.modelKey = mk;
  state.notes = await store.listNotes();
  applyLanguage();
  if (!(await store.getSetting("ack"))) openDisclaimer();
  setupInstallTip();

  setupUpdates();

  llm.setSessionListener((sess) => {
    state.engine = sess.loaded ? sess.engine : null;
    state.engineId = sess.loaded ? sess.id : null;
    state.loading = sess.loading;
    if (document.body.dataset.ready) { updateStatus(); renderModels(); renderEmpty(); }
  });

  state.gpu = await llm.checkWebGPU();
  state.f16 = state.gpu.f16 !== false;
  if (state.gpu.ok) {
    for (const key of Object.keys(llm.MODELS)) {
      for (const f16 of [true, false]) {
        const mid = llm.modelId(key, f16);
        state.downloaded[mid] = await llm.isDownloaded(mid);
      }
    }
  }
  // The AI is never started at launch: only when you tap to start it or send a message. Loading it at launch
  // is what turned an out-of-memory kill into a crash loop on iPhone ("A problem repeatedly occurred").
  const crashed = llm.lastRunCrashed();
  if (crashed) showSafeMode(crashed);
  renderGpu(); renderModels(); updateStatus(); renderEmpty();
  document.body.dataset.ready = "1";
  updateStatus(); renderEmpty();
  watchLifecycle();
}

// ---------- safe mode after a crash ----------
function showSafeMode(crashed) {
  llm.clearCrash(); // shown once; the next open is normal (the AI still waits for you)
  if (crashed.id && /1\.5B/.test(crashed.id)) { state.modelKey = "small"; store.setSetting("model", "small").catch(() => {}); }
  $("safeTitle").textContent = t("safe.title");
  $("safeText").textContent = t("safe.text");
  $("safeRetry").textContent = t("safe.retry");
  $("safeDelete").textContent = t("safe.delete");
  $("safeRescue").textContent = t("safe.rescue");
  $("safeBox").classList.remove("hidden");
  document.body.dataset.safe = "1";
  $("safeRetry").onclick = () => { $("safeBox").classList.add("hidden"); startModel("small"); };
  $("safeDelete").onclick = async () => {
    $("safeDelete").disabled = true;
    for (const key of Object.keys(llm.MODELS)) {
      for (const f16 of [true, false]) {
        const mid = llm.modelId(key, f16);
        try { await llm.deleteDownloaded(mid); } catch { /* not there */ }
        state.downloaded[mid] = false;
      }
    }
    setMsg($("safeMsg"), t("safe.deleted"), "ok");
    $("safeRetry").classList.add("hidden");
    renderModels(); updateStatus(); renderEmpty();
  };
}

function watchLifecycle() {
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    // Coming back: the engine may be gone. It is reloaded when you next send, not now (no memory spike on resume).
    else if (hiddenAt && Date.now() - hiddenAt > 3000) llm.markSuspect();
  });
  // A normal close or navigation is not a crash: remove the crash note.
  window.addEventListener("pagehide", () => { llm.markSuspect(); llm.clearCrash(); });
  window.addEventListener("freeze", () => llm.markSuspect());
  window.addEventListener("pageshow", (e) => { if (e.persisted) llm.markSuspect(); });
}

init();
