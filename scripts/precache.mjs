// Writes the list of files the service worker saves for offline use into sw.js.
//   npm run precache          update the list
//   npm run check-precache    fail if the list is out of date
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const rel = (p) => relative(root, p).split(sep).join("/");
const skip = (r) => /(^|\/)(LICENSE|README)/i.test(r) || r.endsWith(".map");

const files = ["index.html", "manifest.webmanifest", ...["css", "js", "icons", "vendor"].flatMap((d) => walk(join(root, d)).map(rel))]
  .filter((r) => !skip(r)).sort();
const h = createHash("sha256");
for (const r of files) { h.update(r); h.update(readFileSync(join(root, r))); }

const block = `/* PRECACHE-START */
const VERSION = "${h.digest("hex").slice(0, 12)}";
const PRECACHE = ${JSON.stringify(["./", ...files], null, 2)};
/* PRECACHE-END */`;

const swPath = join(root, "sw.js");
const sw = readFileSync(swPath, "utf8");
const next = sw.replace(/\/\* PRECACHE-START \*\/[\s\S]*?\/\* PRECACHE-END \*\//, block);
if (process.argv.includes("--check")) {
  if (next !== sw) { console.error("sw.js file list is out of date: run npm run precache"); process.exit(1); }
  console.log("sw.js file list is up to date");
} else {
  writeFileSync(swPath, next);
  const mb = (files.reduce((a, r) => a + statSync(join(root, r)).size, 0) / 1e6).toFixed(1);
  console.log(`sw.js: ${files.length} files (${mb} MB) saved at install`);
}
