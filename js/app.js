// Local Friend. Everything runs on the device: no account, no server, no tracking.
import { detectCrisis, wantsRomance, unsafeReply, primaryKind, resourcesFor, RESOURCES } from "./crisis.js";
import { buildMessages, cleanReply, isRepeat, exampleReplies, generationParams } from "./prompts.js";
import { suggestNote } from "./memory.js";
import * as tools from "./tools.js";
import { detectLanguage } from "./lang.js";
import { t, setLang, getLang, browserLang, applyI18n, LANGS } from "./i18n.js";
import * as store from "./store.js";
import * as llm from "./llm.js";
import { BUILD } from "./build.js";

export const APP_VERSION = "0.2.0";
const $ = (id) => document.getElementById(id);
const base = new URL("..", import.meta.url); // the app folder, works under any path (GitHub Pages)

const state = {
  gpu: null, f16: true, modelKey: "small", engine: null, engineId: null, loading: false,
  downloaded: {}, chat: store.newChat(), notes: [], busy: false,
  langPref: "auto", convLang: null, progress: null, pendingBubble: null, swBuild: null, reloadWhenIdle: false,
  moods: [], journal: [], suggest: true, stopRequested: false, editingNote: null,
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
  renderHelp(); renderModels(); renderNotes(); renderChat(); updateStatus(); renderEmpty(); renderGpu(); renderTools();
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
  if (name !== "tools") stopBreathing();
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
  // Outside Switzerland: a directory of free helplines, and 112 across Europe.
  const intl = $("helpIntl");
  const a = el("a", "alt", "🌐 findahelpline.com");
  a.href = "https://findahelpline.com"; a.target = "_blank"; a.rel = "noopener noreferrer";
  const ra = el("div", "ra"); ra.append(a);
  intl.replaceChildren(el("div", "rt", t("res.intl")), el("div", "rd", t("res.intl.d")), ra);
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
  for (const m of msgs) {
    if (m.role === "card") { c.append(crisisCard(m)); continue; }
    const b = bubble(m.role, m.text, !!m.error);
    if (m.stopped) b.append(el("span", "stopped", t("chat.stopped")));
    c.append(b);
    if (m.role === "user" && m.suggest && m.suggestState !== "no") c.append(suggestRow(m));
  }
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
  try { await store.saveChat(c); await store.setSetting("lastChat", c.id); } catch { /* storage full: the chat still works for now */ }
}

// "Remember this about you?" under a message: only saved when the user taps Save.
function suggestRow(m) {
  const box = el("div", `suggest${m.suggestState === "saved" ? " done" : ""}`);
  if (m.suggestState === "saved") { box.textContent = `${t("mem.saved")}`; return box; }
  box.append(document.createTextNode(`💡 ${t("mem.suggest")} `), el("q", "", m.suggest));
  const row = el("div", "row-wrap");
  const yes = el("button", "chip", t("mem.save")); yes.type = "button"; yes.dataset.act = "save";
  const no = el("button", "chip", t("mem.no")); no.type = "button"; no.dataset.act = "no";
  yes.onclick = async () => {
    await store.addNote(m.suggest);
    state.notes = await store.listNotes();
    m.suggestState = "saved"; renderNotes(); renderChat(); await persist();
  };
  no.onclick = async () => { m.suggestState = "no"; renderChat(); await persist(); };
  row.append(yes, no);
  box.append(row);
  return box;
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
  const userMsg = { role: "user", text, ts: Date.now() };
  if (state.suggest) { const sug = suggestNote(text, state.notes); if (sug) userMsg.suggest = sug; }
  chat.messages.push(userMsg);
  $("input").value = ""; autosize();
  renderChat(); renderEmpty();
  const out = bubble("ai", "");
  out.append(typingDots());
  state.pendingBubble = out;
  $("chat").append(out); scrollDown();
  setBusy(true);
  state.stopRequested = false;
  // Show the words as they come, at most once per frame (smooth on a phone, no layout storm).
  let shown = ""; let frame = 0;
  const onToken = (s) => {
    shown = s;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      showHint("");
      out.classList.add("streaming");
      out.textContent = cleanReply(shown, { final: false }) || shown;
      scrollDown();
    });
  };
  try {
    const history = chat.messages.filter((m) => (m.role === "user" || m.role === "assistant") && !m.error);
    const mood = latestMood();
    const args = { history, lang, notes: state.notes, crisis: crisisRecent(), mood };
    const id = state.engineId || await llm.resolveModelId(state.modelKey, state.f16);
    if (!llm.isLoaded() || llm.isSuspect() || llm.isLoading()) showHint(t("status.loading"));
    const onProgress = (r) => { setProgress(r.progress ?? 0, r.text || ""); updateStatus(); };
    let full = cleanReply(await llm.streamChat(buildMessages(args), onToken, { id, onProgress }));
    // Small models copy their earlier answers. A copy is thrown away and written again once, a bit more freely.
    const earlier = [...history.filter((m) => m.role === "assistant").map((m) => m.text), ...exampleReplies(lang)];
    if (!state.stopRequested && full && isRepeat(full, earlier)) {
      out.classList.remove("streaming");
      out.replaceChildren(typingDots());
      const again = cleanReply(await llm.streamChat(buildMessages({ ...args, retry: true }), onToken, { id, onProgress, gen: generationParams({ retry: true }) }));
      if (again && (!isRepeat(again, earlier) || state.stopRequested)) full = again;
    }
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    showHint("");
    out.classList.remove("streaming");
    const stopped = state.stopRequested;
    if (!full && stopped) {
      out.remove(); // stopped before the first word: nothing to keep
    } else {
      if (!full) full = "…";
      if (unsafeReply(full)) full = t("chat.unsafe", {}, lang);
      out.textContent = full;
      const msg = { role: "assistant", text: full, ts: Date.now() };
      if (stopped) { msg.stopped = true; out.append(el("span", "stopped", t("chat.stopped"))); }
      chat.messages.push(msg);
    }
    await persist();
  } catch (e) {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    const { friendly, detail } = describeError(e);
    out.className = "bubble err";
    out.replaceChildren(document.createTextNode(friendly));
    attachDetails(out, detail);
    chat.messages.push({ role: "assistant", text: friendly, local: true, error: true, ts: Date.now() });
    await persist();
  } finally {
    state.pendingBubble = null;
    state.stopRequested = false;
    setBusy(false);
    scrollDown();
    if (state.reloadWhenIdle) location.reload();
  }
}
function typingDots() {
  const d = el("span", "typing");
  d.setAttribute("role", "status");
  d.setAttribute("aria-label", t("chat.typing"));
  d.append(el("i"), el("i"), el("i"));
  return d;
}
function latestMood() { return state.moods[0] || null; }

$("composer").onsubmit = (e) => { e.preventDefault(); send($("input").value); };
$("stop").onclick = () => { state.stopRequested = true; llm.interrupt(); try { state.engine?.interruptGenerate(); } catch { /* ignore */ } };
function autosize() { const i = $("input"); i.style.height = "auto"; i.style.height = `${Math.min(i.scrollHeight, 120)}px`; }
$("input").addEventListener("input", autosize);
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer: fine)").matches) { e.preventDefault(); send($("input").value); }
});

$("newChat").onclick = () => { if (state.busy) return; state.chat = store.newChat(); state.convLang = null; showHint(""); store.setSetting("lastChat", null).catch(() => {}); renderChat(); renderEmpty(); };
// Conversation starters on the empty chat. The text goes in the box first, so it is never lost.
document.querySelectorAll("[data-start]").forEach((b) => (b.onclick = () => { $("input").value = t(b.dataset.start); autosize(); send($("input").value); }));
$("startCalm").onclick = () => { showTab("tools"); openTool("breathe"); };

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
  $("suggestToggle").checked = state.suggest;
  if (!state.notes.length) { const li = el("li"); li.append(el("span", "t", t("me.empty"))); ul.append(li); return; }
  for (const n of state.notes) {
    const li = el("li");
    if (state.editingNote === n.id) {
      const form = el("form", "row note-edit");
      const input = el("input"); input.type = "text"; input.maxLength = 300; input.value = n.text; input.setAttribute("aria-label", t("me.edit"));
      const save = el("button", "primary small", t("me.save")); save.type = "submit";
      const cancel = el("button", "chip", t("me.cancel")); cancel.type = "button";
      form.onsubmit = async (e) => { e.preventDefault(); await store.updateNote(n.id, input.value); state.editingNote = null; state.notes = await store.listNotes(); renderNotes(); };
      cancel.onclick = () => { state.editingNote = null; renderNotes(); };
      form.append(input, save, cancel);
      li.append(form);
      ul.append(li);
      setTimeout(() => input.focus(), 0);
      continue;
    }
    const edit = el("button", "edit", t("me.edit"));
    edit.type = "button";
    edit.onclick = () => { state.editingNote = n.id; renderNotes(); };
    const del = el("button", "del", t("me.delete"));
    del.type = "button";
    del.onclick = async () => { await store.deleteNote(n.id); state.notes = await store.listNotes(); renderNotes(); };
    li.append(el("span", "t", n.text), edit, del);
    ul.append(li);
  }
}
$("suggestToggle").onchange = async (e) => { state.suggest = e.target.checked; await store.setSetting("suggestNotes", state.suggest); };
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
  state.moods = []; state.journal = []; state.suggest = true;
  setTheme("auto");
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
  state.moods = await store.getList("moods");
  state.journal = await store.getList("journal");
  state.suggest = (await store.getSetting("suggestNotes")) !== false;
  // Reopen the chat you were in (it is saved on the device after every message).
  const lastId = await store.getSetting("lastChat");
  if (lastId) { const last = await store.getChat(lastId); if (last?.messages?.length) state.chat = last; }
  setTheme(readTheme(), { save: false });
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

// ---------- feel-better tools (no AI needed) ----------
let currentTool = null;
function openTool(name) {
  stopBreathing();
  currentTool = name;
  $("toolsHome").classList.toggle("hidden", !!name);
  document.querySelectorAll("#tab-tools .tool").forEach((d) => d.classList.toggle("hidden", d.id !== `tool-${name}`));
  if (name === "breathe") resetBreathing();
  if (name === "ground") startGrounding();
  if (name === "journal" && !journalPrompt) newJournalPrompt();
  $("tab-tools").scrollTop = 0;
}
document.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => openTool(b.dataset.tool)));
document.querySelectorAll("#tab-tools .back").forEach((b) => (b.onclick = () => openTool(null)));
$("sosAll").onclick = () => showTab("help");
$("moodHelp").onclick = () => showTab("help");

function renderTools() {
  renderMoodForm(); renderMoodHistory(); renderJournal();
  if (currentTool === "breathe" && !breath.timer) resetBreathing();
  if (currentTool === "ground") renderGrounding();
  if (journalPrompt) $("journalPrompt").textContent = journalPrompt;
}
// The crisis card also guards what you type into the tools: the same plain-code check as the chat.
function toolCrisis(box, text) {
  box.replaceChildren();
  const c = detectCrisis(text);
  if (!c.crisis) return false;
  box.append(crisisCard({ cats: c.categories, lang: detectLanguage(text) || getLang() }));
  return true;
}

// mood check-in
const mood = { level: 0, tags: new Set() };
function renderMoodForm() {
  const faces = $("moodFaces");
  faces.replaceChildren(...tools.MOODS.map((m) => {
    const b = el("button", `face${mood.level === m.level ? " on" : ""}`);
    b.type = "button"; b.dataset.mood = m.level;
    b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(mood.level === m.level));
    b.append(el("span", "", m.emoji), document.createTextNode(t(`mood.l${m.level}`)));
    b.onclick = () => { mood.level = m.level; renderMoodForm(); };
    return b;
  }));
  $("moodTags").replaceChildren(...tools.MOOD_TAGS.map((tag) => {
    const b = el("button", `chip${mood.tags.has(tag) ? " on" : ""}`, t(`mood.tag.${tag}`));
    b.type = "button"; b.dataset.tag = tag;
    b.setAttribute("aria-pressed", String(mood.tags.has(tag)));
    b.onclick = () => { if (mood.tags.has(tag)) mood.tags.delete(tag); else mood.tags.add(tag); renderMoodForm(); };
    return b;
  }));
}
function renderMoodHistory() {
  const days = tools.moodDays(state.moods, 14);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  $("moodStrip").replaceChildren(...days.map((d) => {
    const cell = el("div", `d${d.day === today.getTime() ? " today" : ""}`);
    cell.title = new Date(d.day).toLocaleDateString(getLang());
    cell.append(el("span", "", d.avg == null ? "·" : tools.emojiFor(d.avg)), document.createTextNode(new Date(d.day).toLocaleDateString(getLang(), { weekday: "narrow" })));
    return cell;
  }));
  const ul = $("moodList");
  ul.replaceChildren();
  $("moodDelAll").classList.toggle("hidden", !state.moods.length);
  if (!state.moods.length) { const li = el("li"); li.append(el("span", "t", t("mood.empty"))); ul.append(li); return; }
  for (const m of state.moods.slice(0, 10)) {
    const li = el("li");
    const words = [t(`mood.l${m.level}`), ...(m.tags || []).map((x) => t(`mood.tag.${x}`))].join(" · ");
    const span = el("span", "t");
    span.append(document.createTextNode(`${tools.emojiFor(m.level)} ${words}`));
    if (m.note) span.append(el("span", "meta", `“${m.note}”`));
    span.append(el("span", "meta", new Date(m.ts).toLocaleString(getLang(), { dateStyle: "medium", timeStyle: "short" })));
    const del = el("button", "del", t("me.delete")); del.type = "button";
    del.onclick = async () => { state.moods = state.moods.filter((x) => x.id !== m.id); await store.setList("moods", state.moods); renderMoodHistory(); };
    li.append(span, del);
    ul.append(li);
  }
}
$("moodSave").onclick = async () => {
  if (!mood.level) { setMsg($("moodMsg"), t("mood.pick"), "bad"); return; }
  const note = $("moodNote").value.replace(/\s+/g, " ").trim().slice(0, 200);
  const entry = { id: store.newId(), level: mood.level, tags: [...mood.tags], note, ts: Date.now() };
  state.moods = tools.addEntry(state.moods, entry, tools.MAX_MOODS);
  try { await store.setList("moods", state.moods); } catch { /* storage full */ }
  const crisis = toolCrisis($("moodCrisis"), note);
  $("moodLow").classList.toggle("hidden", crisis || entry.level > 2);
  setMsg($("moodMsg"), t("mood.saved"), "ok");
  mood.level = 0; mood.tags.clear(); $("moodNote").value = "";
  renderMoodForm(); renderMoodHistory();
};
$("moodTalk").onclick = () => { showTab("chat"); $("input").value = t("mood.talk.prefill"); autosize(); $("input").focus(); };
$("moodBreathe").onclick = () => openTool("breathe");
$("moodDelAll").onclick = async () => {
  if (!confirm(t("mood.confirm"))) return;
  state.moods = []; await store.setList("moods", []); renderMoodHistory();
};

// breathing
const breath = { kind: "box", timer: null, steps: [], i: 0, left: 0 };
function resetBreathing() {
  stopBreathing();
  document.querySelectorAll("[data-breath]").forEach((b) => b.classList.toggle("on", b.dataset.breath === breath.kind));
  $("breathDesc").textContent = t(`breathe.${breath.kind}.d`);
  const c = $("breathCircle");
  c.style.transitionDuration = "0.6s";
  c.dataset.phase = "idle";
  $("breathLabel").textContent = "";
  $("breathCount").textContent = "";
  $("breathRound").textContent = t("breathe.ready");
  $("breathGo").textContent = t("breathe.start");
}
function stopBreathing() {
  if (breath.timer) { clearInterval(breath.timer); breath.timer = null; }
}
function breathStep() {
  const st = breath.steps[breath.i];
  const c = $("breathCircle");
  const prev = breath.steps[breath.i - 1];
  // "hold" keeps the size the circle had: full after breathing in, small after breathing out
  const phase = st.key === "hold" ? (prev?.key === "out" ? "hold-empty" : "hold-full") : st.key;
  c.style.transitionDuration = `${st.s}s`;
  c.dataset.phase = phase;
  $("breathLabel").textContent = t(`breathe.${st.key}`);
  breath.left = st.s;
  $("breathCount").textContent = String(breath.left);
  $("breathRound").textContent = t("breathe.round", { r: st.round, n: tools.BREATHING[breath.kind].rounds });
}
function startBreathing() {
  stopBreathing();
  breath.steps = tools.breathPlan(breath.kind);
  breath.i = 0;
  $("breathGo").textContent = t("breathe.stop");
  breathStep();
  breath.timer = setInterval(() => {
    breath.left -= 1;
    if (breath.left > 0) { $("breathCount").textContent = String(breath.left); return; }
    breath.i += 1;
    if (breath.i >= breath.steps.length) {
      stopBreathing();
      const c = $("breathCircle");
      c.style.transitionDuration = "1s";
      c.dataset.phase = "done";
      $("breathLabel").textContent = "✓";
      $("breathCount").textContent = "";
      $("breathRound").textContent = t("breathe.done");
      $("breathGo").textContent = t("breathe.start");
      return;
    }
    breathStep();
  }, 1000);
}
$("breathGo").onclick = () => { if (breath.timer) resetBreathing(); else startBreathing(); };
document.querySelectorAll("[data-breath]").forEach((b) => (b.onclick = () => { breath.kind = b.dataset.breath; resetBreathing(); }));
document.addEventListener("visibilitychange", () => { if (document.hidden && breath.timer) resetBreathing(); });

// 5-4-3-2-1 grounding
const ground = { step: 0, taps: 0 };
function startGrounding() { ground.step = 0; ground.taps = 0; renderGrounding(); }
function renderGrounding() {
  const done = ground.step >= tools.GROUNDING.length;
  $("groundDone").classList.toggle("hidden", !done);
  $("groundNext").classList.toggle("hidden", done);
  $("groundRestart").classList.toggle("hidden", !done);
  document.querySelector("#tool-ground .ground-card").classList.toggle("hidden", done);
  if (done) return;
  const g = tools.GROUNDING[ground.step];
  $("groundNum").textContent = String(g.n);
  $("groundText").textContent = t(`ground.${g.sense}`, { n: g.n });
  $("groundDots").replaceChildren(...Array.from({ length: g.n }, (_, i) => {
    const d = el("button", `dot${i < ground.taps ? " on" : ""}`); d.type = "button";
    d.setAttribute("aria-label", `${i + 1}`);
    d.onclick = () => { ground.taps = Math.max(ground.taps, i + 1); if (ground.taps >= g.n) { setTimeout(groundNext, 450); } renderGrounding(); };
    return d;
  }));
}
function groundNext() { ground.step += 1; ground.taps = 0; renderGrounding(); }
$("groundNext").onclick = groundNext;
$("groundRestart").onclick = startGrounding;
$("groundCheckin").onclick = () => openTool("mood");

// journal
let journalPrompt = "";
function newJournalPrompt() { journalPrompt = tools.nextPrompt(getLang(), journalPrompt); $("journalPrompt").textContent = journalPrompt; }
$("journalAnother").onclick = newJournalPrompt;
function renderJournal() {
  const ul = $("journalList");
  ul.replaceChildren();
  $("journalDelAll").classList.toggle("hidden", !state.journal.length);
  if (!state.journal.length) { const li = el("li"); li.append(el("span", "t", t("journal.empty"))); ul.append(li); return; }
  for (const j of state.journal.slice(0, 30)) {
    const li = el("li");
    const span = el("span", "t");
    span.append(el("span", "meta", `${new Date(j.ts).toLocaleString(getLang(), { dateStyle: "medium", timeStyle: "short" })}${j.prompt ? ` · ${j.prompt}` : ""}`), document.createTextNode(j.text));
    const del = el("button", "del", t("journal.delete")); del.type = "button";
    del.onclick = async () => { state.journal = state.journal.filter((x) => x.id !== j.id); await store.setList("journal", state.journal); renderJournal(); };
    li.append(span, del);
    ul.append(li);
  }
}
$("journalSave").onclick = async () => {
  const text = $("journalText").value.trim();
  if (!text) return;
  const entry = { id: store.newId(), prompt: journalPrompt, text: text.slice(0, 4000), ts: Date.now() };
  state.journal = tools.addEntry(state.journal, entry, tools.MAX_JOURNAL);
  try { await store.setList("journal", state.journal); } catch { /* storage full */ }
  toolCrisis($("journalCrisis"), text);
  $("journalText").value = "";
  setMsg($("journalMsg"), t("journal.saved"), "ok");
  renderJournal();
};
$("journalTalk").onclick = () => {
  const text = $("journalText").value.trim();
  showTab("chat");
  if (text) { $("input").value = text.slice(0, 2000); autosize(); }
  $("input").focus();
};
$("journalDelAll").onclick = async () => {
  if (!confirm(t("journal.confirm"))) return;
  state.journal = []; await store.setList("journal", []); renderJournal();
};

// ---------- light / dark ----------
const THEME_KEY = "friend-theme";
function readTheme() { try { const v = localStorage.getItem(THEME_KEY); return v === "light" || v === "dark" ? v : "auto"; } catch { return "auto"; } }
function setTheme(theme, { save = true } = {}) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") root.dataset.theme = theme; else delete root.dataset.theme;
  if (save) { try { if (theme === "auto") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, theme); } catch { /* no storage */ } }
  const light = "#faf6f0", dark = "#14161a";
  $("themeLight").content = theme === "dark" ? dark : light;
  $("themeDark").content = theme === "light" ? light : dark;
  $("themeSelect").value = theme;
}
$("themeSelect").onchange = (e) => setTheme(e.target.value);

init();
