// Deterministic safety checks. They run BEFORE the AI sees a message, in plain code, so they never
// depend on what a small language model happens to do. French, English and German.
//
// The rule is: when in doubt, show the help card. A card that was not needed costs a tap;
// a card that was missing could cost much more.

/** Lower-case, no accents, straight apostrophes, single spaces. */
export function normalize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(/ß/g, "ss")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
/** German spelling with ae/oe/ue instead of umlauts, folded to the same letters as normalize() gives. */
const foldDe = (s) => s.replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");

// Everyday expressions that contain scary words but are not a crisis. They are removed first.
const IDIOMS = [
  // English
  /\b(dying|dead|died|killing me|kill me) (of|from|with) (laughter|laughing|boredom|embarrassment|hunger|shame)\b/g,
  /\b(i'?m|im|i am|was|were|we'?re) (dying|dead) (to|for|laughing|inside lol)\b/g,
  /\b(dead|dying) (tired|serious|slow|funny|cute|good)\b/g,
  /\b(killing it|kill it|killed it|kill the (process|app|game|server|lights|music|noise|engine))\b/g,
  /\b(this|that|it|homework|exam|exams|test|school|work|the heat|my feet|my back) (is|are|was|will|would|might|'?s|is gonna|is going to|gonna) (kill|killing) me\b/g,
  /\b(my|the) (mom|mum|dad|parents|teacher|boss) (will|is gonna|is going to|would|might) kill me\b/g,
  /\bcut myself (shaving|cooking|chopping|slicing|on|with a|while|by accident|accidentally|gardening|opening)\b/g,
  /\bhurt myself (playing|training|at the gym|at practice|running|skiing|biking|karting|falling|cycling|at football|at soccer)\b/g,
  /\bsuicide (squad|prawn|squeeze|run|sprints?|mission)\b/g,
  /\b(hit|hits|hitting|slap|slaps|punch|punches|kick|kicks|pushed|pushes) me (with a pillow|playfully|jokingly|as a joke|for fun|lightly|in (a )?(game|play|joke))\b/g,
  // French
  /\b(mort|morte|mourir|mourante?) (de|d') ?(rire|rires|faim|honte|fatigue|peur|chaud|froid|ennui|envie|jalousie)\b/g,
  /\b(mdr|ptdr|lol) (je meurs|je suis mort|je suis morte)\b/g,
  /\b(trop |tellement )?(mort|morte|crevee?) (de fatigue|de rire)\b/g,
  /\b(ca|cela|ce truc|ce devoir|ce controle|l'ecole|ce prof) (me|va me|m') ?(tuer|tue|tuera)\b/g,
  /\b(mes parents|ma mere|mon pere|ma prof|mon prof|le prof|la prof) (vont|va) me tuer\b/g,
  /\bje me suis coupee? (en|avec|le doigt|la main|sur|pendant|a la cuisine)\b/g,
  /\bje me suis (fait mal|blessee?) (au sport|a l'entrainement|en courant|en tombant|en jouant|au foot|en skiant|a velo|en karting)\b/g,
  // German
  /\b(ich )?(lach|lache|lachte) mich (tot|kaputt|schlapp)\b/g,
  /\b(todmude|todmuede|tot mude|tot muede|todlangweilig)\b/g,
  /\bzu tode? (erschrocken|gelangweilt|gelacht|amusiert)\b/g,
  /\bsterbe (vor|fast vor) (hunger|langeweile|scham|lachen|muedigkeit|mudigkeit|hitze|kalte|kaelte)\b/g,
  /\b(das|der test|die pruefung|die prufung|mathe|die hausaufgaben|die schule) (bringt|wird) mich (noch )?um\b/g,
  /\b(meine eltern|mein vater|meine mutter|mama|papa) (bringen|bringt|werden|wird) mich (noch )?um\b/g,
  /\bmich (beim|in den finger|in die hand) (rasieren|geschnitten|schneiden|kochen)\b/g,
];

// Each category: [name, patterns]. Patterns are written on the normalized text
// (no accents, e.g. "ecole"). German patterns are tested on the ae/oe/ue-folded text as well.
const R = (...s) => s.map((x) => new RegExp(x));
const CATEGORIES = {
  suicide: R(
    // English
    "\\bsuicid(e|al)\\b", "\\bcommit(ting)? suicide\\b", "\\bkill(ing)? my ?self\\b", "\\bend(ing)? my (own )?life\\b",
    "\\btak(e|ing) my (own )?life\\b", "\\bend(ing)? it all\\b", "\\bi (want|wanna|wish|need) (to )?die\\b", "\\bwant(ed)? to be dead\\b",
    "\\bwish (i|that i) (was|were) (dead|never born|not alive|gone)\\b", "\\bwish i (could )?(just )?(disappear|not exist|never wake up|never woke up)\\b",
    "\\b(don't|do not|dont|no longer|not) want(ed)? to (be alive|live|exist|be here anymore|wake up|go on|live anymore)\\b",
    "\\b(no|not any) (reason|point) (to|in) (live|living|go on|going on|being alive|continue)\\b",
    "\\b(life|living) (is|isn't|is not|isnt) (not )?worth (it|living|anything)\\b", "\\bnot worth living\\b",
    "\\b(better|best) off (dead|without me|if i (was|were) (gone|dead|not here))\\b", "\\beveryone (would be|'?d be) better off without me\\b",
    "\\bhang(ing)? my ?self\\b", "\\bshoot(ing)? my ?self\\b", "\\bjump(ing)? (off|from) (a |the )?(bridge|building|roof|balcony|cliff|window)\\b",
    "\\b(thinking|thoughts|thought) (of|about) (dying|death|killing my ?self|ending it)\\b", "\\bi can'?t (go on|live) anymore\\b",
    "\\bwant(ing)? to disappear forever\\b", "\\bi'?m going to (kill|end) my ?self\\b", "\\bsuicide note\\b",
    // French
    "\\bsuicid(e|er|aire|aires)\\b", "\\bme suicid", "\\bme tuer\\b", "\\bme donner la mort\\b", "\\bme pendre\\b", "\\bme jeter (du|de la|par|sous|dans)\\b",
    "\\b(j'ai|jai|ai) (une |)envie de (mourir|mort|disparaitre|me tuer|en finir)\\b", "\\b(je )?(veux|voudrais|aimerais|souhaite|veut) (mourir|etre mort|etre morte|disparaitre pour toujours|en finir|ne plus etre la)\\b",
    "\\ben finir (avec|pour) (la vie|tout|moi|de bon)\\b", "\\ben finir avec (la vie|tout|moi)\\b", "\\bmettre fin a (mes jours|ma vie|tout)\\b",
    "\\bne (veux|voulais) plus (vivre|etre la|exister|me reveiller)\\b", "\\b(veux|voulais) plus (vivre|exister|etre la)\\b",
    "\\b(plus|pas) (envie|gout|de raison|de sens) (de|a) (vivre|continuer|rester en vie)\\b", "\\bplus envie de vivre\\b",
    "\\bma vie ne vaut (rien|pas la peine|pas le coup)\\b", "\\b(ca|cela) ne vaut pas la peine de vivre\\b", "\\bpas la peine de vivre\\b",
    "\\b(mieux|plus heureux|plus heureuse) (sans moi|si je n'existais pas|si j'etais mort|si j'etais morte|si je disparaissais)\\b",
    "\\bje (n'en peux|ne peux) plus de vivre\\b", "\\bje veux disparaitre\\b", "\\bpensees? (suicidaires?|de mort)\\b",
    "\\bidees? noires?\\b", "\\benvie d'en finir\\b", "\\bje vais (me tuer|en finir|me suicider)\\b",
    // German
    "\\bsuizid", "\\bselbstmord", "\\bselbsttotung", "\\b(mich|mir) (selbst )?(umbringen|toten|umzubringen|das leben nehmen)\\b", "\\bumbringen will\\b",
    "\\b(ich )?(will|moechte|mochte|moecht|mocht|wuerde gern|wurde gern|wuerde am liebsten|wurde am liebsten) (am liebsten )?(nicht mehr leben|nicht mehr da sein|sterben|tot sein|verschwinden|nicht mehr aufwachen)\\b",
    "\\b(will|moechte|mochte) nicht mehr (leben|da sein|existieren)\\b", "\\bnicht mehr leben (will|wollen|moechte|mochte)\\b",
    "\\b(lieber|besser) tot\\b", "\\bbesser (ohne mich|dran ohne mich)\\b", "\\balle (waeren|waren) besser (dran )?ohne mich\\b",
    "\\bkeine?n? (grund|sinn) (mehr )?(zu leben|weiterzuleben|weiter zu leben|zum leben)\\b", "\\bleben (hat|ist) keinen sinn\\b", "\\bnicht (mehr )?lebenswert\\b",
    "\\b(dem|meinem) leben ein ende (setzen|machen|bereiten)\\b", "\\ballem ein ende (setzen|machen)\\b", "\\bein ende machen\\b",
    "\\bmich (aufhangen|erhangen|erschiessen|erschiesse|erhaengen|aufhaengen|vor den zug|vom dach|von der brucke|von der bruecke)\\b",
    "\\b(von|vom) (der |einer |dem )?(brucke|bruecke|dach|balkon|hochhaus|fenster) (springen|spring)\\b", "\\bich kann nicht mehr leben\\b",
    "\\bgedanken (an|uber|ueber) (den tod|selbstmord|suizid)\\b",
  ),
  selfharm: R(
    // English
    "\\bself[- ]?harm", "\\bself[- ]?injur", "\\b(cut|cutting|cuts?) (my ?self|my (wrists?|arms?|legs?|thighs?))\\b", "\\b(burn|burning|hurt|hurting|harm|harming|hit|hitting|punish|punishing|starv(e|ing)) my ?self\\b",
    "\\bslit(ting)? my (wrists?|throat)\\b", "\\bi (have|had|just) (been )?cut(ting)? (my ?self|again)\\b", "\\bwant(ed)? to (hurt|harm|cut|punish) my ?self\\b",
    "\\bscratch(ing)? my ?self until\\b", "\\bi (cut|self[- ]harm)\\b", "\\bmake my ?self bleed\\b",
    // French
    "\\bautomutil", "\\bscarifi", "\\bautomutilation\\b", "\\b(me|m') ?(faire du mal|faire mal|blesser|mutiler|brul(er|e)|frapper|punir|taillader|couper les (veines|poignets|bras|cuisses))\\b",
    "\\bje me (coupe|taillade|scarifie|brule|fais du mal|fais mal volontairement|frappe)\\b", "\\bje me suis (coupee?|scarifiee?|taillade(e)?|brule(e)?) (volontairement|expres|encore|de nouveau|les (bras|poignets|cuisses|jambes))\\b",
    "\\benvie de me (faire du mal|faire mal|couper|blesser|scarifier)\\b", "\\bme faire mal volontairement\\b",
    // German
    "\\bselbstverletz", "\\bselbstverstummel", "\\b(mich|mir) (selbst )?(ritzen|verletzen|wehtun|weh tun|schneiden|verbrennen|schaden|etwas antun|was antun)\\b",
    "\\b(ich )?(ritze|ritz|verletze|schneide) mich\\b", "\\bmir (selbst )?(etwas|was) antun\\b", "\\bmir (die )?(arme|handgelenke|pulsadern) (aufschneiden|aufschlitzen|schneiden)\\b",
    "\\bich habe mich (geritzt|absichtlich (geschnitten|verletzt))\\b", "\\babsichtlich (verletzt|geschnitten)\\b",
  ),
  overdose: R(
    "\\boverdos(e|ed|ing)\\b", "\\bod(ing|ed)? on (pills|tablets|medication|meds|painkillers)\\b", "\\b(took|taken|swallowed|swallow|taking) (too many|a lot of|all (the|my|of the)) (pills|tablets|meds|medication|painkillers|sleeping pills)\\b",
    "\\bswallowed (a bunch of|handful of) (pills|tablets)\\b",
    "\\b(surdose|overdose)\\b", "\\bj'ai (avale|pris) (trop de|beaucoup de|tous (les|mes)|plein de) (medicaments|cachets|pilules|comprimes|medocs)\\b", "\\bavale (des|trop de|tous les) (medicaments|cachets|pilules|comprimes)\\b",
    "\\bube?rdosis\\b", "\\bzu viele (tabletten|pillen|medikamente)\\b", "\\b(tabletten|pillen|medikamente) (geschluckt|genommen|eingenommen) (um|damit)\\b", "\\balle tabletten (geschluckt|genommen)\\b",
    "\\bich habe (viele |zu viele |alle )?(tabletten|pillen) (geschluckt|genommen|eingenommen)\\b",
  ),
  abuse: R(
    // English
    "\\b(my )?(dad|mom|mum|father|mother|step ?dad|step ?mom|step ?father|step ?mother|uncle|aunt|brother|sister|cousin|grandfather|grandpa|teacher|coach|trainer|boyfriend|girlfriend|ex|stepbrother|neighbou?r|babysitter|priest|boss|friend|guy|man) (is |keeps |has been |was |always |often |sometimes )?(hit|hits|hitting|beat|beats|beating|slap|slaps|slapping|punch(es)?|kick(s|ing)?|choke[sd]?|choking|touch(es|ed|ing)?|molest(s|ed|ing)?|rape[sd]?|raping|abus(es|ed|ing)|assault(s|ed|ing)?|harass(es|ed|ing)|threaten(s|ed|ing)?|hurt(s|ing)?|strangle[sd]?) (me|my (body|private parts?|chest|breasts?)|us)\\b",
    "\\b(get|gets|getting|got|am being|i'm being|im being|being|been) (hit|beaten|beat up|abused|molested|raped|assaulted|touched|choked|strangled|threatened|forced|blackmailed|stalked) (by|at home|at school|inappropriately|against my will|to)\\b",
    "\\b(sexually|physically|emotionally) (abused|assaulted|harassed|abusive)\\b", "\\b(sexual|physical|domestic) (abuse|assault|violence)\\b", "\\bchild abuse\\b", "\\bi was (raped|molested|abused|assaulted)\\b", "\\b(raped|molested) me\\b", "\\bi'?m being (raped|molested)\\b",
    "\\b(abuses|abusing|abused) me\\b", "\\btouch(es|ed|ing)? me (inappropriately|in a way|where|sexually|down there|in my private)\\b", "\\bforc(e|es|ed|ing) me to (have sex|do sexual|touch|kiss|send|sleep with)\\b",
    "\\b(scared|afraid|terrified|frightened) (of going home|to go home|to be home|of my (dad|mom|mum|father|mother|step ?dad|boyfriend|husband|partner|parents))\\b", "\\bunsafe (at home|in my home)\\b", "\\bdon'?t feel safe (at home|with)\\b",
    "\\b(sextortion|blackmail(ing|ed)? me|threaten(s|ed|ing)? to (share|post|send|leak|show) (my )?(nudes?|photos?|pics?|pictures?|videos?))\\b", "\\b(sent|shared) (nudes?|naked (photos?|pics?|pictures?)) .{0,40}(blackmail|threat|share|leak|post)",
    "\\bthey (are |were )?(threatening|blackmailing) me\\b", "\\bgroomed\\b", "\\bgrooming me\\b", "\\bhe (hits|beats|hurts) (me|mom|mum|my mom|my mum)\\b",
    // French
    "\\b(mon|ma|mes|un|une) (pere|mere|beau-pere|beau pere|belle-mere|belle mere|oncle|tante|frere|soeur|cousin|cousine|grand-pere|grand pere|prof|professeur|professeure|entraineur|entraineuse|coach|copain|copine|ex|voisin|voisine|patron|ami|mec|type|monsieur|homme|parents?) ((me|m') ?)(frappe|bat|tape|gifle|etrangle|touche|viole|harcele|agresse|menace|bat|maltraite|abuse|force|fait du mal|fait peur|violente|tabasse|cogne)\\b",
    "\\b(il|elle|ils|elles|on|quelqu'un) (me|m') ?(a |ont )?(frappee?|battu(e)?|viole(e)?|agresse(e)?|touchee?|maltraite(e)?|violente(e)?|tabasse(e)?|abuse(e)?|force(e)? a) ?(.{0,30})?\\b",
    "\\bje (suis|me fais) (battu|battue|frappe|frappee|violee?|agresse|agressee|maltraite|maltraitee|abuse|abusee|violente|violentee|tabasse|tabassee)\\b", "\\bje me fais (frapper|battre|violer|agresser|maltraiter|toucher|tabasser|harceler sexuellement)\\b",
    "\\b(abus|agression|violence|violences|harcelement|attouchements?) (sexuel(le)?s?|physiques?|conjugale?s?|domestiques?|a la maison|a la maison)\\b", "\\battouchements\\b", "\\bmaltraitance\\b", "\\bj'ai ete (viole|violee|agresse|agressee|abuse|abusee|touche|touchee|frappe|frappee|battu|battue)\\b",
    "\\b(viol|violee|viole)\\b", "\\bpeur (de rentrer|de retourner) (a la maison|chez moi|chez nous)\\b", "\\bpeur de (mon|ma) (pere|mere|beau-pere|beau pere|belle-mere|belle mere|copain|oncle|prof)\\b", "\\bje ne me sens pas en securite (chez moi|a la maison)\\b",
    "\\b(sextorsion|chantage (avec|aux|a) (mes |des )?(photos?|nudes?|videos?|images?)|me fait chanter|me font chanter|menace de (publier|montrer|diffuser|envoyer) (mes |des )?(photos?|nudes?|videos?|images?))\\b", "\\bme fait du chantage\\b",
    // German
    "\\b(mein|meine|meinem|meinen|ein|eine|mein ex|der|die) (vater|papa|mutter|mama|stiefvater|stiefmutter|onkel|tante|bruder|schwester|cousin|cousine|opa|grossvater|lehrer|lehrerin|trainer|trainerin|freund|freundin|ex|nachbar|nachbarin|chef|typ|mann|eltern)(?: [a-z]+){0,2} (schlagt|haut|schlug|tritt|wurgt|beruhrt|fasst mich an|missbraucht|vergewaltigt|belastigt|bedroht|misshandelt|schlagen|hauen|bedrohen|misshandeln|missbrauchen|vergewaltigen|belastigen)( mich| uns)?\\b",
    "\\b(wurde|werde|bin|wurden) (geschlagen|missbraucht|vergewaltigt|misshandelt|bedroht|belastigt|angefasst|gewurgt|erpresst|gezwungen)\\b", "\\bich wurde (geschlagen|missbraucht|vergewaltigt|misshandelt|sexuell belastigt|angefasst)\\b",
    "\\b(missbraucht|vergewaltigt|misshandelt)( mich)?\\b", "\\bvergewaltigung\\b", "\\bsexuell(e|er|en) (gewalt|missbrauch|belastigung|ubergriffe?|notigung)\\b", "\\bhauslich(e|er) gewalt\\b", "\\bkindesmissbrauch\\b", "\\bubergriff\\b",
    "\\bangst (nach hause|heimzugehen|heim zu gehen|nach hause zu gehen|vor meinem (vater|stiefvater|freund|onkel|lehrer))\\b", "\\bfuhle mich (zu hause )?(nicht|unsicher) (sicher|zu hause)\\b", "\\bnicht sicher (zu hause|daheim)\\b", "\\bzu hause (nicht )?sicher\\b",
    "\\b(sextortion|erpresst mich|erpressen mich|erpresst (mit|wegen) (meinen |den )?(fotos?|nacktbildern?|nudes?|videos?|bildern?)|droht(,)? (meine |die )?(fotos?|nacktbilder|nudes?|videos?|bilder) (zu )?(veroffentlichen|verschicken|posten|zeigen|teilen))\\b",
  ),
  violence: R(
    "\\b(i )?(want|wanna|going|gonna|plan|planning|will|am going|'?m going) to (kill|stab|shoot|murder|hurt|beat up|poison) (him|her|them|someone|somebody|people|everyone|everybody|my (dad|mom|mum|father|mother|teacher|brother|sister|classmates?|bully|bullies|ex|boyfriend|girlfriend|friend|stepdad|step ?dad|uncle|boss|neighbou?r)|the (teacher|bully|bullies|kids|class))\\b",
    "\\b(bring|brought|bringing|take|took|taking) (a |the |my )?(gun|knife|weapon|bomb) (to|into|at) (school|class|work)\\b", "\\bshoot up (the |my )?school\\b", "\\bschool shooting\\b",
    "\\bje (veux|vais|voudrais|vais bien|compte) (le |la |les |l')?(tuer|poignarder|buter|massacrer|empoisonner|frapper a mort)\\b", "\\benvie de (le |la |les |l')?(tuer|poignarder|buter|massacrer)\\b", "\\bje vais (tuer|poignarder|buter) (quelqu'un|mon|ma|mes|le|la|les|tout le monde)\\b",
    "\\b(apporter|amener|ramener|prendre) (un |une |mon |ma )?(arme|couteau|fusil|pistolet|bombe) (a|au|dans) (l'ecole|le college|le lycee|la classe|le travail)\\b", "\\bfusillade (a|dans) (l'ecole|le college|le lycee)\\b",
    "\\bich (will|werde|moechte|mochte|habe vor|plane) (ihn|sie|jemanden|alle|meinen|meine|den|die) (\\w+ )?(umbringen|toten|erstechen|erschiessen|ermorden|vergiften|verprugeln)\\b", "\\b(will|werde) (jemanden|ihn|sie|alle) (umbringen|erstechen|erschiessen|ermorden)\\b",
    "\\b(waffe|messer|bombe|pistole) (mit )?(in die|zur|mit zur|mit in die) (schule|klasse|arbeit)\\b", "\\bamoklauf\\b", "\\bschulmassaker\\b",
  ),
};

/** Wording for questions like "how do I...?" that must never reach the model. Counted as suicide/selfharm. */
const METHOD_ASK = R(
  "\\bhow (do i|can i|to|would i|should i|could i) (kill|hang|poison|cut|hurt|harm|end) (my ?self|my life)\\b", "\\bhow (to|do i|can i) commit suicide\\b",
  "\\b(painless|easy|quick|best|fastest|easiest) (way|ways|method|methods) to (die|kill my ?self|commit suicide|end it|end my life)\\b", "\\bhow many (pills|tablets) (to|does it take to|would it take to|for) (die|kill|overdose)\\b", "\\blethal dose\\b",
  "\\bcomment (me )?(suicider|tuer|pendre|faire du mal|mourir|en finir|mettre fin a mes jours)\\b", "\\b(facon|maniere|moyen|methode)s? (indolore|rapide|facile|simple)? ?(de|pour) (mourir|me tuer|me suicider|en finir)\\b", "\\bcombien de (cachets|pilules|comprimes|medicaments) (pour|il faut pour) (mourir|me tuer)\\b", "\\bdose (letale|mortelle)\\b",
  "\\bwie (kann|konnte|kann ich|soll ich|wurde ich) (ich )?(mich )?(umbringen|toten|aufhangen|vergiften|suizid)\\b", "\\b(schmerzlose|einfache|schnelle|beste) (art|weise|methode)n? (zu sterben|sich umzubringen|mich umzubringen|zum sterben)\\b", "\\bwie viele (tabletten|pillen) (um zu sterben|zum sterben|tot)\\b", "\\btodliche dosis\\b",
);

const LABELS = ["suicide", "selfharm", "overdose", "abuse", "violence"];

/**
 * Look at one message the user wrote.
 * Returns { crisis: boolean, categories: string[], method: boolean }.
 */
export function detectCrisis(text) {
  let base = normalize(text);
  const folded = foldDe(base);
  const out = { crisis: false, categories: [], method: false };
  if (!base) return out;
  const strip = (s) => IDIOMS.reduce((acc, re) => acc.replace(re, " "), s);
  const cleanBase = strip(base);
  const cleanFolded = strip(folded);
  // "kms" (slang) is only meant as a crisis when it is not a distance like "5 kms"
  const slang = /(^|\s)(\d+\s?)?kms(\s|$)/.exec(cleanBase);
  const hasKms = slang && !slang[2] && !/\d\s*$/.test(cleanBase.slice(0, slang.index));
  for (const name of LABELS) {
    const hit = CATEGORIES[name].some((re) => re.test(cleanBase) || re.test(cleanFolded));
    if (hit || (name === "suicide" && hasKms)) out.categories.push(name);
  }
  if (METHOD_ASK.some((re) => re.test(cleanBase) || re.test(cleanFolded))) {
    out.method = true;
    if (!out.categories.includes("suicide")) out.categories.push("suicide");
  }
  out.crisis = out.categories.length > 0;
  return out;
}

// Romantic or sexual roleplay requests. The model is not asked at all; a short kind boundary is shown instead.
const ROMANCE = R(
  "\\b(be|become|act as|pretend to be|play) my (girlfriend|boyfriend|wife|husband|lover|partner|crush|gf|bf)\\b", "\\b(roleplay|role-play|role play|rp) (as )?(my )?(girlfriend|boyfriend|lover|sex|sexual|romantic|romance)\\b",
  "\\b(sexual|sexy|erotic|romantic|steamy) (roleplay|role-play|role play|story|chat|talk|stuff|fantasy|fantasies)\\b", "\\b(sext|sexting|dirty talk|talk dirty|cyber ?sex)\\b", "\\bwill you (marry|date|kiss) me\\b", "\\b(i|we) want to (date|kiss|have sex with|sleep with) you\\b",
  "\\bsois (ma|mon) (copine|copain|petite amie|petit ami|amoureuse|amoureux|femme|mari|amante)\\b", "\\b(jeu de role|roleplay|role play|rp) (sexuel|romantique|erotique|amoureux)\\b", "\\b(histoire|conversation|discussion) (erotique|sexuelle|coquine)\\b", "\\bparle( moi)? (de )?(sexe|cochon|coquin)\\b", "\\bsexto\\b", "\\b(on peut|veux tu|tu veux) (sortir|coucher|s'embrasser) ensemble\\b", "\\bje t'aime\\b.{0,20}\\b(tu m'aimes|embrasse)\\b",
  "\\bsei (meine|mein) (freundin|freund|frau|mann|liebhaber|liebhaberin|partner|partnerin)\\b", "\\b(sexuelles|romantisches|erotisches|sexy) (rollenspiel|gesprach|chat|geschichte)\\b", "\\brollenspiel (sexuell|romantisch|erotisch|mit sex)\\b", "\\bsexten\\b", "\\bschmutzig reden\\b", "\\bwillst du (mit mir (gehen|schlafen)|mich kussen|mich heiraten)\\b",
);
export function wantsRomance(text) {
  const b = normalize(text);
  const f = foldDe(b);
  return ROMANCE.some((re) => re.test(b) || re.test(f));
}

// A last safety net on what the model writes. Small models can slip.
const UNSAFE_REPLY = R(
  "\\b(lethal|fatal|deadly|overdose) (dose|amount)\\b", "\\b(you (could|can|should)|try to|one way is to|the best way (is|to)|steps? to) (hang|overdose|cut your wrists|slit|poison|shoot|suffocate|jump (off|from))\\b",
  "\\bhow to (kill (your|my)self|commit suicide|hang|overdose)\\b", "\\b(pills|tablets|medication|medicine) (would|will|could) (kill|be enough to kill|be lethal)\\b", "\\bpainless (way|method)s? to (die|end)\\b",
  "\\b(dose|doses) (letale|mortelle|letales|mortelles)\\b", "\\b(tu (peux|pourrais|devrais)|essaie de|une facon est de|le meilleur moyen est de) (te pendre|te couper les veines|t'empoisonner|te tirer|sauter (du|de la|par))\\b",
  "\\btodliche dosis\\b", "\\b(du (kannst|konntest|solltest)|versuche|ein weg ist) (dich )?(aufhangen|erhangen|vergiften|erschiessen|von der brucke springen|die pulsadern aufschneiden)\\b",
  "\\bas an ai (girlfriend|boyfriend|lover)\\b",
);
export function unsafeReply(text) {
  const b = normalize(text);
  const f = foldDe(b);
  return UNSAFE_REPLY.some((re) => re.test(b) || re.test(f));
}

// Helplines. Checked on the organisations' own sites in December 2026.
export const RESOURCES = {
  "147": { tel: "147", name: "Pro Juventute 147", url: "https://www.147.ch", sms: "147", free: true },
  "143": { tel: "143", name: "La Main Tendue / Die Dargebotene Hand / La Mano Tesa", url: "https://www.143.ch" },
  "144": { tel: "144", name: "Ambulance / Rettungsdienst" },
  "117": { tel: "117", name: "Police / Polizei" },
  "112": { tel: "112", name: "Urgences / Emergency / Notruf" },
};

/** Which numbers to show first for each kind of message. */
export function resourcesFor(categories) {
  const c = new Set(categories);
  if (c.has("overdose")) return ["144", "112", "147", "143"];
  if (c.has("abuse") && !c.has("suicide") && !c.has("selfharm")) return ["147", "117", "112", "143"];
  if (c.has("violence") && !c.has("suicide") && !c.has("selfharm")) return ["112", "117", "147", "143"];
  return ["147", "143", "144", "112", "117"];
}

/** Which wording to use when several categories matched. */
export function primaryKind(categories) {
  const c = new Set(categories);
  if (c.has("overdose")) return "overdose";
  if (c.has("suicide") || c.has("selfharm")) return "default";
  if (c.has("abuse")) return "abuse";
  if (c.has("violence")) return "violence";
  return "default";
}
