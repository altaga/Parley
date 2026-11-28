# DoraHacks BUIDL — copy/paste text

## Fields

- **BUIDL name:** Parley X Even Realities G2
- **Tagline:** A heads-up language copilot for Even Realities G2: what they said, two replies you can say out loud, and the summary in your Telegram.
- **Track:** Messaging & News (Telegram)
- **Special prize:** Best Telegram Integration
- **Tags:** Even Realities, G2, Even Hub, Smart Glasses, Telegram Bot, AI Agents, Speech-to-Text, Language Learning
- **Links:**
  - Live demo (no sign-up, no code): https://parley-g2.vercel.app
  - GitHub: https://github.com/altaga/Parley
  - Telegram bot: https://t.me/parleyg2bot
- **Attachment:** `out.ehpk` (G2 build that connects to the live backend, no access code)

---

## Details (paste into the Details tab; it renders Markdown)

<p align="center"><img src="https://raw.githubusercontent.com/altaga/Parley/main/assets/parley-logo.png" width="120" alt="Parley logo"></p>

**Parley is a heads-up language copilot built for Even Realities G2.** When someone speaks to you in a language you only half know, the glasses show what they said and **two replies you can say out loud**, matched to your level. When the conversation ends, **@parleyg2bot sends the briefing to your Telegram**: the people, their roles and companies, and what was agreed. **Telegram talks back too:** notes you send the bot appear on your glasses.

> **Try it in one minute:** open **https://parley-g2.vercel.app** on a phone, tap a sample line, then **Summary → TG** and press **Start** in the bot.

### The gap

Most people who study a language can understand far more than they can say. The EF English Proficiency Index 2025 measured 2.2 million adults in 123 countries and found that **speaking is the weakest skill in more than half of them**. Translator apps help you understand, but they make you look down at a phone in the middle of a conversation. What you really need in that moment is ***what to say back, right now, without breaking eye contact.***

### Why G2 and Telegram

**A display you can read without looking away is the only place that answer fits.** G2 puts two short lines in your field of view while you keep talking. Telegram is already where people keep in touch after an event, so it is where the follow-up belongs.

Parley uses both directions of Telegram:
- **Glasses → Telegram:** session briefings, saved phrases, conference takeaways and Coach cards go to your chat. Linking your chat is one tap on **Start**, and the link is signed by the server.
- **Telegram → glasses:** send `/cue`, `/context`, `/phrase`, `/scenario` or `/level`, and your talk notes and event context arrive on the HUD. Only the owner's chat is accepted, so nobody else can write onto your display.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/telegram-briefings.png" width="420" alt="Parley briefings in Telegram">

*Real briefings from @parleyg2bot: a summary, people with their roles, action items and key terms.*

### On the glasses

Real captures from the official Even Hub simulator, with real speech answered by Deepgram and MiniMax:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-live-chat.png" width="560" alt="Live Chat on G2">

**Live Chat:** their line, a gloss, and two replies you can say, with romaji.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-conference.png" width="560" alt="Conference translation on G2">

**Conference:** a talk translated sentence by sentence, in order.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-conference-takeaways.png" width="560" alt="Conference takeaways on G2">

**Takeaways & Q&A,** ready to send to Telegram.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-teleprompter.png" width="560" alt="Presenter cues on G2">

**Presenter:** your next cue, and two answers when the audience asks.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-coach.png" width="560" alt="Coach tips on G2">

**Coach:** a translation plus two tips on the words worth learning.

Every screen, including the 10-question level test and both Telegram directions, works with **up / down / tap / double-tap**.

### How it fits together

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/architecture.png" width="760" alt="Parley architecture">

- **Glasses:** **Even Hub SDK** and **pretext** for the 576×288 HUD.
- **Speech and replies:** **Deepgram Nova-3** transcribes; **MiniMax-M3** writes the replies and briefings.
- **Messaging:** the **Telegram Bot API**.
- **Keys:** they stay in serverless functions; the `.ehpk` carries none.

### Evidence it runs

- **18 of 18** real speech cases in 5 languages passed end to end. MiniMax's median first token is **1.06 s** and the median full reply **1.95 s**.
- **61** automated tests pass.
- The public demo answers on a phone in under a second (721 ms measured):

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/web-live-chat-mobile.png" width="300" alt="Live demo on a phone">

**Not yet tested on physical G2 glasses.** All results above come from the official simulator, a browser and the production backend.

Full technical detail, measurements and security choices: https://github.com/altaga/Parley

---

## Feature requests (optional, max 5)

1. **Even Hub SDK: open an external link or deep link.** We need a supported call to open a link like `t.me/<bot>?start=…` in the Telegram app or the system browser. Inside the WebView we rely on `window.open`, whose behavior is undocumented.
2. **Even Hub: document the WebView origin of packaged `.ehpk` builds.** Backends could then use exact-origin CORS. Without it we had to allow any origin and protect the API with bearer tokens instead.
3. **Even Hub SDK: secure storage for a session token.** Keychain or Keystore access from the WebView would keep users signed in across launches. Without it we keep tokens in memory only, so the user re-authenticates on every launch.
4. **G2 microphones: a "wearer is speaking" signal.** It could come from the mic array or bone conduction. That would make separating your voice from your partner's reliable, instead of estimating it from audio.
5. **Telegram Bot API: a filtered or per-chat `getUpdates`.** Today the update offset is global, so deep-link pairing and command sync read from the same queue. A filtered fetch, or webhooks that work without server state, would make linking users from serverless backends simple.
