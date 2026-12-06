// Runs the AI in a background thread so the screen stays smooth while it thinks.
import { WebWorkerMLCEngineHandler } from "../vendor/web-llm/index.js";

// If the GPU device is lost (iOS memory pressure, GPU reset), WebLLM frees the model by itself. Tell the page right away
// so it builds a fresh engine instead of using the freed one ("Object has already been disposed").
try {
  const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("friend-gpu") : null;
  const original = self.GPUAdapter?.prototype?.requestDevice;
  if (bc && original) {
    self.GPUAdapter.prototype.requestDevice = async function (...args) {
      const device = await original.apply(this, args);
      device?.lost?.then((info) => {
        try { bc.postMessage({ type: "device-lost", worker: self.name, reason: info?.reason, message: String(info?.message || "").slice(0, 200) }); } catch { /* page gone */ }
      });
      return device;
    };
  }
} catch { /* best effort: the retry-on-error path still covers this */ }

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
