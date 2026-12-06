// Writes the list of files the service worker saves for offline use into sw.js.
//   npm run precache          update the list
//   npm run check-precache    fail if the list is out of date
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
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

if (!existsSync(join(root, "js/build.js"))) writeFileSync(join(root, "js/build.js"), 'export const BUILD = "x";\n');
const files = ["index.html", "safe.html", "manifest.webmanifest", ...["css", "js", "icons", "vendor"].flatMap((d) => walk(join(root, d)).map(rel))]
  .filter((r) => !skip(r)).sort();
// The build id is the hash of every app file except js/build.js itself (which only holds the id).
// The same id is the service worker's cache version, so the page and the worker can check they match.
const h = createHash("sha256");
for (const r of files.filter((f) => f !== "js/build.js")) { h.update(r); h.update(readFileSync(join(root, r))); }
const build = h.digest("hex").slice(0, 12);
const buildJs = `// Written by scripts/precache.mjs. The id of this build of the app (shown in the header).\nexport const BUILD = "${build}";\n`;

const block = `/* PRECACHE-START */
const VERSION = "${build}";
const PRECACHE = ${JSON.stringify(["./", ...files], null, 2)};
/* PRECACHE-END */`;

const swPath = join(root, "sw.js");
const sw = readFileSync(swPath, "utf8");
const next = sw.replace(/\/\* PRECACHE-START \*\/[\s\S]*?\/\* PRECACHE-END \*\//, block);
const buildPath = join(root, "js/build.js");
const buildNow = readFileSync(buildPath, "utf8");
if (process.argv.includes("--check")) {
  if (next !== sw || buildNow !== buildJs) { console.error("sw.js / js/build.js are out of date: run npm run precache"); process.exit(1); }
  console.log("sw.js file list and build id are up to date");
} else {
  writeFileSync(swPath, next);
  writeFileSync(buildPath, buildJs);
  const mb = (files.reduce((a, r) => a + statSync(join(root, r)).size, 0) / 1e6).toFixed(1);
  console.log(`sw.js: ${files.length} files (${mb} MB) saved at install`);
}
