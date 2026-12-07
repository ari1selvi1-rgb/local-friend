// Everything lives only on this device, in IndexedDB. Nothing is ever uploaded.
const DB = "local-friend";
const VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("chats")) db.createObjectStore("chats", { keyPath: "id" });
      if (!db.objectStoreNames.contains("notes")) db.createObjectStore("notes", { keyPath: "id" });
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const result = fn(t);
    t.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error("Storage full or blocked"));
  }));
}

export const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// ---- chats ----
// chat = { id, title, createdAt, updatedAt, messages: [{role: "user"|"assistant"|"card", text?, cats?, ts}] }
export function newChat() {
  const now = Date.now();
  return { id: newId(), title: "", createdAt: now, updatedAt: now, messages: [] };
}
export const saveChat = (chat) => tx(["chats"], "readwrite", (t) => { chat.updatedAt = Date.now(); t.objectStore("chats").put(chat); }).then(() => chat);
export const getChat = (id) => tx(["chats"], "readonly", (t) => t.objectStore("chats").get(id));
export async function listChats() {
  const all = await tx(["chats"], "readonly", (t) => t.objectStore("chats").getAll());
  return all.filter((c) => c.messages.length).sort((a, b) => b.updatedAt - a.updatedAt);
}
export const deleteChat = (id) => tx(["chats"], "readwrite", (t) => { t.objectStore("chats").delete(id); });
export const deleteAllChats = () => tx(["chats"], "readwrite", (t) => { t.objectStore("chats").clear(); });

export function titleFrom(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  return t.length > 42 ? `${t.slice(0, 40)}…` : t;
}

// ---- "things to remember about me" ----
export async function listNotes() {
  return (await tx(["notes"], "readonly", (t) => t.objectStore("notes").getAll())).sort((a, b) => a.createdAt - b.createdAt);
}
export async function addNote(text) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!clean) return null;
  const note = { id: newId(), text: clean, createdAt: Date.now() };
  await tx(["notes"], "readwrite", (t) => { t.objectStore("notes").put(note); });
  return note;
}
export async function updateNote(id, text) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!clean) return null;
  const old = await tx(["notes"], "readonly", (t) => t.objectStore("notes").get(id));
  if (!old) return null;
  const note = { ...old, text: clean, updatedAt: Date.now() };
  await tx(["notes"], "readwrite", (t) => { t.objectStore("notes").put(note); });
  return note;
}
export const deleteNote = (id) => tx(["notes"], "readwrite", (t) => { t.objectStore("notes").delete(id); });
export const deleteAllNotes = () => tx(["notes"], "readwrite", (t) => { t.objectStore("notes").clear(); });

// ---- settings ----
export const getSetting = (key) => tx(["kv"], "readonly", (t) => t.objectStore("kv").get(key));
export const setSetting = (key, value) => tx(["kv"], "readwrite", (t) => { t.objectStore("kv").put(value, key); });

// ---- lists kept in the settings store (no database upgrade needed): mood check-ins and journal entries ----
export async function getList(key) { const v = await getSetting(key); return Array.isArray(v) ? v : []; }
export const setList = (key, list) => setSetting(key, Array.isArray(list) ? list : []);

/** Delete every chat, note and setting. */
export async function wipeEverything() {
  await tx(["chats", "notes", "kv"], "readwrite", (t) => {
    t.objectStore("chats").clear(); t.objectStore("notes").clear(); t.objectStore("kv").clear();
  });
}
