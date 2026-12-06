// On-device AI with WebLLM (MLC). Runs on the phone's graphics chip through WebGPU.
// The model is downloaded once from Hugging Face and then kept in the browser cache.

export const MODELS = {
  small: { key: "small", base: "Qwen2.5-0.5B-Instruct", downloadMB: 280, memoryMB: 950 },
  better: { key: "better", base: "Qwen2.5-1.5B-Instruct", downloadMB: 870, memoryMB: 1650 },
};

const MOCK = typeof location !== "undefined" && new URLSearchParams(location.search).has("mock-ai");
export const isMock = () => MOCK;

let webllm = null;
async function lib() {
  if (!webllm) webllm = await import("../vendor/web-llm/index.js");
  return webllm;
}

/** Can this browser run the AI? {ok, f16, reason} */
export async function checkWebGPU() {
  if (MOCK) return { ok: true, f16: true, mock: true };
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

export async function isDownloaded(id) {
  if (MOCK) return localStorage.getItem("mock-ai-downloaded") === id;
  try {
    const w = await lib();
    return await w.hasModelInCache(id, w.prebuiltAppConfig);
  } catch { return false; }
}

export async function deleteDownloaded(id) {
  if (MOCK) { localStorage.removeItem("mock-ai-downloaded"); return; }
  const w = await lib();
  await w.deleteModelAllInfoInCache(id, w.prebuiltAppConfig);
}

// ---- test mode (?mock-ai in the address): a scripted pretend AI. Never used otherwise. ----
const SCRIPT = {
  en: [
    "That sounds like a really heavy day. It makes sense that you're tired. What was the hardest part of it?",
    "I hear you. I'm not sure \"I always mess everything up\" is quite fair though: what actually went wrong today, and what went fine?",
    "Thanks for telling me. Is there someone close to you, a friend or a family member, who knows how you've been feeling lately?",
  ],
  fr: [
    "Ça a l'air d'avoir été une journée vraiment lourde. C'est normal d'être fatigué. Qu'est-ce qui a été le plus dur ?",
    "Je t'entends. Mais « je rate toujours tout », je ne suis pas sûr que ce soit juste : qu'est-ce qui s'est vraiment mal passé, et qu'est-ce qui s'est bien passé ?",
  ],
  de: [
    "Das klingt nach einem echt schweren Tag. Kein Wunder, dass du müde bist. Was war der schwierigste Teil?",
    "Ich höre dich. Ob « ich vermassle immer alles » wirklich stimmt, weiß ich nicht: Was ist heute genau schiefgelaufen, und was lief gut?",
  ],
};
function mockEngine(id) {
  let stop = false; let n = 0;
  return {
    mock: true,
    interruptGenerate() { stop = true; },
    async unload() {},
    chat: {
      completions: {
        async create(req) {
          stop = false;
          window.__lastMessages = req.messages; // lets the automated test read what the AI was told
          const sys = req.messages[0].content;
          const lang = /Reply in French/.test(sys) ? "fr" : /Reply in German/.test(sys) ? "de" : "en";
          const list = SCRIPT[lang];
          const text = list[n++ % list.length];
          return (async function* () {
            for (const piece of text.match(/.{1,10}/gs)) {
              if (stop) return;
              await new Promise((r) => setTimeout(r, 15));
              yield { choices: [{ delta: { content: piece } }] };
            }
          })();
        },
      },
    },
  };
}

/** Download (first time) and start the model. onProgress({progress: 0..1, text}) */
export async function loadEngine(id, onProgress) {
  if (MOCK) {
    for (let i = 1; i <= 10; i++) { await new Promise((r) => setTimeout(r, 40)); onProgress?.({ progress: i / 10, text: `Test download ${i * 10}%` }); }
    localStorage.setItem("mock-ai-downloaded", id);
    return mockEngine(id);
  }
  const w = await lib();
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
  const worker = new Worker(new URL("./llm-worker.js", import.meta.url), { type: "module" });
  try {
    return await w.CreateWebWorkerMLCEngine(worker, id, { initProgressCallback: (r) => onProgress?.(r) });
  } catch (e) {
    worker.terminate();
    throw e;
  }
}

/** Stream an answer. onToken(fullTextSoFar). Returns the full text. */
export async function streamChat(engine, messages, onToken) {
  const stream = await engine.chat.completions.create({
    messages, stream: true, temperature: 0.7, top_p: 0.9, frequency_penalty: 0.3, max_tokens: 320,
  });
  let text = "";
  for await (const chunk of stream) {
    const piece = chunk.choices?.[0]?.delta?.content || "";
    if (piece) { text += piece; onToken?.(text); }
  }
  return text;
}

/** Which message to show for a loading error: a key into i18n ("err.*"). */
export function errorKey(e) {
  const msg = String(e?.message || e);
  if (/quota|QuotaExceeded|storage/i.test(msg)) return "err.storage";
  if (/device (was )?lost|Instance reference|Instance dropped|DeviceLost/i.test(msg)) return "err.devicelost";
  if (/out of memory|OOM|maxBufferSize|maxStorageBufferBindingSize|allocat/i.test(msg)) return "err.memory";
  if (/fetch|network|NetworkError/i.test(msg)) return "err.network";
  return "err.other";
}
