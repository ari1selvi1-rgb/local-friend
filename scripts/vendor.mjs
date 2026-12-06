// Copy the one browser library the app needs (WebLLM) from node_modules into ./vendor.
// The app never loads code from a CDN at runtime; only the AI model files are downloaded (once).
// Run: npm install && npm run vendor
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const out = join(root, "vendor");
const copy = (from, to) => {
  const src = join(nm, from);
  if (!existsSync(src)) throw new Error(`missing ${from} - run npm install first`);
  mkdirSync(dirname(join(out, to)), { recursive: true });
  cpSync(src, join(out, to), { recursive: true });
};
rmSync(out, { recursive: true, force: true });
copy("@mlc-ai/web-llm/lib/index.js", "web-llm/index.js");
copy("@mlc-ai/web-llm/LICENSE", "web-llm/LICENSE");
console.log("vendor/ ready: web-llm");
