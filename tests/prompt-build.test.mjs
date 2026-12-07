// Deterministic checks of what the model is given. The real model cannot run on the build machine, so this is
// where "what does the AI actually see?" is pinned down. UPDATE_SNAPSHOT=1 npm test rewrites the snapshot.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import {
  buildMessages, historyTurns, systemPrompt, moodBlock, notesBlock, firstSentence, isRepeat, similarity, cleanReply,
  generationParams, exampleReplies, EXAMPLES, LIMITS,
} from "../js/prompts.js";

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const A1 = "That sounds like a long, tiring day. It makes sense you feel drained. What was the hardest moment?";
const A2 = "Okay, so the maths test is what's really weighing on you. I don't think one grade says much about you. What would help you feel more ready next time?";
const sample = () => ([
  { role: "user", text: "salut, journée pourrie" },
  { role: "assistant", text: A1 },
  { role: "card", cats: ["suicide"] },
  { role: "user", text: "I failed the maths test" },
  { role: "assistant", text: A2 },
  { role: "user", text: "yeah" },
  { role: "user", text: "I just feel stupid" },
]);

test("snapshot: the exact messages for a fixed chat, profile and mood", () => {
  const msgs = buildMessages({ history: sample(), lang: "en", notes: [{ text: "My dog is called Max" }, { text: "I play football" }], mood: { level: 2, tags: ["stressed", "tired"], ts: NOW - 3600e3 }, now: NOW });
  const file = new URL("./fixtures/prompt-snapshot.json", import.meta.url);
  if (process.env.UPDATE_SNAPSHOT || !existsSync(file)) writeFileSync(file, `${JSON.stringify(msgs, null, 2)}\n`);
  assert.deepEqual(msgs, JSON.parse(readFileSync(file, "utf8")));
});

test("history: older answers cut to their first sentence, the latest answer kept, consecutive user messages joined", () => {
  const turns = historyTurns(sample());
  assert.deepEqual(turns.map((x) => x.role), ["user", "assistant", "user", "assistant", "user"]);
  assert.equal(turns[1].text, "That sounds like a long, tiring day.");
  assert.equal(turns[3].text, A2);
  assert.equal(turns[4].text, "yeah\nI just feel stupid");
  assert.ok(!turns.some((x) => x.role === "card"));
});

test("history: always starts with the user and ends with the newest message; budget and turn limit hold", () => {
  const h = [{ role: "assistant", text: "hello?" }];
  for (let i = 0; i < 40; i++) h.push({ role: "user", text: `u${i} ${"x".repeat(300)}` }, { role: "assistant", text: `a${i}. ${"y".repeat(300)}` });
  h.push({ role: "user", text: "NEWEST" });
  const turns = historyTurns(h);
  assert.equal(turns[0].role, "user");
  assert.equal(turns.at(-1).text, "NEWEST");
  assert.ok(turns.length <= LIMITS.maxTurns);
  assert.ok(turns.reduce((a, x) => a + x.text.length, 0) <= LIMITS.historyChars);
  assert.ok(turns.filter((x) => x.role === "assistant").slice(0, -1).every((x) => x.text.length <= LIMITS.oldAiChars));
});

test("history: a huge newest message is capped but kept", () => {
  const turns = historyTurns([{ role: "user", text: "z".repeat(9000) }]);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].text.length, LIMITS.lastUserChars);
});

test("system prompt: persona, tone examples in the reply language, profile, mood, crisis, retry, language line last", () => {
  const fr = systemPrompt({ lang: "fr", notes: [{ text: "J'adore le basket" }], mood: { level: 1, tags: ["sad"], ts: NOW }, crisis: true, retry: true, now: NOW });
  assert.ok(fr.startsWith('You are "Friend"'));
  assert.ok(fr.includes(EXAMPLES.fr[0][1]) && !fr.includes(EXAMPLES.en[0][1]), "French examples for a French reply");
  assert.match(fr, /ABOUT THE USER[\s\S]*J'adore le basket/);
  assert.match(fr, /TODAY'S MOOD CHECK-IN: they said they feel very low \(1\/5\): sad/);
  assert.match(fr, /IMPORTANT RIGHT NOW/);
  assert.match(fr, /NOTE: your first try repeated/);
  assert.ok(fr.trimEnd().endsWith("Use only French, even if earlier messages were in another language."));
  assert.match(systemPrompt({ lang: "de" }), /Ich hab die Prüfung verhauen/);
  assert.ok(!systemPrompt({ lang: "en" }).includes("IMPORTANT RIGHT NOW"));
  assert.ok(!systemPrompt({ lang: "en" }).includes("NOTE: your first try"));
  assert.ok(systemPrompt({ lang: "en", notes: [], mood: null }).length < 4200, "instructions stay small for a 4k window");
});

test("mood: only a recent check-in is mentioned", () => {
  assert.equal(moodBlock(null, NOW), "");
  assert.equal(moodBlock({ level: 3, ts: NOW - 13 * 3600e3 }, NOW), "");
  assert.match(moodBlock({ level: 5, tags: [], ts: NOW - 60e3 }, NOW), /great \(5\/5\)\. Only/);
});

test("profile: capped in count and size", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ text: `fact number ${i} ${"w".repeat(90)}` }));
  const b = notesBlock(many);
  assert.ok(b.split("\n").length - 1 <= LIMITS.notes);
  assert.ok(b.length < LIMITS.notesChars + 200);
});

test("firstSentence", () => {
  assert.equal(firstSentence("Hi there. How are you?"), "Hi there.");
  assert.equal(firstSentence("no punctuation at all"), "no punctuation at all");
  assert.ok(firstSentence("x".repeat(500)).length <= LIMITS.oldAiChars);
});

test("isRepeat: same or near-same answers are caught, different ones are not", () => {
  assert.equal(isRepeat(A1, [A1]), true);
  assert.equal(isRepeat(`  ${A1.toUpperCase()}!! `, [A1]), true);
  assert.equal(isRepeat("That sounds like a long, tiring day. It makes sense you feel so drained. What was the worst moment?", [A1]), true);
  assert.equal(isRepeat(`${A2} ${A1}`, [A1]), true, "an old answer pasted inside a new one");
  assert.equal(isRepeat("Ugh, I'm sorry the test went badly. What subject was it?", [A1, A2]), false);
  assert.equal(isRepeat("ok", ["ok"]), true);
  assert.equal(isRepeat("ok sure", ["ok"]), false);
  assert.equal(isRepeat("", [A1]), false);
  assert.ok(isRepeat(exampleReplies("en")[0], exampleReplies("en")), "copying a tone example counts as a repeat");
  assert.ok(similarity(A1, A2) < 0.2);
});

test("cleanReply: labels, invented next turns, markdown and half sentences are removed", () => {
  assert.equal(cleanReply("Friend: Hey, that sounds hard. What happened?"), "Hey, that sounds hard. What happened?");
  assert.equal(cleanReply("That sounds hard. What happened?\nUser: nothing\nFriend: ok"), "That sounds hard. What happened?");
  assert.equal(cleanReply("**That** sounds hard.\n- What happened?"), "That sounds hard.\nWhat happened?");
  assert.equal(cleanReply("That sounds really hard. I wonder if maybe you could try to"), "That sounds really hard.");
  assert.equal(cleanReply("Ça a l'air dur. Qu'est-ce qui s'est passé ?"), "Ça a l'air dur. Qu'est-ce qui s'est passé ?");
  assert.equal(cleanReply("hey 🙂"), "hey 🙂");
});

test("generation settings: repetition penalties on, short answers, a freer second try", () => {
  const g = generationParams();
  assert.ok(g.repetition_penalty > 1 && g.frequency_penalty > 0 && g.presence_penalty > 0);
  assert.ok(g.max_tokens <= 300);
  assert.ok(g.stop.includes("\nUser:"));
  const r = generationParams({ retry: true });
  assert.ok(r.temperature > g.temperature && r.repetition_penalty > g.repetition_penalty);
});

test("language: French user → French instruction, even with an English history", () => {
  const msgs = buildMessages({ history: [{ role: "user", text: "hi" }, { role: "assistant", text: "Hey! How are you?" }, { role: "user", text: "je suis fatigué" }], lang: "fr", now: NOW });
  assert.match(msgs[0].content, /Reply in French\./);
  assert.equal(msgs.at(-1).content, "je suis fatigué");
});
