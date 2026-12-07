# Local Friend

**A private chat friend that lives on your phone.** It listens, it asks good questions, and it is honest with you instead of just agreeing. The AI runs **on your device**: no account, no server, no tracking. Your conversations never leave your phone.

> ⚠️ **Local Friend is an AI, not a person, not a therapist and not a doctor.** It can be wrong. It cannot replace real help. If you are in danger or thinking about hurting yourself, call **147** (young people) or **143**, or **144 / 112** in an emergency (Switzerland). See [Get help](#if-you-need-help-now).

[Français ↓](#français)

![Chat](docs/15-suggest.png) ![Tools](docs/16-tools.png) ![Breathing](docs/18-breathing.png) ![Crisis card](docs/06-crisis-card.png)

*The screenshots use a scripted test engine so the UI can be tested without a GPU. They show the screens, not the real model's wording.*

---

## Install on iPhone (Safari)

You need an **iPhone or iPad with iOS 26 or newer** (WebGPU is what lets the AI run on the phone's graphics chip).

1. Open the app's web address in **Safari** (it must be Safari, not another browser).
2. Tap **Share** (the square with the arrow) → **Add to Home Screen** → **Add**.
3. Open **Local Friend** from your Home Screen.
4. Read the short note and tap **I understand**.
5. On **Wi-Fi**, tap **Download the AI** (280 MB for the small model). Keep the app open until it says *Ready*.
6. Talk. After this one download it works **offline**, in airplane mode too.

Good to know:

- The phone needs a few hundred MB of free space. If it says it ran out of memory, close other apps or use the small model.
- Safari may clear a website's data if you don't use it for a long time. Installing to the Home Screen helps, but if the AI disappears you can download it again.
- Older than iOS 26? The app still opens and the **Get help** tab and safety card still work, but the AI cannot run.

## Install on a computer

Chrome or Edge (recent) work too: open the same address and use the browser's *Install* button. Firefox and Safari on Mac may not have WebGPU enabled yet.

## What's new in 0.2.0

- **Better replies from the small AI.** A shorter, clearer personality with tone examples in your language (EN/FR/DE): warm, 2-3 sentences, one good question, honest pushback instead of agreeing with everything. The app now stops the small model from copying itself: older answers are cut to one sentence in what the AI sees, repetition penalties are on, and an answer that copies an earlier one is thrown away and written again once.
- **Memory you control.** *About me* lines can be edited. When you mention something like "my dog is called Max", the app offers to remember it, and nothing is saved unless you tap **Save** (you can switch the suggestions off). The chat you were in opens again next time.
- **Tools that work without the AI** (also offline, also on phones that can't run the AI): a **mood check-in** with a 14-day history, **breathing** (box 4-4-4-4, 4-7-8, calm 4-6) with an animated circle, **5-4-3-2-1 grounding**, and a **journal** with questions to write about. Crisis words typed into a mood note or the journal show the same help card as the chat. A **Call 147** button is on the Tools screen, and *Need help now?* is on every screen.
- **Polish:** typing dots, the answer streams in with a cursor, a Stop button that keeps what was written, conversation starters, Light / Dark / Automatic in Settings, and a link for help outside Switzerland.
- **Updates:** every script and style URL carries the build id (`?v=…`) and a test checks that every file the app loads is published, so an update can't get stuck on a missing file.

## What it is (and isn't)

**Is:** a friend that is always there to listen. It reflects back what you said, asks one good question at a time, remembers what you told it earlier in the chat, and answers in your language (French, English or German).

**Is not a yes-man.** Its instructions say: don't flatter, don't just agree, validate feelings but not every conclusion, gently question harsh self-talk ("I'm worthless"), say honestly when a plan worries it, and offer another point of view. Without lecturing.

**Isn't:** a therapist, a diagnosis tool, a medical or medication adviser, or a romantic partner (it declines romantic and sexual role-play). It encourages real-life connection: friends, family, a trusted adult.

You can read and change the whole personality in [`js/prompts.js`](js/prompts.js).

## Safety

Safety does not depend on the AI behaving. It is plain code that runs **before** the model sees your message:

- **Crisis detection** (French, English, German): words about suicide, self-harm, overdose, abuse/assault/sextortion and violence against others show a **crisis card** with tap-to-call helplines, and a short, caring, fixed reply. **The model is not asked about that message at all.** Afterwards, for the rest of that chat, the AI is told to be extra gentle and to point to help. See [`js/crisis.js`](js/crisis.js) and [`tests/crisis.test.mjs`](tests/crisis.test.mjs).
- Questions about methods ("how many pills…") are treated as a crisis, never answered.
- A last check on the AI's reply blocks anything that looks like methods or doses.
- Romantic or sexual role-play requests get a kind, fixed "I'm a friend, not a partner" reply.
- A first-run disclaimer, and a permanent note: *Not a therapist · AI can be wrong · Need help now?*

**Limits, honestly:** keyword detection can miss things (slang, typos, hints, other languages) and can trigger when it isn't needed (the rule is "when in doubt, show the card"). A very small AI can also say things that are wrong, tone-deaf or too agreeable, despite its instructions. Treat Local Friend as a place to think out loud, not as care.

### If you need help now

| Number | Who | Notes |
|---|---|---|
| **147** | Pro Juventute, for children and young people | Free, confidential, day and night. Call or text 147. Also WhatsApp and e-mail: [147.ch](https://www.147.ch) |
| **143** | La Main Tendue / Die Dargebotene Hand / La Mano Tesa | Someone to listen, day and night, anonymous. Chat and e-mail on [143.ch](https://www.143.ch) |
| **144** | Ambulance | Medical emergency |
| **117** | Police | You or someone else is in danger |
| **112** | General emergency number | Works from any phone |

Checked on 147.ch, 143.ch and ch.ch in December 2026. Please re-check if you fork this for another country.

## Privacy

- Chats, notes and settings are stored **only on your device** (IndexedDB). No account. No analytics. No server of ours. See the code: it makes no requests except the model download.
- The only thing ever downloaded besides the app itself is the **AI model**, once: model files from Hugging Face and the GPU program from GitHub (`raw.githubusercontent.com`). After that the app works offline. The app's own code and the WebLLM library are served from the same place as the page (no CDN).
- **Settings → Delete all chats**, or **Delete everything**, wipes it. You can also delete single chats (**History**) and single notes.
- **About me** is an optional list of things you want the friend to keep in mind. You write it, edit it, delete it. The app may *suggest* a line from what you wrote in a chat, but only saves it when you tap Save. It never suggests anything with long numbers, e-mail or street addresses. Don't put passwords, addresses or phone numbers in it.
- **Mood check-ins and the journal** stay on the device. The AI sees only today's latest check-in (the face and the words you picked, not your note). The journal is never given to the AI.
- Anyone who can unlock your phone can open the app. Delete chats whenever you like.

## Models

| Choice | Model | Download | Memory | Good for |
|---|---|---|---|---|
| Small & fast (default) | Qwen2.5-0.5B-Instruct (q4f16, q4f32 fallback) | ~280 MB | ~1 GB | most recent iPhones; simpler answers |
| Better answers | Qwen2.5-1.5B-Instruct (q4f16, q4f32 fallback) | ~870 MB | ~1.7 GB | iPhone 15 Pro or newer, iPad with 8 GB; smarter, slower |

Runs with [WebLLM](https://github.com/mlc-ai/web-llm) (MLC) on WebGPU. Small models are limited: they can lose the thread in long chats, mix languages, or be bland. The 1.5B model is noticeably better at honest pushback than the 0.5B one.

## Run it yourself

A web app needs `https://` or `http://localhost` (for the service worker and WebGPU). Pick one:

```bash
git clone https://github.com/ari1selvi1-rgb/local-friend.git
cd local-friend
npm ci          # only needed for tests, vendor/ is already included
npm run serve   # http://localhost:8080/
```

or, with no Node: `python3 -m http.server 8080` in the folder, then open `http://localhost:8080/`.

To try it from an iPhone on your network you need HTTPS (Safari only enables WebGPU and install on secure pages), for example through a tunnelling tool or by publishing it (below).

### Tests

```bash
npm test                          # 79 unit tests: crisis detection (FR/EN/DE), storage, what the AI is told (with a snapshot), anti-copy check, memory suggestions, tools, offline file list
npm run smoke                     # headless Chrome as an iPhone (iOS 26 Safari user agent, 393x852): 122 checks, writes docs/*.png
npm run smoke -- --real-ai        # also downloads the real small model and chats with it (slow, uses a software GPU)
npm run smoke -- --url https://<user>.github.io/local-friend/   # the same checks against a published copy
node scripts/upgrade-test.mjs     # installs the OLD releases (0.1.0, 0.1.1, 0.1.3, 0.1.4) from git, publishes the new files, checks the installed app replaces itself, reopened or left open, and keeps chats and notes
node scripts/real-test.mjs        # real model on a real WebGPU device: reply, lost engine, killed worker, reopen (needs a GPU, see below)
```

### If Safari says "A problem repeatedly occurred"

That means iOS closed the page, almost always because the AI used too much memory. Since 0.1.4 the AI never starts by
itself when the app opens: it starts when you tap to start it or send a message. If the app was closed while the AI was
starting or answering, it opens in a safe mode and offers the small model or deleting the AI download.

To reset the app, open **https://ari1selvi1-rgb.github.io/local-friend/?safe=1** in Safari. That rescue page starts nothing, removes the
app's offline copy and fetches the newest files. Chats and notes are kept unless you choose "Delete everything".
If even that page does not open: Settings → Safari → Advanced → Website Data → remove `ari1selvi1-rgb.github.io`,
then open the address again in Safari and add it to the Home Screen again.

### Which version is on my phone?

The header shows the version and a build id, for example `v0.1.3 · fdedfd`. The app checks for a new version every time it is opened or comes back to the front, and reloads itself at most once per version (never while an answer is being written, never in a loop). If the id in the header is older than the one on GitHub, close the app completely (swipe it away in the app switcher) and open it again.

After changing any file in `css/`, `js/`, `icons/`, `vendor/` or `index.html`, run `npm run precache` so the offline file list in `sw.js`, the build id and the `?v=` URLs in the pages are up to date (a test checks this).

### Publish (GitHub Pages)

Settings → Pages → *Deploy from a branch* → branch `main`, folder `/ (root)`. The address will be `https://<user>.github.io/local-friend/`. The app works under any sub-path.

## What's inside

```
index.html, manifest.webmanifest, sw.js   the installable app + offline cache
css/app.css                               look (light + dark, iPhone safe areas)
js/crisis.js                              safety checks (before the AI) + helplines
js/prompts.js                             the friend's personality, what the AI is told, the anti-copy check
js/memory.js                              "remember this?" suggestions (plain patterns, no AI)
js/tools.js                               mood, breathing, grounding and journal data
js/llm.js, llm-worker.js                  on-device AI (WebLLM) + a scripted test engine (?mock-ai)
js/store.js                               on-device storage (chats, notes, settings)
js/i18n.js, lang.js                       FR/EN/DE screens and language detection
vendor/web-llm                            the WebLLM library (Apache-2.0), no CDN
tests/, scripts/                          tests, smoke test, tools
```

## Not done / not tested yet

- The real model has never been run end to end by the automated tests: the build machine has no GPU, and the software GPU (SwiftShader) runs out of memory before the first word. `scripts/real-test.mjs` is ready for a machine with a real GPU (Mac or PC with Chrome).
- Real-iPhone testing. The automated tests use Chrome pretending to be Safari on an iPhone. Behaviour of the real model on a real iPhone (speed, memory, Safari quirks) still has to be checked by hand.
- Voice input, notifications, sync across devices and desktop-Ollama support are intentionally not included.

## Licence

MIT, see [LICENSE](LICENSE). WebLLM is Apache-2.0 (see `vendor/web-llm/LICENSE`). The Qwen2.5 models have their own licences (0.5B and 1.5B: Apache-2.0).

---

## Français

**Local Friend est un ami de discussion privé, qui vit sur ton téléphone.** Il écoute, pose de bonnes questions, et reste honnête avec toi au lieu de toujours te donner raison. L'IA tourne **sur ton appareil** : pas de compte, pas de serveur, pas de suivi. Tes conversations ne quittent jamais ton téléphone.

> ⚠️ **Local Friend est une IA : pas une personne, pas un thérapeute, pas un médecin.** Elle peut se tromper et ne remplace pas une vraie aide. Si tu es en danger ou si tu penses à te faire du mal : **147** (jeunes), **143**, ou **144 / 112** en cas d'urgence (Suisse).

**Installer sur iPhone (Safari)** : il faut un iPhone ou iPad sous **iOS 26 ou plus récent**.
1. Ouvre l'adresse de l'app dans **Safari**.
2. Touche **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
3. Ouvre **Local Friend** depuis l'écran d'accueil et touche **J'ai compris**.
4. En **Wi-Fi**, touche **Télécharger l'IA** (280 Mo) et garde l'app ouverte jusqu'à « Prêt ».
5. Parle. Ensuite ça marche **hors ligne**.

**Sécurité** : avant que l'IA ne lise ton message, du code simple repère les mots liés au suicide, à l'automutilation, aux abus, aux violences ou à une surdose (français, anglais, allemand). Il affiche alors une carte avec les numéros (147, 143, 144, 117, 112) et un court message bienveillant ; l'IA n'est pas sollicitée pour ce message. Ce repérage peut rater des choses : ce n'est pas un soin.

**Nouveau en 0.2.0** : réponses plus courtes et plus justes (l'IA ne se répète plus), « Moi » modifiable avec des suggestions que tu acceptes ou non, et des **outils sans IA** : humeur du jour, respiration (carrée, 4-7-8), ancrage 5-4-3-2-1 et journal. Bouton « Appeler le 147 » dans les outils, thème clair/sombre.

**Confidentialité** : chats et notes restent uniquement sur l'appareil. **Réglages → Effacer tous les chats** ou **Tout effacer** supprime tout.

**Lancer soi-même** : `npm run serve` puis `http://localhost:8080/`, ou `python3 -m http.server 8080`. **Tests** : `npm test` et `npm run smoke`.
