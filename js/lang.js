// Guess whether the user writes French, German or English, so the small AI is told explicitly
// which language to answer in (tiny models often drift to English).
const HINTS = {
  fr: "le la les un une des est et que qui quoi comment pourquoi je j'ai tu il elle nous vous ils dans pour avec sur du au aux ce cette ne pas mais mon ma mes me moi toi suis ai es sont pense sens fatigue fatigué salut bonjour merci oui non très trop plus rien tout c'est j'suis y'a ça".split(" "),
  de: "der die das ein eine ist und nicht wie was warum wer ich du wir ihr er sie mit für auf von zu dem den im bin habe hab mein meine mir mich aber ja nein danke hallo heute gerade müde schon noch nur auch kein keine war fühle fühl irgendwie".split(" "),
  en: "the a an is are and what why how who i you we he she they with for on of to in this that it's i'm my me am was have has had not but just so feel feeling tired hi hello thanks yes no really very today don't can't do does".split(" "),
};
export const LANG_NAMES = { fr: "French", de: "German", en: "English" };

/** Returns "fr" | "de" | "en", or null when there is no clue (e.g. "ok", "...", an emoji). */
export function detectLanguage(text) {
  const t = String(text ?? "").toLowerCase();
  const words = t.match(/[\p{L}']+/gu) || [];
  const score = { fr: 0, de: 0, en: 0 };
  for (const w of words) for (const l of Object.keys(HINTS)) if (HINTS[l].includes(w)) score[l] += 1;
  if (/[äöüß]/.test(t)) score.de += 2;
  if (/[éèêàçùœâîô]/.test(t)) score.fr += 2;
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === 0 || ranked[0][1] === ranked[1][1]) return null;
  return ranked[0][0];
}
