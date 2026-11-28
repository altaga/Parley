# DoraHacks BUIDL — copy/paste text

## Fields

- **BUIDL name:** Parley X Even Realities G2
- **Tagline:** Your G2 shows what they said and two replies you can say out loud, then sends the summary to your Telegram.
- **Track:** Messaging & News (Telegram)
- **Special prize:** Best Telegram Integration
- **Tags:** Even Realities, G2, Smart Glasses, Telegram, AI Agents, Speech-to-Text, Language Learning, Accessibility
- **Links:**
  - Live demo (no sign-up, no code): https://parley-g2.vercel.app
  - GitHub: https://github.com/altaga/Parley
  - Telegram bot: https://t.me/parleyg2bot
  - Video: *(add the YouTube link)*
- **Attachment:** `out.ehpk` (G2 build that connects to the live backend, no access code)

---

## Details (paste into the Details tab; it renders Markdown)

<p align="center"><img src="https://raw.githubusercontent.com/altaga/Parley/main/assets/parley-logo.png" width="120" alt="Parley logo"></p>

**Parley turns Even Realities G2 into a quiet language copilot.** While someone talks to you, the glasses show what they said, a short gloss in your language and **two replies you can say out loud right now**, matched to your level. One tap at the end sends an **AI briefing to your Telegram**: who you met, their role and company, what was agreed, and a follow-up draft. Telegram also writes back: your talk notes and event context arrive on the glasses from the bot.

> **Judges:** open **https://parley-g2.vercel.app** on a phone. It starts straight away. Tap a sample line, then **Summary → TG** and press **Start** in @parleyg2bot to get the briefing in your own chat.

### The problem

People who *partly* speak a language understand more than they can say. The EF English Proficiency Index 2025 (123 countries, 2.2M test takers) finds **speaking is the weakest skill in more than half of the countries** it measures. Translator apps answer *"what did they say?"*, but they make you look down at a phone and break eye contact. In a live conversation the hard question is ***"what do I say back, right now?"*** At conferences the names, companies and promises you heard are gone by evening.

### What Parley does

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-live-chat.png" width="560" alt="Live Chat on G2">

**Live Chat:** the partner's line, a gloss and 2 speakable replies with romaji. This is a real capture from the official Even Hub simulator, answered by Deepgram + MiniMax.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-conference.png" width="560" alt="Conference translation on G2">

**Conference:** a talk translated sentence by sentence, in order, with key terms.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-conference-takeaways.png" width="560" alt="Conference takeaways on G2">

**Takeaways & Q&A:** one tap turns the talk into takeaways and a question to ask. Up/down sends them to Telegram.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-teleprompter.png" width="560" alt="Presenter cues on G2">

**Presenter:** your current and next cue. Audience questions get 2 answers in their language. Cues can come from Telegram with `/cue`.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-coach.png" width="560" alt="Coach tips on G2">

**Coach:** a translation plus 2 short tips on the idioms and rare words worth learning.

Everything is driven with the four G2 inputs, **up / down / tap / double-tap**, including the 10-question level test and both Telegram directions.

### Telegram: read and write

- **Write (G2 → Telegram):** session briefings, saved phrases, conference takeaways and Coach cards. A viewer links **their own chat** with one tap on Start. The server signs that link (HMAC), so the bot can never be pointed at a chat that did not press Start.
- **Read (Telegram → G2):** `/cue`, `/context`, `/phrase`, `/scenario`, `/level`, `/clearcues`. Accepted **only from the owner's chat**, so strangers cannot write onto your display.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/telegram-briefings.png" width="420" alt="Parley briefings in Telegram">

*Real briefings from @parleyg2bot: a summary, the people with their roles, action items and key terms.*

### How it is built

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/architecture.png" width="760" alt="Parley architecture">

- **G2 app:** Even Hub SDK 0.0.16 with HUD text fitted by `@evenrealities/pretext`.
  - A serial BLE queue, and HUD updates coalesced every 140 ms.
  - The packaged `.ehpk` cuts speech with a voice-activity detector and calls the backend over HTTPS. **It ships no API keys.**
- **Backend:** Vercel functions call **Deepgram Nova-3** (speech-to-text), **MiniMax-M3** (streamed gloss, replies and summaries) and the **Telegram Bot API**. A local Express + WebSocket server streams interim transcripts for the official simulator.
- **Measured:** across 18 real speech cases in 5 languages, all 18 passed. MiniMax's median first token is **1.06 s** and the median full reply **1.95 s**. 61 automated tests.
- **Your own voice is filtered out:** the web demo enrolls your voice once, then drops it (level-normalized voiceprint plus pitch, 0.8 s windows), so Parley only coaches you on your partner.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/web-live-chat-mobile.png" width="300" alt="Live demo on a phone">

*The live demo on a phone. A real Spanish networking line, answered in 721 ms.*

### Honest status

- Verified in the official simulator, in a desktop browser and on the production demo.
- **Not yet tested on physical G2 glasses.**
- The packaged build replies after the speaker pauses (~1.2 s), because it uses REST. The local server path streams word by word.

Everything else, from setup to security choices to the full benchmark, is in the GitHub README: https://github.com/altaga/Parley

---

## Feature requests (optional, max 5)

1. **Even Hub SDK: open an external link or deep link.** We need a supported call to open a link like `t.me/<bot>?start=…` in the Telegram app or the system browser. Inside the WebView we rely on `window.open`, whose behavior is undocumented.
2. **Even Hub: document the WebView origin of packaged `.ehpk` builds.** Backends could then use exact-origin CORS. Without it we had to allow any origin and protect the API with bearer tokens instead.
3. **Even Hub SDK: secure storage for a session token.** Keychain or Keystore access from the WebView would keep users signed in across launches. Without it we keep tokens in memory only, so the user re-authenticates on every launch.
4. **G2 microphones: a "wearer is speaking" signal.** It could come from the mic array or bone conduction. That would make separating your voice from your partner's reliable, instead of estimating it from audio.
5. **Telegram Bot API: a filtered or per-chat `getUpdates`.** Today the update offset is global, so deep-link pairing and command sync read from the same queue. A filtered fetch, or webhooks that work without server state, would make linking users from serverless backends simple.
