import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMessages, systemPrompt, notesBlock, PERSONA } from "../js/prompts.js";
import { detectLanguage } from "../js/lang.js";
import { DICT, t } from "../js/i18n.js";

test("the personality says what it must: honest, not a yes-man, not a therapist, Swiss helplines", () => {
  for (const must of ["not a therapist", "NOT A YES-MAN", "Do not just agree", "do not flatter", "147", "143", "144", "112", "trusted adult", "Never give methods", "No romantic or sexual roleplay", "Never diagnose", "ONE open question"]) {
    assert.ok(PERSONA.toLowerCase().includes(must.toLowerCase()), `persona is missing: ${must}`);
  }
});

test("system prompt asks for the user's language", () => {
  assert.match(systemPrompt({ lang: "fr" }), /Reply in French\./);
  assert.match(systemPrompt({ lang: "de" }), /Reply in German\./);
  assert.match(systemPrompt({ lang: "en" }), /Reply in English\./);
  assert.match(systemPrompt({ lang: "xx" }), /Reply in English\./);
});

test("notes are included only when there are some, and only the text", () => {
  assert.equal(notesBlock([]), "");
  assert.ok(!systemPrompt({ lang: "en", notes: [] }).includes("ASKED YOU TO REMEMBER"));
  const sp = systemPrompt({ lang: "en", notes: [{ id: "1", text: "my dog is called Max", createdAt: 1 }, { text: "I am shy" }] });
  assert.match(sp, /ASKED YOU TO REMEMBER/);
  assert.match(sp, /- my dog is called Max/);
  assert.match(sp, /- I am shy/);
  assert.ok(!sp.includes('"id"'));
});

test("crisis note is added only in crisis mode", () => {
  assert.ok(!systemPrompt({ crisis: false }).includes("IMPORTANT RIGHT NOW"));
  assert.match(systemPrompt({ crisis: true }), /IMPORTANT RIGHT NOW/);
});

test("messages: system first, then the chat in order, cards and empty messages left out", () => {
  const history = [
    { role: "user", text: "hi" }, { role: "assistant", text: "hey, how are you?" }, { role: "card", cats: ["suicide"] },
    { role: "user", text: "   " }, { role: "user", text: "not great" },
  ];
  const m = buildMessages({ history, lang: "en" });
  assert.equal(m[0].role, "system");
  assert.deepEqual(m.slice(1).map((x) => [x.role, x.content]), [["user", "hi"], ["assistant", "hey, how are you?"], ["user", "not great"]]);
});

test("long chats drop the oldest messages first and keep the newest; model never starts with an assistant turn", () => {
  const history = [];
  for (let i = 0; i < 60; i++) { history.push({ role: "user", text: `u${i} ` + "x".repeat(200) }, { role: "assistant", text: `a${i} ` + "y".repeat(200) }); }
  history.push({ role: "user", text: "LAST" });
  const m = buildMessages({ history, lang: "en" });
  assert.ok(m.length < 40, `kept ${m.length}`);
  assert.equal(m[m.length - 1].content, "LAST");
  assert.equal(m[1].role, "user");
  assert.ok(m.slice(1).join("").length < 8000);
  assert.ok(!m.some((x) => x.content.startsWith("u0 ")));
});

test("a single huge message is still kept", () => {
  const m = buildMessages({ history: [{ role: "user", text: "z".repeat(9000) }], lang: "en" });
  assert.equal(m.length, 2);
});

test("language detection: FR, DE, EN and no clue", () => {
  assert.equal(detectLanguage("Je suis fatigué, j'ai passé une mauvaise journée"), "fr");
  assert.equal(detectLanguage("Ich bin heute so müde und es ist nicht gut"), "de");
  assert.equal(detectLanguage("I had a really bad day and I'm tired"), "en");
  assert.equal(detectLanguage("ok"), null);
  assert.equal(detectLanguage("😀"), null);
  assert.equal(detectLanguage(""), null);
});

test("every screen text exists in en, fr and de, and the helpline numbers are in the crisis texts", () => {
  const keys = Object.keys(DICT.en);
  for (const l of ["fr", "de"]) {
    assert.deepEqual(keys.filter((k) => !(k in DICT[l])), [], `${l} is missing keys`);
    assert.deepEqual(Object.keys(DICT[l]).filter((k) => !(k in DICT.en)), [], `${l} has extra keys`);
  }
  for (const l of ["en", "fr", "de"]) {
    assert.match(t("crisis.msg.default", {}, l), /147/);
    assert.match(t("crisis.msg.abuse", {}, l), /117/);
    assert.match(t("crisis.msg.overdose", {}, l), /144/);
    assert.match(t("res.147.d", {}, l), /147\.ch/);
    assert.match(t("disc.4", {}, l), /147/);
  }
  assert.equal(t("model.size", { dl: "1", mem: "2" }, "en"), "1 download · about 2 memory");
});
