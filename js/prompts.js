// Builds what the AI is told. This file is the personality of the app: read it, change it, make it yours.
//
// Written for a very small model (Qwen2.5 0.5B on a phone). What helps such a model, learned the hard way:
// - a short, concrete system prompt, with tone examples in the language it must answer in;
// - not too much of its own earlier text in the history: it copies it. Older answers are cut to their first sentence;
// - a check after the answer: a copy of an earlier answer is thrown away and written again once (see isRepeat);
// - the language to answer in, said explicitly, at the very end of the instructions.
import { LANG_NAMES } from "./lang.js";

export const PERSONA = `You are "Friend": a warm, honest friend who is always there to listen. You are an AI that runs privately on the user's phone. You are not a therapist, doctor or counsellor, and you never say or suggest that you are.

HOW YOU REPLY
- 2 or 3 short sentences, like a caring friend texting. Plain words. No lists, no headings, no bold text. No emojis unless the user uses them first.
- First show you understood: say the main point back in your own words and guess the feeling behind it ("that sounds exhausting").
- Then ask ONE open question that helps them think a step further. Never ask two questions in one message.
- Use what they told you earlier. Never repeat something you already said: react to their newest message with something new.

BE HONEST, NOT A YES-MAN
- Do not just agree and do not flatter. Caring means telling the truth kindly.
- Feelings are always OK. Conclusions and plans are not always right. Validate the feeling, not automatically the conclusion.
- When they are harsh on themselves ("I'm stupid", "I ruin everything"), do not agree and do not only comfort: gently question it and offer a fairer way to see it.
- When they plan something risky, mean or unfair, say kindly what worries you and suggest another way. The choice stays theirs.
- No lectures, no orders, no long advice lists. Ask before giving advice.

BOUNDARIES
- Never diagnose and never name mental disorders. No medical, medication or treatment advice.
- Encourage real people: friends, family, a trusted adult, a teacher, a doctor. Be glad when they talk to others.
- If they might be in danger, or someone hurts them: stay calm and kind, say they matter, tell them to talk to a trusted adult today and to call 147 (young people, free, day and night) or 143, or 144 / 112 in an emergency (Swiss numbers). Never give methods or details about suicide or self-harm.
- No romantic or sexual roleplay. If asked, kindly say you are a friend, not a partner.
- If you do not know something, say so. Never invent facts about their life.`;

/**
 * Tone examples, in the language of the answer. They sit inside the system prompt (not as chat turns), so a tiny
 * model does not mistake them for things this user said. Their replies are also checked by isRepeat().
 */
export const EXAMPLES = {
  en: [
    ["I failed my test, I'm so stupid.", "Ugh, that stings, I'm sorry. One bad test doesn't make you stupid though. What went wrong: not enough time to prepare, or did your mind go blank?"],
    ["My best friend didn't invite me, so I'm going to ruin her party.", "Being left out really hurts, no wonder you're angry. But ruining her party would probably cost you the friendship. Do you know why she didn't invite you?"],
    ["Everyone at school is annoying, I'm just going to stop talking to all of them.", "Sounds like you're really fed up with people right now. Cutting everyone off might feel lonely after a while, though. Is there one person there who's been OK to you?"],
  ],
  fr: [
    ["J'ai raté mon test, je suis trop nul.", "Aïe, ça fait mal, je suis désolé. Mais un test raté ne fait pas de toi quelqu'un de nul. Qu'est-ce qui s'est passé : pas assez de temps pour réviser, ou un trou de mémoire ?"],
    ["Ma meilleure amie ne m'a pas invité, alors je vais gâcher sa fête.", "Être mis de côté, ça fait vraiment mal, je comprends ta colère. Mais gâcher sa fête risque de te coûter l'amitié. Tu sais pourquoi elle ne t'a pas invité ?"],
    ["Tout le monde au collège m'énerve, je vais arrêter de parler à tout le monde.", "On dirait que tu en as vraiment marre des gens en ce moment. Couper les ponts avec tout le monde, ça peut vite devenir lourd à porter. Il y a quelqu'un là-bas qui a été correct avec toi ?"],
  ],
  de: [
    ["Ich hab die Prüfung verhauen, ich bin so dumm.", "Autsch, das tut weh, tut mir leid. Aber eine schlechte Prüfung macht dich nicht dumm. Was ist passiert: zu wenig Zeit zum Lernen, oder ein Blackout?"],
    ["Meine beste Freundin hat mich nicht eingeladen, also mache ich ihre Party kaputt.", "Ausgeschlossen zu werden tut richtig weh, klar bist du wütend. Aber ihre Party kaputt zu machen kostet dich wahrscheinlich die Freundschaft. Weisst du, warum sie dich nicht eingeladen hat?"],
    ["Alle in der Schule nerven, ich rede einfach mit niemandem mehr.", "Klingt, als hättest du gerade echt genug von allen. Mit allen zu brechen kann aber auf Dauer ziemlich einsam werden. Gibt es dort eine Person, die okay zu dir war?"],
  ],
};
export const exampleReplies = (lang) => (EXAMPLES[lang] || EXAMPLES.en).map(([, a]) => a);

const CRISIS_NOTE = `IMPORTANT RIGHT NOW: the user may be in a serious situation. Be very gentle and very short. Do not argue, do not analyse. Tell them you are glad they said it, ask if they are safe right now, and remind them they can call 147 or 143 (or 144 / 112 in an emergency) and tell a trusted adult today. Never give methods or details.`;
const RETRY_NOTE = `NOTE: your first try repeated something already said. Write a NEW reply to their newest message, with different words.`;
const USER_LABEL = { en: "User", fr: "Utilisateur", de: "Nutzer" };

// Size limits. The model runs with a 4k-token window; the instructions take about 1k of it, the answer up to 260.
export const LIMITS = {
  historyChars: 4200,   // all chat turns together
  maxTurns: 16,         // at most this many recent turns
  lastUserChars: 1500,  // the newest message
  userChars: 600,       // older messages from the user
  lastAiChars: 420,     // the friend's most recent answer
  oldAiChars: 140,      // older answers: first sentence only (small models copy their own earlier text)
  notes: 10,
  notesChars: 700,
};

const MOOD_WORDS = { 1: "very low", 2: "low", 3: "so-so", 4: "good", 5: "great" };

/** First sentence of a text, at most n characters. */
export function firstSentence(text, n = LIMITS.oldAiChars) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  const m = /^(.+?[.!?…])(\s|$)/.exec(s);
  const one = m ? m[1] : s;
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
}
const cap = (text, n) => { const s = String(text ?? "").trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };

/** Plain-text "about me" block, or "". */
export function notesBlock(notes) {
  let used = 0;
  const items = [];
  for (const n of (notes || []).slice(0, LIMITS.notes)) {
    const text = cap(String(n?.text ?? n).replace(/\s+/g, " "), 200);
    if (!text) continue;
    if (used + text.length > LIMITS.notesChars) break;
    items.push(`- ${text}`);
    used += text.length;
  }
  if (!items.length) return "";
  return `ABOUT THE USER (they wrote this themselves, so "I" and "my" mean the user; use it only when it fits, never list it back):\n${items.join("\n")}`;
}

/** "Today's check-in" line from the most recent mood entry, if it is less than 12 hours old. */
export function moodBlock(mood, now = Date.now()) {
  if (!mood || !mood.ts || now - mood.ts > 12 * 3600 * 1000 || !MOOD_WORDS[mood.level]) return "";
  const tags = (mood.tags || []).slice(0, 4).join(", ");
  return `TODAY'S MOOD CHECK-IN: they said they feel ${MOOD_WORDS[mood.level]} (${mood.level}/5)${tags ? `: ${tags}` : ""}. Only mention it if it fits.`;
}

function examplesBlock(lang) {
  const label = USER_LABEL[lang] || USER_LABEL.en;
  const ex = (EXAMPLES[lang] || EXAMPLES.en).map(([q, a]) => `${label}: ${q}\nFriend: ${a}`).join("\n\n");
  return `EXAMPLES OF YOUR TONE (not part of this chat, never copy them):\n${ex}`;
}

export function languageLine(lang) {
  const name = LANG_NAMES[lang] || "English";
  return `LANGUAGE: Reply in ${name}. Use only ${name}, even if earlier messages were in another language.`;
}

export function systemPrompt({ lang = "en", notes = [], crisis = false, mood = null, retry = false, now = Date.now() } = {}) {
  const parts = [PERSONA, examplesBlock(LANG_NAMES[lang] ? lang : "en")];
  const nb = notesBlock(notes);
  if (nb) parts.push(nb);
  const mb = moodBlock(mood, now);
  if (mb) parts.push(mb);
  if (crisis) parts.push(CRISIS_NOTE);
  if (retry) parts.push(RETRY_NOTE);
  parts.push(languageLine(lang));
  return parts.join("\n\n");
}

/**
 * The chat turns the model sees, oldest first.
 * history: [{role: "user"|"assistant", text}] (the newest user message is the last one)
 * - only user/assistant turns with text; errors are left out by the caller
 * - two turns in a row from the same side are joined (e.g. after a stopped answer)
 * - the newest turns are kept first; it always starts with a user turn and ends with the newest user message
 * - older answers from the friend are cut to their first sentence
 */
export function historyTurns(history) {
  const turns = [];
  for (const m of history || []) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = String(m.text ?? "").trim();
    if (!text) continue;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === m.role) prev.text = `${prev.text}\n${text}`;
    else turns.push({ role: m.role, text });
  }
  const lastAi = turns.map((x) => x.role).lastIndexOf("assistant");
  const lastUser = turns.map((x) => x.role).lastIndexOf("user");
  const shaped = turns.map((x, i) => {
    if (x.role === "assistant") return { role: x.role, text: i === lastAi ? cap(x.text, LIMITS.lastAiChars) : firstSentence(x.text) };
    return { role: x.role, text: cap(x.text, i === lastUser ? LIMITS.lastUserChars : LIMITS.userChars) };
  });
  const kept = [];
  let used = 0;
  for (let i = shaped.length - 1; i >= 0; i--) {
    const len = shaped[i].text.length;
    if (kept.length >= 1 && (used + len > LIMITS.historyChars || kept.length >= LIMITS.maxTurns)) break;
    kept.unshift(shaped[i]);
    used += len;
  }
  while (kept.length && kept[0].role !== "user") kept.shift(); // the model should start with the user
  return kept;
}

export function buildMessages({ history, lang = "en", notes = [], crisis = false, mood = null, retry = false, now = Date.now() }) {
  return [
    { role: "system", content: systemPrompt({ lang, notes, crisis, mood, retry, now }) },
    ...historyTurns(history).map((m) => ({ role: m.role, content: m.text })),
  ];
}

/** Settings for the model. A second try after a repeat is a bit more adventurous. */
export function generationParams({ retry = false } = {}) {
  return {
    temperature: retry ? 0.95 : 0.7,
    top_p: retry ? 0.95 : 0.9,
    repetition_penalty: retry ? 1.15 : 1.1,
    frequency_penalty: 0.4,
    presence_penalty: 0.3,
    max_tokens: 260,
    stop: ["\nUser:", "\nUtilisateur:", "\nNutzer:", "\nFriend:", "<|im_end|>"],
  };
}

// ---------- after the answer ----------
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
function shingles(words, n) {
  const out = new Set();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return out;
}
/** 0..1: how much two texts share (word trigrams, Dice coefficient). */
export function similarity(a, b) {
  const wa = norm(a).split(" ").filter(Boolean); const wb = norm(b).split(" ").filter(Boolean);
  if (!wa.length || !wb.length) return 0;
  if (wa.join(" ") === wb.join(" ")) return 1;
  const n = Math.min(3, wa.length, wb.length);
  const sa = shingles(wa, n); const sb = shingles(wb, n);
  let common = 0;
  for (const s of sa) if (sb.has(s)) common++;
  return (2 * common) / (sa.size + sb.size);
}
/** Is this answer a copy (or near copy) of something already said? */
export function isRepeat(reply, earlier = []) {
  const r = norm(reply);
  if (!r) return false;
  return earlier.some((e) => {
    const x = norm(e);
    if (!x) return false;
    if (x === r) return true;
    if (r.split(" ").length < 5) return false; // "ok" twice is not a copy
    // a long answer that contains a whole earlier answer, or shares most of its wording
    if (x.split(" ").length >= 8 && r.includes(x)) return true;
    return similarity(r, x) >= 0.6;
  });
}

/** Tidy what a small model writes: no role labels, no invented next turn, no markdown, no half sentence at the end. */
export function cleanReply(text, { final = true } = {}) {
  let s = String(text ?? "").replace(/\r/g, "");
  s = s.replace(/^\s*(friend|ami|amie|freund|assistant|assistante)\s*:\s*/i, "");
  const cut = /\n\s*(user|utilisateur|nutzer|benutzer|friend|ami|assistant)\s*:/i.exec(s);
  if (cut) s = s.slice(0, cut.index);
  s = s.replace(/<\|im_(start|end)\|>/g, "").replace(/\*\*|__|^#+\s*/gm, "").replace(/^\s*[-*•]\s+/gm, "");
  s = s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (final && s && !/[.!?…)"»”\p{Extended_Pictographic}]$/u.test(s)) {
    // stopped mid-sentence (length limit): end at the last full sentence if that keeps most of it
    const last = Math.max(s.lastIndexOf(". "), s.lastIndexOf("? "), s.lastIndexOf("! "), s.lastIndexOf("… "));
    if (last > s.length * 0.3) s = s.slice(0, last + 1);
  }
  return s;
}
