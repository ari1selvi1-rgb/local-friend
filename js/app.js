// Local Friend. Everything runs on the device: no account, no server, no tracking.
import { detectCrisis, wantsRomance, unsafeReply, primaryKind, resourcesFor, RESOURCES } from "./crisis.js";
import { buildMessages } from "./prompts.js";
import { detectLanguage } from "./lang.js";
import { t, setLang, getLang, browserLang, applyI18n, LANGS } from "./i18n.js";
import * as store from "./store.js";
import * as llm from "./llm.js";

export const APP_VERSION = "0.1.0";
const $ = (id) => document.getElementById(id);
const base = new URL("..", import.meta.url); // the app folder, works under any path (GitHub Pages)

const state = {
  gpu: null, f16: true, modelKey: "small", engine: null, engineId: null, loading: false,
  downloaded: {}, chat: store.newChat(), notes: [], busy: false,
  langPref: "auto", convLang: null, progress: null,
};

// ---------- helpers ----------
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const fmtMB = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.round(mb)} MB`);
const currentId = () => llm.modelId(state.modelKey, state.f16);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function setMsg(node, text, cls = "") { node.textContent = text; node.className = `msg ${cls}${text ? "" : " hidden"}`; }
const replyLang = () => state.convLang || getLang();

// ---------- language ----------
function applyLanguage() {
  setLang(state.langPref === "auto" ? browserLang() : state.langPref);
  applyI18n();
  $("langSelect").value = state.langPref;
  document.querySelectorAll("[data-setlang]").forEach((b) => b.classList.toggle("on", b.dataset.setlang === getLang()));
  $("versionLine").textContent = t("set.version", { v: APP_VERSION });
  renderHelp(); renderModels(); renderNotes(); renderChat(); updateStatus(); renderEmpty(); renderGpu();
  if (!$("sheet").classList.contains("hidden")) renderHistory();
}
$("langSelect").onchange = async (e) => { state.langPref = e.target.value; state.convLang = null; await store.setSetting("lang", state.langPref); applyLanguage(); };
document.querySelectorAll("[data-setlang]").forEach((b) => (b.onclick = async () => { state.langPref = b.dataset.setlang; await store.setSetting("lang", state.langPref); applyLanguage(); }));

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
  if (name === "chat") scrollDown();
}
document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$("noteHelp").onclick = () => showTab("help");
$("status").onclick = () => showTab(state.engine ? "chat" : "settings");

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
function bubble(role, text) { const b = el("div", `bubble ${role === "user" ? "user" : "ai"}`, text); return b; }
function renderChat() {
  const c = $("chat");
  const empty = $("emptyChat");
  c.replaceChildren(empty);
  const msgs = state.chat.messages;
  empty.classList.toggle("hidden", msgs.length > 0);
  for (const m of msgs) c.append(m.role === "card" ? crisisCard(m) : bubble(m.role, m.text));
  scrollDown();
}

function renderEmpty() {
  const get = $("emptyGet");
  const ready = !!state.engine;
  const noGpu = state.gpu && !state.gpu.ok;
  get.classList.toggle("hidden", !(state.gpu?.ok && !ready && !state.loading && !state.downloaded[currentId()]));
  get.textContent = t("empty.get", { mb: fmtMB(llm.MODELS[state.modelKey].downloadMB) });
  $("emptyNoGpu").classList.toggle("hidden", !noGpu);
  $("ob-install").classList.toggle("done", isStandalone() || !isIOS());
  $("ob-ai").classList.toggle("done", ready || !!state.downloaded[currentId()]);
  $("ob-chat").classList.toggle("done", state.chat.messages.length > 0);
  $("emptyLoad").classList.toggle("hidden", !state.loading);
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
  $("input").disabled = false;
}

async function send(raw) {
  const text = String(raw ?? "").trim();
  if (!text || state.busy) return;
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

  if (!state.engine) {
    showHint(state.gpu && !state.gpu.ok ? t("chat.nogpu") : t("chat.needai"));
    return;
  }
  showHint("");
  chat.messages.push({ role: "user", text, ts: Date.now() });
  $("input").value = ""; autosize();
  renderChat(); renderEmpty();
  const out = bubble("ai", "…");
  $("chat").append(out); scrollDown();
  setBusy(true);
  try {
    const history = chat.messages.filter((m) => m.role === "user" || m.role === "assistant");
    const messages = buildMessages({ history, lang, notes: state.notes, crisis: crisisRecent() });
    let full = await llm.streamChat(state.engine, messages, (s) => { out.textContent = s; scrollDown(); });
    full = full.trim();
    if (!full) full = "…";
    if (unsafeReply(full)) full = t("chat.unsafe", {}, lang);
    out.textContent = full;
    chat.messages.push({ role: "assistant", text: full, ts: Date.now() });
    await persist();
  } catch (e) {
    out.className = "bubble err";
    out.textContent = t("chat.error", { msg: String(e?.message || e) }, getLang());
  } finally {
    setBusy(false);
    scrollDown();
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
  if (state.loading) pill.textContent = t("status.loading");
  else if (state.engine) { pill.textContent = state.engine.mock ? t("status.test") : t("status.ready"); pill.classList.add("ok"); }
  else if (state.gpu && !state.gpu.ok) { pill.textContent = t("status.nogpu"); pill.classList.add("bad"); }
  else if (state.gpu && state.downloaded[currentId()]) pill.textContent = t("status.downloaded");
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
    const loaded = state.engine && state.engineId === id;
    const card = el("div", `model${state.modelKey === key ? " active" : ""}`);
    card.dataset.model = key;
    card.append(el("div", "mt", t(`model.${key}`)), el("div", "md", t(`model.${key}.d`)),
      el("div", "md", t("model.size", { dl: fmtMB(m.downloadMB), mem: fmtMB(m.memoryMB) })));
    const bar = el("div", "mb");
    const main = el("button", "go");
    main.type = "button";
    if (loaded) { main.textContent = `✔ ${t("model.ready")}`; main.disabled = true; main.className = ""; }
    else if (state.downloaded[id]) main.textContent = t("model.use");
    else main.textContent = t("model.download", { mb: fmtMB(m.downloadMB) });
    main.disabled = main.disabled || state.loading;
    main.onclick = () => startModel(key);
    bar.append(main);
    if (state.downloaded[id]) {
      const rm = el("button", "", t("model.delete"));
      rm.type = "button";
      rm.disabled = state.loading;
      rm.onclick = async () => {
        if (loaded) { try { await state.engine.unload?.(); } catch { /* ignore */ } state.engine = null; state.engineId = null; }
        await llm.deleteDownloaded(id);
        state.downloaded[id] = false;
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

async function startModel(key) {
  if (state.loading) return;
  state.modelKey = key;
  store.setSetting("model", key).catch(() => {});
  const id = currentId();
  if (state.engine) { try { await state.engine.unload?.(); } catch { /* ignore */ } state.engine = null; state.engineId = null; }
  state.loading = true;
  setMsg($("aiMsg"), "");
  renderModels(); updateStatus(); renderEmpty(); setProgress(0, "");
  try {
    state.engine = await llm.loadEngine(id, (r) => setProgress(r.progress ?? 0, r.text || ""));
    state.engineId = id;
    state.downloaded[id] = true;
  } catch (e) {
    const k = llm.errorKey(e);
    const detail = k === "err.other" ? ` ${String(e?.message || e).slice(0, 160)}` : "";
    setMsg($("aiMsg"), t(k) + detail, "bad");
  } finally {
    state.loading = false;
    setProgress(1, "");
    renderModels(); updateStatus(); renderEmpty();
  }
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

  if ("serviceWorker" in navigator) navigator.serviceWorker.register(new URL("sw.js", base)).catch(() => {});

  state.gpu = await llm.checkWebGPU();
  state.f16 = state.gpu.f16 !== false;
  if (state.gpu.ok) for (const key of Object.keys(llm.MODELS)) { const id = llm.modelId(key, state.f16); state.downloaded[id] = await llm.isDownloaded(id); }
  renderGpu(); renderModels(); updateStatus(); renderEmpty();
  document.body.dataset.ready = "1";
  if (state.gpu.ok && state.downloaded[currentId()]) startModel(state.modelKey);
}
init();
