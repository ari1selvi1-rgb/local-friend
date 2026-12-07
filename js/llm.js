// On-device AI with WebLLM (MLC). Runs on the phone's graphics chip through WebGPU.
// The model is downloaded once from Hugging Face and then kept in the browser cache.
//
// Cached (on disk) and loaded (in memory, this session) are different things.
// "Ready" must only be shown after a load in *this* session has actually finished.
// iOS may freeze or kill the web worker (or the GPU) while the page's JS is still
// around; in that case the engine object looks fine but it cannot answer.

import { BUILD } from "./build.js";
import { generationParams } from "./prompts.js";

export const MODELS = {
  small: { key: "small", base: "Qwen2.5-0.5B-Instruct", downloadMB: 280, memoryMB: 950 },
  better: { key: "better", base: "Qwen2.5-1.5B-Instruct", downloadMB: 870, memoryMB: 1650 },
};

const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const URL_MOCK = params.has("mock-ai");

const hooks = {
  mock: URL_MOCK,
  instant: false,
  failNext: 0,
  hangNext: 0,        // test only: the next generate never answers (like a worker that iOS froze)
  loadCount: 0,
  loadImpl: null,
  watchdogMs: 60000,  // no answer/token for this long = the engine is dead, reload it
  maxTokens: null,    // test only: override the answer length
  repeatNext: 0,
  tokenDelay: 15,     // test only: ms between pieces of the test engine's answer      // test only: the test engine repeats its previous answer (to test the anti-copy retry)
};

function withTimeout(promise, ms, what) {
  // The loser of the race may fail later (e.g. "Object has already been disposed" after we gave up on it): never leave that unhandled.
  Promise.resolve(promise).catch(() => {});
  if (!ms || ms <= 0) return promise;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => { const e = new Error(`${what}: no response after ${Math.round(ms / 1000)}s`); e.name = "EngineTimeoutError"; reject(e); }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
const quietly = (promise, ms = 3000) => withTimeout(Promise.resolve(promise), ms, "engine").catch(() => {});

/**
 * One mutex for everything that touches the engine: load, generate, unload. An engine must never be unloaded
 * (or replaced) while a generate is still running on it, and two loads must never overlap.
 */
let chain = Promise.resolve();
function withLock(fn) {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}
const note = (what) => { try { hooks.log?.push(what); } catch { /* test only */ } };

// ---- crash breadcrumb ----
// iOS kills the whole page (no error, no event) when the AI uses too much memory. We write a note before loading or
// answering and remove it after; if the app starts and the note is still there, the last attempt crashed.
const CRUMB = "friend-ai-busy";
function crumbSet(id, phase) { try { localStorage.setItem(CRUMB, JSON.stringify({ id, phase, t: Date.now() })); } catch { /* no storage */ } }
export function clearCrash() { try { localStorage.removeItem(CRUMB); } catch { /* no storage */ } }
export function lastRunCrashed() {
  try { const v = localStorage.getItem(CRUMB); return v ? JSON.parse(v) : null; } catch { return null; }
}

export const isMock = () => hooks.mock;
export function configureLlm(opts = {}) {
  if (opts.reset) resetSession();
  for (const k of Object.keys(opts)) if (k !== "reset") hooks[k] = opts[k];
  exposeTest();
}

let webllm = null;
async function lib() {
  if (!webllm) webllm = await import("../vendor/web-llm/index.js");
  return webllm;
}

/** Can this browser run the AI? {ok, f16, reason} */
export async function checkWebGPU() {
  if (hooks.mock) return { ok: true, f16: true, mock: true };
  if (typeof navigator === "undefined" || !("gpu" in navigator)) return { ok: false, reason: "no-webgpu" };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { ok: false, reason: "no-adapter" };
    return { ok: true, f16: adapter.features.has("shader-f16"), maxBuffer: adapter.limits?.maxBufferSize };
  } catch (e) {
    return { ok: false, reason: "error", detail: String(e?.message || e) };
  }
}

/** f16 builds are faster; older GPUs without shader-f16 get the f32 build of the same model. */
export const modelId = (key, f16 = true) => `${MODELS[key].base}-${f16 ? "q4f16_1" : "q4f32_1"}-MLC`;
export const otherId = (id) => {
  if (!id) return null;
  if (id.includes("-q4f16_1-")) return id.replace("-q4f16_1-", "-q4f32_1-");
  if (id.includes("-q4f32_1-")) return id.replace("-q4f32_1-", "-q4f16_1-");
  return null;
};
export const keyFromId = (id) => Object.keys(MODELS).find((k) => id && id.startsWith(MODELS[k].base)) || null;

const memDownloaded = new Set();
function mockCacheHas(id) {
  if (hooks.downloaded) return hooks.downloaded.has(id);
  if (memDownloaded.has(id)) return true;
  try { return typeof localStorage !== "undefined" && localStorage.getItem("mock-ai-downloaded") === id; } catch { return false; }
}
function mockCacheAdd(id) {
  memDownloaded.add(id);
  try { localStorage.setItem("mock-ai-downloaded", id); } catch { /* node */ }
  hooks.downloaded?.add(id);
}
function mockCacheRemove(id) {
  memDownloaded.delete(id);
  hooks.downloaded?.delete(id);
  try { if (localStorage.getItem("mock-ai-downloaded") === id) localStorage.removeItem("mock-ai-downloaded"); } catch { /* node */ }
}

export async function isDownloaded(id) {
  if (!id) return false;
  if (hooks.mock) return mockCacheHas(id);
  try {
    const w = await lib();
    return await w.hasModelInCache(id, w.prebuiltAppConfig);
  } catch { return false; }
}

/** Prefer the GPU-matching build; if only the other build is cached, use that so we don't re-download. */
export async function resolveModelId(key, preferF16 = true) {
  const preferred = modelId(key, preferF16);
  const other = modelId(key, !preferF16);
  if (await isDownloaded(preferred)) return preferred;
  if (await isDownloaded(other)) return other;
  return preferred;
}

export async function deleteDownloaded(id) {
  if (session.id === id || session.id === otherId(id)) await unloadSession();
  if (hooks.mock) { mockCacheRemove(id); if (otherId(id)) mockCacheRemove(otherId(id)); return; }
  const w = await lib();
  await w.deleteModelAllInfoInCache(id, w.prebuiltAppConfig);
  const alt = otherId(id);
  if (alt) try { await w.deleteModelAllInfoInCache(alt, w.prebuiltAppConfig); } catch { /* ignore */ }
}

// ---- session: what is actually in memory right now ----
const session = {
  engine: null,
  worker: null,
  workerName: null,
  id: null,
  loaded: false,
  loading: null,
  suspect: false,
  recoveries: 0,
};
let loadGen = 0;
let listener = null;

export const setSessionListener = (fn) => { listener = fn; };
function snapshot() {
  return {
    engine: session.engine, id: session.id, loaded: session.loaded,
    loading: !!session.loading || waitingForLoad > 0, suspect: session.suspect, recoveries: session.recoveries, worker: session.worker,
  };
}
function notify() { try { listener?.(snapshot()); } catch { /* UI shouldn't break the engine */ } }

export const isLoaded = () => !!(session.loaded && session.engine && session.id && !session.suspect);
export const isLoading = () => !!session.loading || waitingForLoad > 0;
export const isSuspect = () => session.suspect;
export const currentEngineId = () => (session.loaded ? session.id : null);
export const getSession = () => snapshot();
export function markSuspect() {
  if (session.engine || session.loaded) session.suspect = true;
  notify();
}

export async function unloadSession() {
  // Stop any running answer first, then wait for it to finish before tearing the engine down.
  try { session.engine?.interruptGenerate?.(); } catch { /* ignore */ }
  return withLock(unloadNow);
}

async function unloadNow() {
  note("unload:start");
  loadGen += 1;
  const engine = session.engine;
  const worker = session.worker;
  session.engine = null;
  session.worker = null;
  session.workerName = null;
  session.loaded = false;
  session.suspect = false;
  session.id = null;
  notify();
  await quietly(engine?.unload?.());
  try { worker?.terminate?.(); } catch { /* already dead */ }
  note("unload:end");
}

export function resetSession() {
  try { session.worker?.terminate?.(); } catch { /* ignore */ }
  session.engine = null;
  session.worker = null;
  session.id = null;
  session.loaded = false;
  session.loading = null;
  session.suspect = false;
  session.recoveries = 0;
  loadGen += 1;
}

/** Keep the engine object (so the UI might still think it is ready) but make the next generate fail — like iOS killing the worker. */
export function simulateWorkerCrash() {
  if (session.engine) session.engine.dead = true;
  session.suspect = true;
  notify();
}

export function isEngineLost(e) {
  const msg = `${e?.name || ""} ${e?.message || e}`;
  return /already been disposed|has been disposed|Object.*disposed|disposed|EngineTimeout|ModelNotLoaded|WorkerEngineModelNotLoaded|not loaded before trying to complete|DeviceLost|device (was )?lost|Instance (reference|dropped)|GPUDevice.*lost|worker.*(died|terminated|killed|error)|Failed to execute 'postMessage'/i.test(msg);
}

/** Pill / UI state. Ready is only when the model is in memory in this session. */
export function statusKind({ loading, loaded, gpuOk, downloaded } = {}) {
  if (loading) return "loading";
  if (loaded) return "ready";
  if (gpuOk === false) return "nogpu";
  if (downloaded) return "downloaded";
  return "get";
}

// ---- test / mock engine ----
const SCRIPT = {
  en: [
    "That sounds like a really heavy day. It makes sense that you're tired. What was the hardest part of it?",
    "I hear you. I'm not sure \"I always mess everything up\" is quite fair though: what actually went wrong today, and what went fine?",
    "Thanks for telling me. Is there someone close to you, a friend or a family member, who knows how you've been feeling lately?",
    "Okay, that makes sense. When you picture tomorrow, what's the part you're dreading the most?",
    "That's a lot to carry on your own. What usually helps you switch off for a bit?",
  ],
  fr: [
    "Ça a l'air d'avoir été une journée vraiment lourde. C'est normal d'être fatigué. Qu'est-ce qui a été le plus dur ?",
    "Je t'entends. Mais « je rate toujours tout », je ne suis pas sûr que ce soit juste : qu'est-ce qui s'est vraiment mal passé, et qu'est-ce qui s'est bien passé ?",
    "Merci de me le dire. Est-ce qu'il y a quelqu'un de proche, un ami ou quelqu'un de ta famille, qui sait comment tu te sens ces temps ?",
    "D'accord, je comprends. Quand tu penses à demain, qu'est-ce qui te fait le plus peur ?",
  ],
  de: [
    "Das klingt nach einem echt schweren Tag. Kein Wunder, dass du müde bist. Was war der schwierigste Teil?",
    "Ich höre dich. Ob « ich vermassle immer alles » wirklich stimmt, weiß ich nicht: Was ist heute genau schiefgelaufen, und was lief gut?",
    "Danke, dass du es mir sagst. Gibt es jemanden, der weiss, wie es dir in letzter Zeit geht?",
  ],
};

function notLoadedError() {
  const e = new Error("Model not loaded before trying to complete ChatCompletionRequest. Please ensure you have called MLCEngine.reload(model) to load the model before initiating APIs, or initialize your engine using CreateMLCEngine() with a valid model configuration.");
  e.name = "ModelNotLoadedError";
  return e;
}

function disposedError() {
  // The message TVM/WebLLM gives when a tensor or the whole engine is used after it was freed (e.g. after the GPU device was lost).
  return new Error("Object has already been disposed");
}

function mockEngine(id) {
  let stop = false; let n = 0; let lastText = "";
  const engine = {
    mock: true,
    id,
    dead: false,
    interruptGenerate() { stop = true; },
    async unload() { note("engine:unload"); engine.dead = true; },
    chat: {
      completions: {
        async create(req) {
          if (engine.dead) throw notLoadedError();
          if (hooks.hangNext > 0) { hooks.hangNext -= 1; return new Promise(() => {}); }
          if (hooks.failNext > 0) { hooks.failNext -= 1; throw notLoadedError(); }
          if (hooks.disposedNext > 0) { hooks.disposedNext -= 1; throw disposedError(); }
          note("generate:start");
          stop = false;
          if (typeof window !== "undefined") {
            window.__lastMessages = req.messages;
            window.__requests = [...(window.__requests || []), { messages: req.messages, temperature: req.temperature, repetition_penalty: req.repetition_penalty, max_tokens: req.max_tokens }].slice(-20);
          }
          const sys = req.messages[0].content;
          const lang = /Reply in French/.test(sys) ? "fr" : /Reply in German/.test(sys) ? "de" : "en";
          let text;
          if (hooks.repeatNext > 0 && lastText) { hooks.repeatNext -= 1; text = lastText; } else text = SCRIPT[lang][n++ % SCRIPT[lang].length];
          lastText = text;
          let pieces = 0;
          return (async function* () {
            try {
              for (const piece of text.match(/.{1,10}/gs)) {
                if (stop) return;
                if (!hooks.instant) await new Promise((r) => setTimeout(r, hooks.tokenDelay));
                if (hooks.disposeMidStream > 0 && pieces === 2) { hooks.disposeMidStream -= 1; throw disposedError(); }
                pieces += 1;
                yield { choices: [{ delta: { content: piece } }] };
              }
            } finally { note("generate:end"); }
          })();
        },
      },
    },
  };
  return engine;
}

async function mockLoad(id, onProgress) {
  hooks.loadCount = (hooks.loadCount || 0) + 1;
  const steps = hooks.instant ? 1 : 10;
  const delay = hooks.instant ? 0 : 40;
  for (let i = 1; i <= steps; i++) {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    onProgress?.({ progress: i / steps, text: `Test download ${Math.round((i / steps) * 100)}%` });
  }
  mockCacheAdd(id);
  return { engine: mockEngine(id), id, worker: null };
}

// The worker tells us (over a BroadcastChannel) when the GPU device was lost. WebLLM then frees the model on its own,
// so from that moment the engine is gone even though our object is still around: never reuse it.
let gpuChannel = null;
function onGpuLost(info = {}) {
  if (info.reason === "destroyed") return; // we tore it down ourselves
  if (info.worker && session.workerName && info.worker !== session.workerName) return; // an old, already replaced worker
  session.suspect = true;
  session.loaded = false;
  note("device-lost");
  notify();
}
function listenForGpuLoss() {
  if (gpuChannel || typeof BroadcastChannel === "undefined") return;
  gpuChannel = new BroadcastChannel("friend-gpu");
  gpuChannel.onmessage = (e) => { if (e.data?.type === "device-lost") onGpuLost(e.data); };
}
let workerCount = 0;

function watchWorker(worker) {
  if (!worker) return;
  const lost = () => { session.suspect = true; session.loaded = false; notify(); };
  worker.addEventListener?.("error", lost);
  worker.addEventListener?.("messageerror", lost);
}

async function realLoad(id, onProgress) {
  hooks.loadCount = (hooks.loadCount || 0) + 1;
  const w = await lib();
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
  listenForGpuLoss();
  const workerName = `friend-${Date.now()}-${++workerCount}`;
  const worker = new Worker(new URL(`./llm-worker.js?v=${BUILD}`, import.meta.url), { type: "module", name: workerName });
  try {
    // Keep GPU memory small: 4k context (the model allows 32k, which would reserve far more memory) and small prefill steps.
    const engine = await w.CreateWebWorkerMLCEngine(worker, id, { initProgressCallback: (r) => onProgress?.(r) },
      { context_window_size: 4096, prefill_chunk_size: 512 });
    watchWorker(worker);
    return { engine, id, worker, workerName };
  } catch (e) {
    try { worker.terminate(); } catch { /* ignore */ }
    throw e;
  }
}

function shouldFallbackToF32(id, e) {
  return id.includes("-q4f16_1-") && /shader-f16|f16 is not supported|Required feature.*shader-f16/i.test(String(e?.message || e));
}

/** Download (first time) and start the model. Returns {engine, id} of what actually loaded (may be the f32 sibling). */
export async function loadEngineResolved(id, onProgress) {
  const load = hooks.loadImpl || (hooks.mock ? mockLoad : realLoad);
  try {
    return await load(id, onProgress);
  } catch (e) {
    const alt = otherId(id);
    if (alt && shouldFallbackToF32(id, e)) {
      onProgress?.({ progress: 0, text: "f16 not supported, trying compatible build…" });
      return await load(alt, onProgress);
    }
    throw e;
  }
}

/** Older helper: just the engine. Prefer ensureEngine(). */
export async function loadEngine(id, onProgress) {
  const r = await loadEngineResolved(id, onProgress);
  return r.engine;
}

/**
 * Make sure this model is loaded in memory in this session.
 * Joins an in-flight load of the same id. forceReload tears down a stale/dead engine first.
 */
let waitingForLoad = 0;
export function ensureEngine(id, opts = {}) {
  waitingForLoad += 1; // the UI shows "Loading AI…" from the moment of the request, even if it is queued behind an answer
  notify();
  return withLock(() => ensureEngineNow(id, opts)).finally(() => { waitingForLoad -= 1; notify(); });
}

async function ensureEngineNow(id, { onProgress, forceReload = false } = {}) {
  if (!id) throw new Error("No model id");
  if (!forceReload && isLoaded() && session.id === id) return session.engine;
  const work = doLoad(id, onProgress, forceReload);
  session.loading = work;
  notify();
  try {
    return await work;
  } finally {
    if (session.loading === work) {
      session.loading = null;
      notify();
    }
  }
}

async function doLoad(wantedId, onProgress, forceReload) {
  const gen = ++loadGen;
  if (session.engine && (forceReload || session.suspect || session.id !== wantedId || !session.loaded)) {
    const prev = session.engine;
    const prevWorker = session.worker;
    session.engine = null;
    session.worker = null;
    session.workerName = null;
    session.loaded = false;
    session.suspect = false;
    notify();
    await quietly(prev.unload?.()); // a dead worker never answers: do not wait for it
    try { prevWorker?.terminate?.(); } catch { /* ignore */ }
  }
  session.loaded = false;
  session.suspect = false;
  notify();
  crumbSet(wantedId, "load");
  let result;
  try {
    result = await loadEngineResolved(wantedId, onProgress);
  } finally {
    clearCrash(); // reached = the page survived the load (success or a normal error)
  }
  if (gen !== loadGen) {
    await quietly(result.engine.unload?.());
    try { result.worker?.terminate?.(); } catch { /* ignore */ }
    throw new Error("cancelled");
  }
  session.engine = result.engine;
  session.worker = result.worker || null;
  session.workerName = result.workerName || null;
  session.id = result.id;
  session.loaded = true;
  session.suspect = false;
  notify();
  return session.engine;
}

async function generate(engine, messages, onToken, gen = {}) {
  const ms = hooks.watchdogMs;
  const params = { ...generationParams(), ...gen };
  if (hooks.maxTokens) params.max_tokens = hooks.maxTokens;
  const stream = await withTimeout(engine.chat.completions.create({ messages, stream: true, ...params }), ms, "start of answer");
  const it = stream[Symbol.asyncIterator]();
  let text = "";
  while (true) {
    const { value: chunk, done } = await withTimeout(it.next(), ms, "answer");
    if (done) break;
    const piece = chunk.choices?.[0]?.delta?.content || "";
    if (piece) { text += piece; onToken?.(text); }
  }
  return text;
}

/** Stop the answer being written (the text so far is kept). */
export function interrupt() {
  try { session.engine?.interruptGenerate?.(); } catch { /* engine gone */ }
}

/**
 * Stream an answer. Makes sure the engine is loaded first.
 * If the worker/GPU has died (ModelNotLoadedError and similar), reloads once and retries.
 */
export function streamChat(messages, onToken, { id, onProgress, gen } = {}) {
  return withLock(async () => {
    const want = id || session.id;
    await ensureEngineNow(want, { onProgress, forceReload: session.suspect && session.id === want });
    crumbSet(want, "answer");
    try {
      return await generate(session.engine, messages, onToken, gen);
    } catch (e) {
      if (!isEngineLost(e)) throw e;
      // The engine is gone (disposed, device lost, worker dead): drop it and build a brand-new one, never reuse the old object.
      session.recoveries += 1;
      session.suspect = true;
      session.loaded = false;
      await ensureEngineNow(want, { onProgress, forceReload: true });
      crumbSet(want, "answer");
      return await generate(session.engine, messages, onToken, gen);
    } finally {
      clearCrash();
    }
  });
}

export function errorKey(e, { modelKey } = {}) {
  const msg = String(e?.message || e?.name || e);
  const large = modelKey === "better";
  if (/quota|QuotaExceeded|storage/i.test(msg)) return "err.storage";
  if (/out of memory|OOM|maxBufferSize|maxStorageBufferBindingSize|allocat/i.test(msg)) return large ? "err.memoryLarge" : "err.memory";
  if (/disposed|device (was )?lost|Instance reference|Instance dropped|DeviceLost/i.test(msg)) return large ? "err.memoryLarge" : "err.devicelost";
  if (/ModelNotLoaded|not loaded before trying to complete|EngineTimeout/i.test(msg)) return "err.reloadfailed";
  if (/fetch|network|NetworkError/i.test(msg)) return "err.network";
  return "err.other";
}

export function errorDetail(e) {
  const name = e?.name && e.name !== "Error" ? `${e.name}: ` : "";
  const msg = String(e?.message || e);
  const stack = e?.stack && !String(e.stack).startsWith(msg) ? `\n${e.stack}` : (e?.stack || "");
  return (name + msg + (stack && !msg.includes(String(e.stack).slice(0, 40)) ? `\n${stack}` : "")).trim().slice(0, 1200);
}

function exposeTest() {
  if (typeof window === "undefined" || !hooks.mock) return;
  window.__friendTest = {
    simulateWorkerCrash, markSuspect, isLoaded, isLoading, isSuspect, getSession,
    configureLlm, currentEngineId, ensureEngine, unloadSession, onGpuLost,
  };
}
exposeTest();
