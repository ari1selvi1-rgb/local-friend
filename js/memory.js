// "About me" suggestions from the chat. Plain patterns, no AI: when you write something like "my dog is called Max"
// or "j'adore le basket", the app can offer to remember it. Nothing is saved unless you tap Save.

const PATTERNS = [
  // English
  /\bmy [a-z' ]{2,30} (?:is|are) (?:called|named) [^.!?\n]{1,40}/i,
  /\bi(?:'m| am) (?:in|at) (?:year|grade|class|form) [^.!?\n]{1,30}/i,
  /\bi (?:really )?(?:love|like|enjoy|hate|play|practise|practice) (?:playing |doing |to )?[a-z][^.!?\n]{2,40}/i,
  /\bi(?:'m| am) (?:really )?(?:into|good at|bad at|shy|scared of|afraid of|nervous about) [^.!?\n]{2,40}/i,
  /\bi have (?:a|an|two|three) (?:dog|cat|brother|sister|hamster|rabbit|horse|bird|twin|little brother|little sister|big brother|big sister)[^.!?\n]{0,30}/i,
  // French
  /\b(?:mon|ma|mes) [a-zàâçéèêëîïôûùüÿœ' ]{2,30} s'appellen?t [^.!?\n]{1,40}/i,
  /\bje suis en [^.!?\n]{2,30}/i,
  /\bj(?:'adore|'aime(?: bien| beaucoup)?|e déteste|e joue (?:au|à la|aux|du|de la)|e fais (?:du|de la|des)) [^.!?\n]{2,40}/i,
  /\bj'ai (?:un|une|deux|trois) (?:chien|chat|frère|sœur|soeur|hamster|lapin|cheval|oiseau|jumeau|jumelle|petit frère|petite sœur|grand frère|grande sœur)[^.!?\n]{0,30}/i,
  /\bje suis (?:timide|nul|nulle|fort|forte|bon|bonne) (?:en|à|au) [^.!?\n]{2,30}/i,
  // German
  /\bmein(?:e)? [a-zäöüß ]{2,30} hei(?:ß|ss)t [^.!?\n]{1,40}/i,
  /\bich (?:liebe|mag|hasse|spiele|mache) [a-zäöüß][^.!?\n]{2,40}/i,
  /\bich habe (?:einen|eine|ein|zwei|drei) (?:hund|katze|bruder|schwester|hamster|hasen|pferd|vogel|zwilling)[^.!?\n]{0,30}/i,
  /\bich bin in der [^.!?\n]{2,30}/i,
];

// Never offer to store these (the About me screen says so too).
const PRIVATE = /\d{4,}|@|https?:|www\.|password|passwort|mot de passe|code|pin\b|adresse|address|strasse|straße|rue |avenue|chemin|iban|carte|card number/i;
// Not facts about you: feelings of the moment or things about the app.
const NOT_A_FACT = /\b(my life|myself|ma vie|moi|mein leben|mich|colère|train de|retard|panique|larmes|stress)\b/i;
const FLEETING = /\b(today|right now|tonight|aujourd'hui|ce soir|maintenant|heute|gerade|you|toi|vous|dich|dir|this app|cette app)\b/i;

/** A short "about me" line taken from what the user wrote, or null. */
export function suggestNote(text, existing = []) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 600 || PRIVATE.test(s)) return null;
  for (const re of PATTERNS) {
    const m = re.exec(s);
    if (!m) continue;
    let found = m[0].replace(/\s+(and|but|because|so|et|mais|parce que|donc|und|aber|weil)\s.*$/i, "").replace(/[,;:\s]+$/, "").trim();
    if (found.length < 8 || FLEETING.test(found) || NOT_A_FACT.test(found)) continue;
    found = found.charAt(0).toUpperCase() + found.slice(1);
    const low = found.toLowerCase();
    if (existing.some((n) => String(n?.text ?? n).toLowerCase().includes(low) || low.includes(String(n?.text ?? n).toLowerCase()))) return null;
    return found.slice(0, 120);
  }
  return null;
}
