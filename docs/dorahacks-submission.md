# DoraHacks BUIDL — copy/paste text

## Fields

- **BUIDL name:** Parley X Even Realities G2
- **Tagline:** Read what they said and two replies on your G2, answer out loud, and get the follow-up in Telegram with one gesture.
- **Track:** Messaging & News (Telegram)
- **Special prize:** Best Telegram Integration
- **Tags:** Even Realities, G2, Even Hub, Smart Glasses, Telegram Bot, AI Agents, Speech-to-Text, Language Learning
- **Links:**
  - Demo page (browser, no glasses, no sign-up): https://parley-g2.vercel.app
  - App file for G2 glasses (.ehpk): https://github.com/altaga/Parley/releases/latest/download/parley.ehpk
  - GitHub: https://github.com/altaga/Parley
  - Telegram bot: https://t.me/parleyg2bot
- **Attachment:** `out.ehpk` (G2 build that connects to the live backend, no access code)

---

## Details (paste into the Details tab; it renders Markdown)

<p align="center"><img src="https://raw.githubusercontent.com/altaga/Parley/main/assets/parley-logo.png" width="120" alt="Parley logo"></p>

**Parley is a language copilot for Even Realities G2 that carries every conversation into Telegram.** When someone speaks to you in a language you only half know, the glasses show what they said, what it means and **two replies you can say out loud**, matched to your level. **One gesture** then sends a briefing to Telegram (the people, their roles and companies, what was agreed) with a **follow-up message ready to send to the person you met**.

**Read on G2:** what they said, its meaning and 2 drafted replies. **Write, three ways:** say a draft out loud; send the briefing to Telegram with one gesture; send the follow-up to the person you met from Telegram's share sheet. **Telegram writes back:** talk notes sent to the bot appear on the glasses.

> 🌐 **Demo page (any browser, no glasses):** https://parley-g2.vercel.app
>
> 👓 **App file for your G2:** [⬇ parley.ehpk](https://github.com/altaga/Parley/releases/latest/download/parley.ehpk), installed through the Even Hub beta-tester flow
>
> **Controls:** up / down / tap / double-tap (keyboard on the demo: ↑ ↓ Enter, Shift+Enter). Double-tap always goes back to Home.

On the demo page, tap **Live Chat**, tap a sample partner line, then **Summary → TG** and press **Start** in the bot to get the briefing in your own Telegram.

### The gap

Most people who study a language understand far more than they can say. The EF English Proficiency Index 2025 measured 2.2 million adults in 123 countries and found that **speaking is the weakest skill in more than half of them**.

Translator apps help you understand, but they make you look down at a phone in the middle of a conversation. What you need in that moment is ***what to say back, right now, without breaking eye contact.***

### Why G2 and Telegram

**A heads-up display shows that answer while you keep looking at the other person.** G2 puts two short lines in your field of view while you keep talking. Here is a real Live Chat turn, captured from the official Even Hub simulator with real speech answered by Deepgram and MiniMax:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-live-chat.png" width="560" alt="Live Chat on G2">

The partner's Japanese line sits on top with its English gloss. Below are two replies, with romaji so you can read them aloud. A tap asks for new replies, *up* sends the session briefing to Telegram and *down* clears: the same gestures on the glasses and the demo page.

**Telegram is where people already follow up after an event, so the briefing goes there.** A viewer links their own chat with one tap on Start, and the server signs that link. These are real briefings from the bot:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/telegram-briefings.png" width="420" alt="Parley briefings in Telegram">

Each one lists who spoke, their role, the action items and the key terms, and ends with a follow-up message for the person you met. A **Send follow-up** button opens Telegram's share sheet with it filled in, so you pick that person and send it. Telegram also talks back: `/cue`, `/context`, `/phrase`, `/scenario` and `/level` put your notes and event context on the HUD. Only the owner's chat is accepted, so nobody else can write onto your display.

### More than one moment

A conference is a different moment from a chat, so Parley switches modes. In **Conference**, a talk is translated sentence by sentence and in order:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-conference.png" width="560" alt="Conference translation on G2">

When the talk ends, one tap turns it into takeaways and a question to ask the speaker in their own language. Up or down sends them to Telegram.

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-conference-takeaways.png" width="560" alt="Conference takeaways on G2">

When you are the one on stage, **Presenter** shows your current and next cue. If someone asks a question, two answers appear in their language:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-teleprompter.png" width="560" alt="Presenter cues on G2">

**Coach** is for learning while you listen. It translates and adds two short tips on the words worth keeping, like 縁結び and お守り here:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/hud-coach.png" width="560" alt="Coach tips on G2">

Every screen, including a 10-question level test, works with the four G2 inputs: up, down, tap and double-tap.

### How it fits together

The glasses app is built on the **Even Hub SDK** with **pretext** text fitting. Speech goes to **Deepgram Nova-3**, replies and briefings come from **MiniMax-M3**, and messages go through the **Telegram Bot API**:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/architecture.png" width="760" alt="Parley architecture">

All provider keys stay in the hosted functions; the `.ehpk` carries none. The glasses app and the demo page call the same functions, so both always behave the same.

### Evidence it runs

- **18 of 18** real speech cases in 5 languages passed end to end. MiniMax's median first token is **1.06 s** and the median full reply **1.95 s**.
- **62** automated tests pass.
- The public demo answers on a phone in **721 ms**:

<img src="https://raw.githubusercontent.com/altaga/Parley/main/docs/images/web-live-chat-mobile.png" width="300" alt="Live demo on a phone">

That capture is a Spanish networking line answered by the production backend, the same one the G2 build uses.

Full technical detail, measurements and security choices: https://github.com/altaga/Parley

---

## Feature requests (optional, max 5)

1. **Even Hub SDK: open an external link or deep link.** We need a supported call to open a link like `t.me/<bot>?start=…` in the Telegram app or the system browser. Inside the WebView we rely on `window.open`, whose behavior is undocumented.
2. **Even Hub: document the WebView origin of packaged `.ehpk` builds.** Backends could then use exact-origin CORS. Without it we had to allow any origin and protect the API with bearer tokens instead.
3. **Even Hub SDK: secure storage for a session token.** Keychain or Keystore access from the WebView would keep users signed in across launches. Without it we keep tokens in memory only, so the user re-authenticates on every launch.
4. **G2 microphones: a "wearer is speaking" signal.** It could come from the mic array or bone conduction. That would make separating your voice from your partner's reliable, instead of estimating it from audio.
5. **Telegram Bot API: a filtered or per-chat `getUpdates`.** Today the update offset is global, so deep-link pairing and command sync read from the same queue. A filtered fetch, or webhooks that work without server state, would make linking users from serverless backends simple.
