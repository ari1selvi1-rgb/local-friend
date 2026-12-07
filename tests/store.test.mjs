import "fake-indexeddb/auto";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as store from "../js/store.js";

test("chats: save, list newest first, reopen, delete one", async () => {
  const a = store.newChat(); a.messages.push({ role: "user", text: "hello there", ts: 1 }); a.title = store.titleFrom("hello there");
  await store.saveChat(a);
  await new Promise((r) => setTimeout(r, 5));
  const b = store.newChat(); b.messages.push({ role: "user", text: "second", ts: 2 }, { role: "card", cats: ["suicide"], lang: "en", ts: 3 }); b.title = "second";
  await store.saveChat(b);
  const empty = store.newChat(); await store.saveChat(empty); // empty chats are not listed
  const list = await store.listChats();
  assert.deepEqual(list.map((c) => c.title), ["second", "hello there"]);
  const again = await store.getChat(b.id);
  assert.equal(again.messages[1].role, "card");
  assert.deepEqual(again.messages[1].cats, ["suicide"]);
  await store.deleteChat(a.id);
  assert.deepEqual((await store.listChats()).map((c) => c.title), ["second"]);
});

test("titleFrom shortens long text", () => {
  assert.equal(store.titleFrom("  hi   there "), "hi there");
  assert.ok(store.titleFrom("x".repeat(100)).length <= 41);
});

test("notes: add, list in order, clean up text, delete one, delete all", async () => {
  await store.deleteAllNotes();
  assert.equal(await store.addNote("   "), null);
  const n1 = await store.addNote("my dog is called   Max");
  await new Promise((r) => setTimeout(r, 3));
  await store.addNote("I get nervous before exams");
  assert.deepEqual((await store.listNotes()).map((n) => n.text), ["my dog is called Max", "I get nervous before exams"]);
  await store.deleteNote(n1.id);
  assert.equal((await store.listNotes()).length, 1);
  await store.deleteAllNotes();
  assert.equal((await store.listNotes()).length, 0);
  const long = await store.addNote("a".repeat(1000));
  assert.equal(long.text.length, 300);
});

test("settings round-trip, deleteAllChats keeps notes and settings", async () => {
  await store.setSetting("lang", "fr");
  await store.deleteAllNotes();
  await store.addNote("keep me");
  await store.deleteAllChats();
  assert.equal((await store.listChats()).length, 0);
  assert.equal(await store.getSetting("lang"), "fr");
  assert.equal((await store.listNotes()).length, 1);
});

test("wipeEverything removes chats, notes and settings", async () => {
  const c = store.newChat(); c.messages.push({ role: "user", text: "x", ts: 1 }); await store.saveChat(c);
  await store.addNote("a note"); await store.setSetting("ack", 1);
  await store.wipeEverything();
  assert.equal((await store.listChats()).length, 0);
  assert.equal((await store.listNotes()).length, 0);
  assert.equal(await store.getSetting("ack"), undefined);
});

test("notes can be edited; lists (moods, journal) round-trip and are wiped with everything", async () => {
  await store.deleteAllNotes();
  const n = await store.addNote("I play guitar");
  const changed = await store.updateNote(n.id, "  I play   bass ");
  assert.equal(changed.text, "I play bass");
  assert.equal((await store.listNotes())[0].text, "I play bass");
  assert.equal(await store.updateNote(n.id, "   "), null, "an empty edit is refused");
  assert.equal(await store.updateNote("missing", "x"), null);
  assert.deepEqual(await store.getList("moods"), []);
  await store.setList("moods", [{ level: 3, ts: 1 }]);
  assert.deepEqual(await store.getList("moods"), [{ level: 3, ts: 1 }]);
  await store.wipeEverything();
  assert.deepEqual(await store.getList("moods"), []);
});
