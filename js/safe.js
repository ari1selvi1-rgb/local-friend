// Rescue page: removes the service worker and the app's offline cache, refreshes the app files from the network,
// and clears the crash and reload notes. Starts no AI. Optional buttons delete the AI download or everything.
import { BUILD } from "./build.js";

const $ = (id) => document.getElementById(id);
const lang = (navigator.language || "en").slice(0, 2);
const T = {
  en: { done: "Offline copy removed", fresh: "Newest app files downloaded", notes: "Crash notes cleared", model: "AI download deleted", all: "Everything deleted", fail: "Could not finish (no internet?). Try again later.", confirmAll: "Delete all chats, notes and the AI from this iPhone?" },
  fr: { done: "Copie hors ligne supprimée", fresh: "Derniers fichiers de l'app téléchargés", notes: "Notes de plantage effacées", model: "IA téléchargée supprimée", all: "Tout a été supprimé", fail: "Impossible de terminer (pas d'internet ?). Réessaie plus tard.", confirmAll: "Supprimer toutes les conversations, les notes et l'IA de cet iPhone ?" },
  de: { done: "Offline-Kopie entfernt", fresh: "Neueste App-Dateien geladen", notes: "Absturz-Notizen gelöscht", model: "KI-Download gelöscht", all: "Alles gelöscht", fail: "Konnte nicht fertig werden (kein Internet?). Später nochmal versuchen.", confirmAll: "Alle Chats, Notizen und die KI von diesem iPhone löschen?" },
}[lang] || null;
const L = T || {
  done: "Offline copy removed", fresh: "Newest app files downloaded", notes: "Crash notes cleared", model: "AI download deleted", all: "Everything deleted", fail: "Could not finish (no internet?). Try again later.", confirmAll: "Delete all chats, notes and the AI from this iPhone?",
};
if (lang === "fr") {
  $("t").textContent = "Local Friend : page de secours";
  $("intro").textContent = "Cette page ne démarre ni l'IA ni la copie hors ligne. Elle vient de supprimer la copie hors ligne de l'app pour que la dernière version se charge. Tes conversations et notes sont gardées.";
  $("delModel").textContent = "Supprimer aussi l'IA téléchargée (environ 300 à 900 Mo)";
  $("delAll").textContent = "Tout supprimer (conversations, notes et IA)";
  $("open").textContent = "Ouvrir Local Friend";
} else if (lang === "de") {
  $("t").textContent = "Local Friend: Notfallseite";
  $("intro").textContent = "Diese Seite startet weder die KI noch die Offline-Kopie. Sie hat gerade die Offline-Kopie der App entfernt, damit die neueste Version lädt. Deine Chats und Notizen bleiben.";
  $("delModel").textContent = "Auch den KI-Download löschen (etwa 300 bis 900 MB)";
  $("delAll").textContent = "Alles löschen (Chats, Notizen und KI)";
  $("open").textContent = "Local Friend öffnen";
}
$("ver").textContent = `Rescue page · build ${BUILD.slice(0, 6)}`;
const log = (text) => { const li = document.createElement("li"); li.textContent = `✔ ${text}`; $("log").append(li); };

async function deleteCaches(test) {
  for (const k of await caches.keys()) if (test(k)) await caches.delete(k);
}
async function deleteDatabases(test) {
  if (!indexedDB.databases) return;
  for (const db of await indexedDB.databases()) {
    if (db.name && test(db.name)) await new Promise((res) => { const r = indexedDB.deleteDatabase(db.name); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  }
}
const isModel = (name) => /webllm|mlc|tvmjs/i.test(name);

async function reset() {
  try {
    for (const r of (await navigator.serviceWorker?.getRegistrations?.()) || []) await r.unregister();
    await deleteCaches((k) => k.startsWith("local-friend-app-"));
    log(L.done);
  } catch { /* keep going */ }
  try {
    for (const k of ["friend-ai-busy", "friend-auto-reloads"]) localStorage.removeItem(k);
    log(L.notes);
  } catch { /* no storage */ }
  try {
    // Refresh the browser's own HTTP cache too, so "Open" really gets the newest files.
    const sw = await (await fetch("sw.js", { cache: "no-store" })).text();
    const list = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1]);
    await Promise.all(list.map((f) => fetch(f, { cache: "reload" }).catch(() => {})));
    log(L.fresh);
  } catch { log(L.fail); }
  document.body.dataset.done = "1";
}

$("delModel").onclick = async () => {
  $("delModel").disabled = true;
  await deleteCaches(isModel);
  await deleteDatabases(isModel);
  log(L.model);
};
$("delAll").onclick = async () => {
  if (!confirm(L.confirmAll)) return;
  $("delAll").disabled = true;
  await deleteCaches(() => true);
  await deleteDatabases(() => true);
  try { localStorage.clear(); } catch { /* ignore */ }
  log(L.all);
};

reset();
