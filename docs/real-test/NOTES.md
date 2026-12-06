# What was and was not tested with the real model

Run on a Linux box with no GPU (Chrome 156, software WebGPU via SwiftShader, `shader-f16` off so the q4f32 build is used).

- Real Qwen2.5-0.5B (q4f32_1, 266 MB) and its wasm library were downloaded from Hugging Face / GitHub and served to the page unchanged.
- The app and a bare WebLLM page both **load** the model in about 6 s and report WebGPU `Finish loading`.
- **Generation never produced a token**: with the default settings, with the GPU watchdog disabled, and with a tiny context
  (256) / prefill chunk (32), the GPU process grew past 5 GB over 5-20 minutes and then Chrome reported
  `Device was lost … Instance dropped` (the same device-lost family that frees the model on a phone).
  So no real reply could be captured here.
- What this did show: a lost GPU device really happens, and WebLLM then frees the model by itself, which is what
  produces `ModelNotLoadedError` / `Object has already been disposed` on the next call. The app now treats both as
  "engine lost", builds a brand-new worker + engine, and retries once.

Tests that did run: unit tests (including disposed / mid-stream disposal / device lost / mutex ordering), the iPhone smoke
test locally and against the live URL, and `scripts/upgrade-test.mjs` (see `upgrade-transcript.md`).
