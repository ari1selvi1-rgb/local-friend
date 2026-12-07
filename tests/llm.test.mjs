import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MODELS, modelId, otherId, resolveModelId, isDownloaded, deleteDownloaded,
  configureLlm, ensureEngine, streamChat, isLoaded, isLoading, isSuspect,
  getSession, markSuspect, simulateWorkerCrash, resetSession, unloadSession,
  isEngineLost, statusKind, errorKey, errorDetail, currentEngineId, keyFromId,
} from "../js/llm.js";

const small16 = modelId("small", true);
const small32 = modelId("small", false);
const better16 = modelId("better", true);

function reset() {
  configureLlm({ reset: true, mock: true, instant: true, failNext: 0, loadCount: 0, loadImpl: null, downloaded: new Set() });
}

test("statusKind: Ready only when loaded in this session, never from a cache flag alone", () => {
  assert.equal(statusKind({ loading: true, loaded: false, downloaded: true, gpuOk: true }), "loading");
  assert.equal(statusKind({ loading: false, loaded: false, downloaded: true, gpuOk: true }), "downloaded");
  assert.equal(statusKind({ loading: false, loaded: true, downloaded: true, gpuOk: true }), "ready");
  assert.equal(statusKind({ loading: true, loaded: true, downloaded: true, gpuOk: true }), "loading"); // still loading a reload
  assert.equal(statusKind({ loading: false, loaded: false, downloaded: false, gpuOk: true }), "get");
  assert.equal(statusKind({ loading: false, loaded: false, downloaded: false, gpuOk: false }), "nogpu");
});

test("otherId / keyFromId swap q4f16 and q4f32 and keep the same model family", () => {
  assert.equal(otherId(small16), small32);
  assert.equal(otherId(small32), small16);
  assert.equal(keyFromId(small16), "small");
  assert.equal(keyFromId(better16), "better");
  assert.equal(MODELS.small.base, "Qwen2.5-0.5B-Instruct");
});

// configureLlm doesn't expose downloaded back; set it properly:
test("resolveModelId with a real hooks.downloaded set", async () => {
  const downloaded = new Set([small32]);
  configureLlm({ reset: true, mock: true, instant: true, downloaded });
  assert.equal(await isDownloaded(small16), false);
  assert.equal(await isDownloaded(small32), true);
  assert.equal(await resolveModelId("small", true), small32);
  downloaded.add(small16);
  assert.equal(await resolveModelId("small", true), small16);
});

test("ensureEngine: not loaded until the load promise resolves; then isLoaded and the id matches", async () => {
  reset();
  assert.equal(isLoaded(), false);
  const p = ensureEngine(small16);
  assert.equal(isLoading(), true);
  assert.equal(isLoaded(), false);
  await p;
  assert.equal(isLoading(), false);
  assert.equal(isLoaded(), true);
  assert.equal(currentEngineId(), small16);
  assert.equal(await isDownloaded(small16), true);
});

test("reopen with a cached model: a new session is not Ready until it loads again", async () => {
  reset();
  await ensureEngine(small16);
  assert.equal(await isDownloaded(small16), true);
  const downloaded = new Set([small16]);
  configureLlm({ reset: true, mock: true, instant: true, downloaded, loadCount: 0 }); // new page
  assert.equal(isLoaded(), false, "cache is not the same as loaded in this session");
  assert.equal(statusKind({ loading: false, loaded: isLoaded(), downloaded: true, gpuOk: true }), "downloaded");
  await ensureEngine(small16);
  assert.equal(isLoaded(), true);
  assert.equal(getSession().id, small16);
});

test("worker crash mid-session: the stale engine throws; streamChat reloads once and still answers", async () => {
  reset();
  await ensureEngine(small16);
  const loadsAfterStart = (await import("../js/llm.js"));
  simulateWorkerCrash();
  assert.equal(isSuspect(), true);
  // isLoaded() is false once suspect, so the pill must not stay Ready
  assert.equal(isLoaded(), false);
  const text = await streamChat([{ role: "system", content: "Reply in English." }, { role: "user", content: "hi" }], () => {});
  assert.match(text, /heavy day|I hear you|Thanks for telling me/);
  assert.equal(isLoaded(), true);
  assert.equal(isSuspect(), false);
});

test("ModelNotLoadedError once: streamChat reloads and retries automatically", async () => {
  reset();
  await ensureEngine(small16);
  configureLlm({ failNext: 1 });
  const text = await streamChat([{ role: "system", content: "Reply in English." }, { role: "user", content: "hello" }], () => {});
  assert.match(text, /heavy day|I hear you|Thanks for telling me/);
  assert.equal(isLoaded(), true);
});

test("ModelNotLoadedError on the retry too is surfaced, not swallowed", async () => {
  reset();
  await ensureEngine(small16);
  configureLlm({ failNext: 2 }); // first generate + the retry after reload
  await assert.rejects(() => streamChat([{ role: "system", content: "Reply in English." }, { role: "user", content: "hello" }]), /ModelNotLoaded/);
});

test("isEngineLost recognises WebLLM and GPU-lost errors", () => {
  const e = (name, message) => { const x = new Error(message); x.name = name; return x; };
  assert.equal(isEngineLost(e("ModelNotLoadedError", "Model not loaded before trying to complete ChatCompletionRequest")), true);
  assert.equal(isEngineLost(e("WorkerEngineModelNotLoadedError", "something")), true);
  assert.equal(isEngineLost(e("Error", "DeviceLost: GPU device was lost")), true);
  assert.equal(isEngineLost(e("Error", "The network is busy")), false);
  assert.equal(errorKey(e("ModelNotLoadedError", "Model not loaded before trying to complete")), "err.reloadfailed");
  assert.equal(errorKey(e("Error", "OOM: out of memory"), { modelKey: "better" }), "err.memoryLarge");
  assert.equal(errorKey(e("Error", "OOM: out of memory"), { modelKey: "small" }), "err.memory");
  assert.match(errorDetail(e("ModelNotLoadedError", "Model not loaded")), /ModelNotLoadedError/);
});

test("q4f16 load failure because of shader-f16 falls back to q4f32 and records that id", async () => {
  reset();
  configureLlm({
    loadImpl: async (id, onProgress) => {
      if (id.includes("q4f16_1")) throw new Error("Required feature shader-f16 is not supported");
      onProgress?.({ progress: 1, text: "f32" });
      const { loadEngine } = await import("../js/llm.js");
      // build a mock engine by going through mock path: temporarily call default mock via ensure of f32 only
      const err = new Error("should load f32 via built-in mock — use internal");
      // We'll return a plain mock-like engine:
      return { engine: { mock: true, id, chat: { completions: { create: async () => ({ async *[Symbol.asyncIterator]() {} }) } }, async unload() {} }, id, worker: null };
    },
  });
  const engine = await ensureEngine(small16);
  assert.equal(currentEngineId(), small32);
  assert.equal(isLoaded(), true);
  assert.equal(engine.id, small32);
});

test("memory errors on the f16 build do not silently switch the model id to f32", async () => {
  reset();
  configureLlm({
    loadImpl: async (id) => {
      throw new Error("out of memory while allocating GPU buffer");
    },
  });
  await assert.rejects(() => ensureEngine(small16), /out of memory/);
  assert.equal(isLoaded(), false);
  assert.equal(currentEngineId(), null);
});

test("markSuspect / unload: loaded becomes false so the UI cannot stay on Ready", async () => {
  reset();
  await ensureEngine(small16);
  markSuspect();
  assert.equal(isLoaded(), false);
  assert.equal(isSuspect(), true);
  await unloadSession();
  assert.equal(isSuspect(), false);
  assert.equal(getSession().engine, null);
});

test("an engine that goes silent (frozen worker) is detected by the watchdog, reloaded, and the answer arrives", async () => {
  reset();
  await ensureEngine(small16);
  configureLlm({ hangNext: 1, watchdogMs: 60 });
  const text = await streamChat([{ role: "system", content: "Reply in English." }, { role: "user", content: "hello" }], () => {});
  assert.match(text, /heavy day|I hear you|Thanks for telling me/);
  assert.equal(getSession().recoveries, 1, "exactly one automatic recovery");
  assert.equal(isLoaded(), true);
  configureLlm({ watchdogMs: 60000 });
});

test("two silent engines in a row: the error is surfaced after one retry (no endless loop)", async () => {
  reset();
  await ensureEngine(small16);
  configureLlm({ hangNext: 2, watchdogMs: 40 });
  await assert.rejects(() => streamChat([{ role: "system", content: "Reply in English." }, { role: "user", content: "hello" }]), /no response/);
  assert.equal(getSession().recoveries, 1);
  configureLlm({ watchdogMs: 60000, hangNext: 0 });
});

test("a message that is generated after a recovery still goes through the same model id", async () => {
  reset();
  await ensureEngine(small32);
  configureLlm({ failNext: 1 });
  await streamChat([{ role: "system", content: "Reply in English." }, { role: "user", content: "x" }]);
  assert.equal(currentEngineId(), small32);
});

const SYS = [{ role: "system", content: "Reply in English." }, { role: "user", content: "hello" }];

test("'Object has already been disposed' is an engine-lost error, mapped to a friendly message", () => {
  const e = new Error("Object has already been disposed");
  assert.equal(isEngineLost(e), true);
  assert.equal(isEngineLost(new Error("TVMError: Object has already been disposed (tensor)")), true);
  assert.equal(errorKey(e), "err.devicelost");
  assert.equal(isEngineLost(new Error("something unrelated")), false);
});

test("disposed engine on the first call: a brand-new engine is built and the user gets a real answer", async () => {
  configureLlm({ reset: true, mock: true, instant: true, failNext: 0, disposedNext: 0, loadCount: 0, loadImpl: null, downloaded: new Set(), log: [] });
  await ensureEngine(small16);
  const before = getSession().engine;
  configureLlm({ disposedNext: 1, loadCount: 0 });
  const text = await streamChat(SYS, () => {});
  assert.match(text, /heavy day|I hear you|Thanks for telling me/);
  assert.notEqual(getSession().engine, before, "a different engine object, not the disposed one reloaded in place");
  assert.equal(getSession().recoveries, 1);
  assert.equal(isLoaded(), true);
});

test("engine disposed in the middle of an answer: retried once on a fresh engine, final text is complete", async () => {
  configureLlm({ reset: true, mock: true, instant: false, failNext: 0, disposedNext: 0, disposeMidStream: 1, loadCount: 0, loadImpl: null, downloaded: new Set(), log: [] });
  await ensureEngine(small16);
  const before = getSession().engine;
  const seen = [];
  const text = await streamChat(SYS, (s) => seen.push(s));
  assert.ok(text.length > 30 && /[.?]$/.test(text), "full answer");
  assert.notEqual(getSession().engine, before);
  assert.equal(getSession().recoveries, 1);
  configureLlm({ instant: true, disposeMidStream: 0 });
});

test("disposed twice in a row: surfaces one error after exactly one retry (no loop)", async () => {
  configureLlm({ reset: true, mock: true, instant: true, failNext: 0, disposedNext: 2, loadCount: 0, loadImpl: null, downloaded: new Set(), log: [] });
  await ensureEngine(small16);
  await assert.rejects(() => streamChat(SYS), /disposed/);
  assert.equal(getSession().recoveries, 1);
  configureLlm({ disposedNext: 0 });
});

test("GPU device lost event: the session stops being Ready and the next message gets a fresh engine", async () => {
  configureLlm({ reset: true, mock: true, instant: true, disposedNext: 0, loadCount: 0, loadImpl: null, downloaded: new Set(), log: [] });
  await ensureEngine(small16);
  const before = getSession().engine;
  markSuspect(); // what the device-lost listener does
  assert.equal(isLoaded(), false);
  const text = await streamChat(SYS, () => {});
  assert.ok(text.length > 10);
  assert.notEqual(getSession().engine, before);
  assert.equal(getSession().recoveries, 0, "recovered before generating, so no failed attempt was needed");
});

test("mutex: unload waits for a running answer; load, generate and unload never overlap", async () => {
  const log = [];
  configureLlm({ reset: true, mock: true, instant: false, disposedNext: 0, loadCount: 0, loadImpl: null, downloaded: new Set(), log });
  await ensureEngine(small16);
  log.length = 0;
  const answer = streamChat(SYS, () => {});
  await new Promise((r) => setTimeout(r, 20)); // generation is under way
  const unloading = unloadSession();           // must wait for it
  const second = streamChat(SYS, () => {}, { id: small16 }).catch((e) => e); // queued behind the unload; engine is gone, id given → reloads
  await Promise.all([answer, unloading, second]);
  const iGenEnd = log.indexOf("generate:end");
  const iUnload = log.indexOf("unload:start");
  assert.ok(iGenEnd >= 0 && iUnload > iGenEnd, `answer finished before unload started: ${log.join(",")}`);
  // no generate between unload:start and unload:end
  const s = log.indexOf("unload:start"), e = log.indexOf("unload:end");
  assert.ok(!log.slice(s, e).includes("generate:start"), "no generate while unloading");
  configureLlm({ instant: true, log: null });
});

test("two sends at once are serialized, not interleaved on the engine", async () => {
  const log = [];
  configureLlm({ reset: true, mock: true, instant: false, disposedNext: 0, loadCount: 0, loadImpl: null, downloaded: new Set(), log });
  await ensureEngine(small16);
  log.length = 0;
  await Promise.all([streamChat(SYS, () => {}), streamChat(SYS, () => {})]);
  assert.deepEqual(log.filter((x) => x.startsWith("generate")), ["generate:start", "generate:end", "generate:start", "generate:end"]);
  configureLlm({ instant: true, log: null });
});

test("answers are asked for with the anti-repeat settings; a retry can override them", async () => {
  const seen = [];
  const fake = (id) => ({
    engine: {
      interruptGenerate() {}, async unload() {},
      chat: { completions: { async create(req) { seen.push(req); return (async function* () { yield { choices: [{ delta: { content: "Hi." } }] }; })(); } } },
    },
    id, worker: null,
  });
  configureLlm({ reset: true, mock: true, instant: true, downloaded: new Set(), loadImpl: async (id) => fake(id) });
  const msgs = [{ role: "system", content: "x" }, { role: "user", content: "hi" }];
  assert.equal(await streamChat(msgs, null, { id: small16 }), "Hi.");
  assert.equal(seen[0].stream, true);
  assert.ok(seen[0].repetition_penalty > 1 && seen[0].frequency_penalty > 0 && seen[0].presence_penalty > 0);
  assert.ok(seen[0].max_tokens <= 300 && seen[0].temperature === 0.7);
  assert.ok(Array.isArray(seen[0].stop));
  await streamChat(msgs, null, { id: small16, gen: { temperature: 0.95, repetition_penalty: 1.15 } });
  assert.equal(seen[1].temperature, 0.95);
  assert.equal(seen[1].repetition_penalty, 1.15);
  configureLlm({ loadImpl: null });
});
