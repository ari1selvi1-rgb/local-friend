// Feel-better tools that work without the AI: mood check-in, breathing, grounding, journal prompts.
// Pure data and helpers (the screens are in app.js), so they can be tested without a browser.

export const MOODS = [
  { level: 1, emoji: "😣" }, { level: 2, emoji: "😕" }, { level: 3, emoji: "😐" }, { level: 4, emoji: "🙂" }, { level: 5, emoji: "😄" },
];
export const MOOD_TAGS = ["tired", "stressed", "anxious", "sad", "angry", "lonely", "calm", "happy", "proud", "bored"];
export const emojiFor = (level) => MOODS.find((m) => m.level === Math.round(level))?.emoji || "·";
export const MAX_MOODS = 400;
export const MAX_JOURNAL = 200;

/** New list with the entry added (newest first), size-capped. */
export function addEntry(list, entry, max) {
  return [entry, ...(list || [])].slice(0, max);
}

/** One cell per day for the last `days` days (oldest first): {day, avg, count}. */
export function moodDays(list, days = 14, now = Date.now()) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d0 = new Date(start); d0.setDate(d0.getDate() - i);
    const d1 = new Date(d0); d1.setDate(d1.getDate() + 1);
    const items = (list || []).filter((m) => m.ts >= d0.getTime() && m.ts < d1.getTime());
    out.push({ day: d0.getTime(), count: items.length, avg: items.length ? items.reduce((a, m) => a + m.level, 0) / items.length : null });
  }
  return out;
}

// Breathing: each phase is {key, s}. "in" grows the circle, "out" shrinks it, "hold" keeps it.
export const BREATHING = {
  box: { rounds: 4, phases: [{ key: "in", s: 4 }, { key: "hold", s: 4 }, { key: "out", s: 4 }, { key: "hold", s: 4 }] },
  "478": { rounds: 4, phases: [{ key: "in", s: 4 }, { key: "hold", s: 7 }, { key: "out", s: 8 }] },
  calm: { rounds: 6, phases: [{ key: "in", s: 4 }, { key: "out", s: 6 }] },
};
/** The full exercise as a flat list of steps: [{round, key, s}]. */
export function breathPlan(kind) {
  const p = BREATHING[kind] || BREATHING.box;
  const steps = [];
  for (let r = 1; r <= p.rounds; r++) for (const ph of p.phases) steps.push({ round: r, key: ph.key, s: ph.s });
  return steps;
}
export const planSeconds = (kind) => breathPlan(kind).reduce((a, s) => a + s.s, 0);

export const GROUNDING = [{ n: 5, sense: "see" }, { n: 4, sense: "touch" }, { n: 3, sense: "hear" }, { n: 2, sense: "smell" }, { n: 1, sense: "taste" }];

export const JOURNAL_PROMPTS = {
  en: [
    "What took up most of your head today?",
    "What's one thing that went better than you expected this week?",
    "What's something you're worried about? What would you tell a friend with the same worry?",
    "Who made your day a little better recently, and how?",
    "What do you need more of right now? What do you need less of?",
    "Write about a moment today when you felt calm, even for a minute.",
    "What's something you did that you're quietly proud of?",
    "If today had a title, what would it be?",
    "What's a thought that keeps coming back? Is it 100% true?",
    "What's one small thing you could do tomorrow to make it a bit easier?",
    "What are three things you're grateful for, even tiny ones?",
    "What would you like to say to someone, but haven't?",
    "When did you last laugh properly? What happened?",
    "What drains your energy, and what gives it back?",
    "Describe a place where you feel safe and relaxed.",
    "What's something you'd like to stop being so hard on yourself about?",
  ],
  fr: [
    "Qu'est-ce qui t'a le plus occupé la tête aujourd'hui ?",
    "Quelle chose s'est mieux passée que prévu cette semaine ?",
    "Qu'est-ce qui t'inquiète ? Que dirais-tu à un ami qui aurait le même souci ?",
    "Qui a rendu ta journée un peu meilleure récemment, et comment ?",
    "De quoi as-tu besoin de plus en ce moment ? Et de moins ?",
    "Raconte un moment d'aujourd'hui où tu t'es senti calme, même une minute.",
    "Qu'as-tu fait dont tu es un peu fier, même en secret ?",
    "Si ta journée avait un titre, ce serait quoi ?",
    "Quelle pensée revient souvent ? Est-elle vraie à 100 % ?",
    "Quelle petite chose pourrais-tu faire demain pour que ce soit un peu plus facile ?",
    "Écris trois choses pour lesquelles tu es reconnaissant, même minuscules.",
    "Qu'aimerais-tu dire à quelqu'un, sans l'avoir encore dit ?",
    "Quand as-tu vraiment ri la dernière fois ? Que s'est-il passé ?",
    "Qu'est-ce qui te vide de ton énergie, et qu'est-ce qui te la rend ?",
    "Décris un endroit où tu te sens en sécurité et détendu.",
    "Sur quoi aimerais-tu arrêter d'être aussi dur avec toi-même ?",
  ],
  de: [
    "Was hat dich heute am meisten beschäftigt?",
    "Was lief diese Woche besser als erwartet?",
    "Was macht dir Sorgen? Was würdest du einem Freund mit der gleichen Sorge sagen?",
    "Wer hat deinen Tag in letzter Zeit ein bisschen besser gemacht, und wie?",
    "Wovon brauchst du gerade mehr? Wovon weniger?",
    "Schreib über einen Moment heute, in dem du ruhig warst, auch nur kurz.",
    "Worauf bist du still und leise ein bisschen stolz?",
    "Wenn der heutige Tag einen Titel hätte, wie hiesse er?",
    "Welcher Gedanke kommt immer wieder? Stimmt er zu 100 %?",
    "Welche kleine Sache könntest du morgen tun, damit es etwas leichter wird?",
    "Schreib drei Dinge auf, für die du dankbar bist, auch ganz kleine.",
    "Was möchtest du jemandem sagen, hast es aber noch nicht getan?",
    "Wann hast du zuletzt richtig gelacht? Was ist passiert?",
    "Was raubt dir Energie, und was gibt sie dir zurück?",
    "Beschreib einen Ort, an dem du dich sicher und entspannt fühlst.",
    "Wobei möchtest du aufhören, so streng mit dir zu sein?",
  ],
};
/** A prompt different from the current one. rnd is injectable for tests. */
export function nextPrompt(lang, current, rnd = Math.random) {
  const list = JOURNAL_PROMPTS[lang] || JOURNAL_PROMPTS.en;
  if (list.length < 2) return list[0];
  let p = current;
  for (let i = 0; i < 10 && p === current; i++) p = list[Math.floor(rnd() * list.length) % list.length];
  return p === current ? list[(list.indexOf(current) + 1) % list.length] : p;
}
