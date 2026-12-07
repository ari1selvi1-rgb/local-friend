import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestNote } from "../js/memory.js";
import { breathPlan, planSeconds, BREATHING, moodDays, addEntry, emojiFor, nextPrompt, JOURNAL_PROMPTS, GROUNDING, MOOD_TAGS } from "../js/tools.js";
import { DICT } from "../js/i18n.js";

test("about-me suggestions: clear facts in EN/FR/DE are offered", () => {
  assert.equal(suggestNote("my dog is called Max and he is so cute"), "My dog is called Max");
  assert.equal(suggestNote("I love playing football with my friends"), "I love playing football with my friends");
  assert.equal(suggestNote("j'adore le basket, mais bon"), "J'adore le basket");
  assert.equal(suggestNote("je suis en 11e au collège"), "Je suis en 11e au collège");
  assert.equal(suggestNote("Mein Hund heißt Bello"), "Mein Hund heißt Bello");
  assert.equal(suggestNote("Ich spiele Fussball im Verein"), "Ich spiele Fussball im Verein");
});

test("about-me suggestions: nothing private, nothing fleeting, nothing already saved", () => {
  for (const t of ["I like you", "I had a bad day", "je suis en colère", "I hate my life", "my number is 0791234567", "my email is a@b.ch and I love cats", "I love it today", "my password is called banana"]) {
    assert.equal(suggestNote(t), null, t);
  }
  assert.equal(suggestNote("my dog is called Max", [{ text: "My dog is called Max" }]), null);
});

test("breathing plans: box 4-4-4-4 and 4-7-8 have the right phases and rounds", () => {
  const box = breathPlan("box");
  assert.deepEqual(box.slice(0, 4).map((s) => `${s.key}${s.s}`), ["in4", "hold4", "out4", "hold4"]);
  assert.equal(box.length, 16);
  assert.equal(planSeconds("box"), 64);
  const f = breathPlan("478");
  assert.deepEqual(f.slice(0, 3).map((s) => `${s.key}${s.s}`), ["in4", "hold7", "out8"]);
  assert.equal(f.at(-1).round, BREATHING["478"].rounds);
  assert.deepEqual(breathPlan("nope"), box, "unknown kind falls back to box");
});

test("grounding goes 5-4-3-2-1 through the senses", () => {
  assert.deepEqual(GROUNDING.map((g) => g.n), [5, 4, 3, 2, 1]);
  for (const l of ["en", "fr", "de"]) for (const g of GROUNDING) assert.ok(DICT[l][`ground.${g.sense}`].includes("{n}"));
});

test("mood days: one cell per day, average of that day, newest last", () => {
  const now = new Date(2026, 11, 7, 18, 0).getTime();
  const day = 24 * 3600e3;
  const list = [{ level: 2, ts: now - 3600e3 }, { level: 4, ts: now - 2 * 3600e3 }, { level: 5, ts: now - 2 * day }];
  const d = moodDays(list, 14, now);
  assert.equal(d.length, 14);
  assert.equal(d.at(-1).avg, 3);
  assert.equal(d.at(-1).count, 2);
  assert.equal(d.at(-3).avg, 5);
  assert.equal(d.at(-2).avg, null);
  assert.equal(emojiFor(3), "😐");
  assert.equal(emojiFor(null), "·");
});

test("lists are newest first and capped", () => {
  let l = [];
  for (let i = 0; i < 10; i++) l = addEntry(l, { i }, 5);
  assert.deepEqual(l.map((x) => x.i), [9, 8, 7, 6, 5]);
});

test("journal prompts exist in every language and 'another' always changes the question", () => {
  for (const l of ["en", "fr", "de"]) assert.ok(JOURNAL_PROMPTS[l].length >= 12);
  assert.equal(JOURNAL_PROMPTS.en.length, JOURNAL_PROMPTS.fr.length);
  const p = JOURNAL_PROMPTS.en[0];
  assert.notEqual(nextPrompt("en", p, () => 0), p, "even a stuck random source gives a new prompt");
  for (let i = 0; i < 20; i++) { const q = nextPrompt("fr", p); assert.ok(JOURNAL_PROMPTS.fr.includes(q)); }
});

test("every mood tag has a label in every language", () => {
  for (const l of ["en", "fr", "de"]) for (const t of MOOD_TAGS) assert.ok(DICT[l][`mood.tag.${t}`], `${l} ${t}`);
});
