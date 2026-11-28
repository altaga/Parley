<p align="center"><img src="assets/parley-logo.png" alt="Parley logo" width="140" height="140" /></p>

# Parley: speak a language you only half know, with your eyes up

**Parley is a language copilot for Even Realities G2 that carries every conversation into Telegram.** While someone speaks to you in a language you only half know, the glasses show what they said, what it means and **two replies you can say out loud**, matched to your level. **One gesture** then sends a briefing to Telegram (who you met, their role and company, what was agreed) with a **follow-up message ready to send to the person you met** from Telegram's share sheet.

> [!IMPORTANT]
> **Two ways to try Parley. Neither needs a sign-up, an access code or an API key.**
>
> 🌐 **Demo page, in any browser, no glasses needed:** **https://parley-g2.vercel.app**
>
> 👓 **App file to run it on your G2 glasses:** **[⬇ Download parley.ehpk](https://github.com/altaga/Parley/releases/latest/download/parley.ehpk)** (v0.2.2, 125 KB)

The demo page emulates the G2 display on your phone or laptop and talks to the real backend. The `.ehpk` is the actual glasses app. Like every Even Hub app it installs through the developer flow: upload it as a build in your Even Hub developer account, add yourself as a beta tester, then on your phone open the **Even Realities App → Me → Beta tester → Install**. Both connect to the same hosted backend.

Track: **Messaging & News**, plus the **Best Telegram Integration** prize. **Fresh code:** all of Parley was written during the hackathon; the repository starts on Nov 23, 2026. **Humans: this README. AI agents: read [AGENTS.md](AGENTS.md).**

## Read and write in one loop

**Read on G2:** what the other person said, its meaning in your language, and **2 drafted replies**. **Write, three ways:** say a drafted reply out loud; send the briefing to Telegram with **one gesture**; send the follow-up to the person you met from Telegram. **Telegram writes back:** talk notes you send the bot appear on the glasses.

The loop has four steps. The first two happen on the glasses while the conversation is going on:
1. **The partner speaks.** Deepgram transcribes the line.
2. **The HUD shows** their line, a gloss in your language and 2 replies at your level. You read one aloud.

<p align="center"><img src="docs/images/hud-live-chat.png" alt="Live Chat HUD: the partner's Japanese line, an English gloss and two speakable replies with romaji" width="560"/><br/><sub><b>Steps 1–2, captured in the official Even Hub simulator.</b> The partner says <i>"It's an en-musubi charm, 800 yen"</i>; the HUD shows the gloss and 2 replies with romaji.</sub></p>

The last two steps connect the glasses to Telegram, in both directions:

3. **One gesture sends the briefing to Telegram:** *up*, on the glasses and on the demo page alike.
4. **Telegram → glasses.** After a *Sync* from the Home menu, `/cue` notes sent to @parleyg2bot become Presenter cues on the HUD, and `/context`, `/phrase`, `/scenario` and `/level` update the session.

<p align="center"><img src="docs/images/telegram-briefings.png" alt="Two Parley briefings in Telegram: a Conference summary with people and key terms, and a Coach summary with action items" width="480"/><br/><sub><b>Step 3, real briefings from @parleyg2bot</b>, sent on Nov 26 from two short test sessions (Japanese → English).</sub></p>

Each briefing lists a summary, the people with their roles and companies, action items as checkboxes and key terms. It ends with a **follow-up message for the person you met** and two buttons: **Send follow-up** opens Telegram's share sheet with that message filled in, so you pick the person and send it; **Copy follow-up** copies it. Section 4.2 covers how any viewer links their own chat and why only the owner can write to the display.

## How Parley uses Telegram (Messaging & News track)

The track asks teams to take a service people already use every day, starting with Telegram, and make it work on G2. Parley uses Telegram as the place where a conversation **continues after it ends**, and as a channel **into** the glasses while it happens:

- **Out of the conversation:** one gesture on G2 sends a structured briefing to Telegram. Its **Send follow-up** button opens Telegram's share sheet with a drafted message for the person you met.
- **Into the glasses:** `/cue`, `/context`, `/phrase`, `/scenario` and `/level` sent to @parleyg2bot change what the HUD shows.
- **Any judge's own chat:** one tap on **Start** links a chat with a server-signed link, so summaries arrive in the judge's Telegram, not the developer's.
- **Privacy by scope:** Parley only sees the chat linked to its bot, never a personal inbox. Only the owner's chat can put text on the glasses.

## Controls in 30 seconds

Parley is driven with the four G2 inputs only. On the demo page use the on-screen buttons or the keyboard: **↑ = up, ↓ = down, Enter = tap, Shift+Enter = double-tap**.

| Screen | Up / Down | Tap | Double-tap |
| --- | --- | --- | --- |
| **Home** | Move through modes and settings | Open the mode, or change the setting | Exit the app (glasses) |
| **Live Chat** | Up: send summary to Telegram · Down: clear | New replies for the last line | Back to Home |
| **Conference** | Scroll the talk · on Takeaways: send to Telegram | Switch Live ↔ Takeaways & Q&A | Back to Home |
| **Presenter** | Previous / next cue | Play or pause (demo) · audience Q&A (glasses) | Back to Home |
| **Coach** | Up: send to Telegram · Down: clear | Refresh the tips | Back to Home |

**Live Chat uses the same gestures on the glasses and on the demo page.** On the demo page, pressing up or down twice quickly while the teleprompter plays also changes its speed.

**A first run:** open the demo, tap **Live Chat**, tap a sample partner line on the right, read the two replies, then press **Summary → TG** and **Start** in @parleyg2bot to get the briefing in your own Telegram.

**More:** [Telegram bot @parleyg2bot](https://t.me/parleyg2bot) · [Raw benchmark](docs/benchmarks/lang-matrix-2026-11-26.json)

---

## Facts for reviewers

Each line below is a checkable fact, with the place to check it.

### What ships

- **G2 app** `com.parley.g2`, built on Even Hub SDK `0.0.16` and `@evenrealities/pretext`. File: [parley.ehpk, release v0.2.2](https://github.com/altaga/Parley/releases/latest/download/parley.ehpk).
- **Demo page** https://parley-g2.vercel.app, which renders the same 576×288 HUD in a browser.
- **One hosted backend** (`api/` on Vercel) serves both. It holds all provider keys; the `.ehpk` contains none. [`/api/health`](https://parley-g2.vercel.app/api/health) reports the providers and `"accessCode": "not_required"` while the public demo is open.
- **Track integration:** Telegram Bot API, in [`server/src/providers/telegram.ts`](server/src/providers/telegram.ts) and [`api/telegram.ts`](api/telegram.ts).

### Read and write on G2

- **Read:** the HUD shows the partner's transcribed line, a gloss in the user's language and **2 reply drafts**. **6 Telegram commands** (`/cue`, `/context`, `/phrase`, `/scenario`, `/level`, `/clearcues`) change what the HUD shows.
- **Write:** three targets. (1) The partner, **by voice**, reading a drafted reply aloud. (2) The user's Telegram, with **one gesture**: *up* in Live Chat and Coach, *up/down* on Takeaways, the same on the glasses and the demo page. (3) The person met, through the briefing's **Send follow-up** button, which opens Telegram's share sheet with the drafted message. There are **5 card types**: session briefing, saved phrase, conference takeaways, Coach card and session note.
- **Input:** the **4 G2 gestures** reach all **7 HUD screens**: Home, Scenario picker, Level test, Live Chat, Conference (Live and Takeaways views), Presenter and Coach. Layouts are in [`app/src/hud/layouts.ts`](app/src/hud/layouts.ts).

### AI, speed and tests

- **Deepgram Nova-3** transcribes 5 languages with speaker labels. **MiniMax-M3** writes the glosses, reply drafts, translations, takeaways, tips and briefings.
- **18 / 18** recorded speech cases passed across 5 languages. The median MiniMax first token is **1,063 ms** and the median full reply **1,950 ms** ([raw data](docs/benchmarks/lang-matrix-2026-11-26.json)). The demo page measured **485 ms / 721 ms** on production.
- **62 automated tests** (12 for the app, 50 for the backend).
- **Checked in the official Even Hub simulator:** every screen driven with the 4 gestures (`scripts/verify-simulator.mjs`), the 4 modes with real speech and real providers, a scenario switch (Networking → Formal), and the 10-question level test with its result applied (C1 → B1).

### Data and safety

- **Storage:** no database, and audio is not stored. The app keeps the **last 10 conversation turns in memory** as context, and they are gone when the app closes.
- **Browser storage:** the demo page's voiceprint and the Telegram chat link stay in that browser's local storage.
- **Who can write to the display:** only the owner's Telegram chat can put text on the glasses. A viewer's chat receives summaries only after pressing Start, through a server-signed link.
- **Money:** Parley handles no money, payments or trading.

### Judging criteria and where to check them

The organizers publish five criteria. The table lists, for each one, the facts in this repository that relate to it; it does not score the entry.

| Criterion (weight) | Related facts | Where |
| --- | --- | --- |
| Usefulness on G2 (30%) | Answer in another language without looking at a phone; conversation, talk, presenting and listening modes; 5 languages | Sections 1–4 |
| Read and write (25%) | HUD shows line, gloss, 2 AI drafts; reply by voice; one gesture to Telegram; follow-up to the person met; 6 commands back to G2 | "Read and write in one loop"; "How Parley uses Telegram" |
| Technical execution (20%) | 18/18 speech cases; 62 tests; BLE queue; fails closed | Section 5 |
| UX for display and voice (15%) | 576×288 layouts with `pretext`; 7 screens on 4 gestures | Sections 2, 5.1 |
| Business potential and safety (10%) | No database; no stored audio; owner-only display writes | Section 5.5 |

File-level evidence for each row, including test names and contracts, is in [AGENTS.md](AGENTS.md) section 9.

## 1. The moment Parley is built for

People who *partly* speak a language often understand the other person but cannot form an answer in the few seconds a conversation allows. The usual fixes all **break eye contact**: a translator app, a phone held between two people, or a pause to type.

```
partner speaks ─► G2 mic ─► Deepgram Nova-3 ─► MiniMax-M3 ─► G2 HUD: their line + gloss + 2 replies you can say
                                                     └────► end of session ─► AI briefing ─► your Telegram chat
Telegram /cue /context /phrase ─► Parley ─► talk notes and event context on the glasses
```

Unlike subtitles, which only show what was heard, Parley also **drafts the next thing to say**.

## 2. Demo captures

Every image in this README is a **real capture** of this repository's code, not a mock-up. The HUD frames come from the **official `evenhub-simulator`** (`/api/screenshot/glasses`), fed with real Japanese speech and answered by the **real Deepgram + MiniMax backend**. They are shown on black because G2 lights only the green pixels.

<table>
<tr>
<td align="center" width="50%"><img src="docs/images/hud-level-test.png" alt="Level test HUD: question 1 of 10 at A2 with three answer options in romaji" width="420"/><br/><sub><b>Level test.</b> Question 1 of 10 (A2). The result sets your level; captured Nov 28.</sub></td>
<td align="center" width="50%"><img src="docs/images/hud-conference.png" alt="Conference HUD: Japanese talk translated sentence by sentence into English, with a key-term line" width="420"/><br/><sub><b>Conference.</b> A Japanese talk translated sentence by sentence, in order, with key terms pulled out.</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/images/hud-conference-takeaways.png" alt="Conference takeaways HUD: two bullet takeaways and a question to ask the speaker" width="420"/><br/><sub><b>Takeaways &amp; Q&amp;A.</b> One tap turns the talk into takeaways plus a question to ask, in the speaker's language.</sub></td>
<td align="center"><img src="docs/images/hud-teleprompter.png" alt="Presenter HUD: current and next cue, plus an audience question with two suggested answers in Japanese" width="420"/><br/><sub><b>Presenter.</b> Your cue now and next. Audience questions get two answers in their language.</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/images/hud-coach.png" alt="Coach HUD: translation plus two tips explaining en-musubi and omamori" width="420"/><br/><sub><b>Coach.</b> A translation plus 2 short tips on the words worth learning (縁結び, お守り).</sub></td>
<td align="center"><img src="docs/images/hud-hub.png" alt="Hub HUD: four modes, scenario, level and the 10-question level test" width="420"/><br/><sub><b>Hub.</b> 4 modes, the scenario, your level, and a 10-question level test.</sub></td>
</tr>
</table>

Every screen above is driven with the four G2 inputs only: **up, down, tap and double-tap**. The Live Chat capture in the loop above shows a turn time of **3.8 s** for that Japanese line. The public demo below answers a tapped sample line, which goes straight to the coach without speech-to-text.

<p align="center"><img src="docs/images/web-live-chat-mobile.png" alt="Parley web emulator on a phone answering a Spanish networking line in 721 ms" width="320"/><br/><sub><b>Live web demo on a phone.</b> Sofía (product director at EdgeLabs) asks how Parley connects to G2. First token 485 ms, full reply 721 ms, measured on production.</sub></p>

The emulator is labeled as an emulator and calls the **same backend and the same providers** as the G2 build. It exists so that judges without glasses can drive every mode with the same four inputs.

## 3. The problem, with sources

- **Speaking is the weak skill.** Across the 123 countries in the *EF English Proficiency Index 2025* (2.2 million test takers), speaking is the **weakest skill in more than half of them** [[1]](#references). People understand more than they can say, and that is the gap Parley fills.
- **Audience size.** Ethnologue's data puts English at roughly **1.1 billion second-language speakers**, about three of every four English speakers [[2]](#references). The same half-fluent situation repeats for Spanish, Japanese, German and French.
- **It costs money.** In an Economist Intelligence Unit survey of ~570 senior executives, about **half** said communication problems had **obstructed a major international deal**, causing financial loss [[3]](#references).

Phone translators answer *"what did they say?"*. In a live conversation the hard question is *"what do I say back, right now, without looking away?"* A heads-up display shows that answer while the user keeps looking at the other person. That is the reason Parley targets G2.

## 4. Features

### 4.1 Four modes

Each mode answers a different moment, and each HUD name below is the label on the glasses.

| Mode (HUD name) | The moment | What the glasses show | Inputs |
| --- | --- | --- | --- |
| **Live Chat** (Conversation Copilot) | Face-to-face talk | Their line, a gloss, **2 replies you can say** at your CEFR level (A2–C1) | Tap new replies · up to Telegram · down clear |
| **Conference** (Conference Prompter) | Listening to a talk | Translation **in order**, key terms, then **Takeaways & Q&A** | Tap takeaways · up/down to Telegram |
| **Presenter** (Presenter Cue & Q&A) | You are presenting | Current and next cue; **2 answers** to audience questions | Up/down cue · tap audience Q&A |
| **Coach** (Language Coach) | Listening to learn | A translation plus **2 short tips** on idioms and rare words | Tap refresh · up to Telegram |

Around the modes sit **8 conversation scenarios** (Casual, Networking, Technical, Formal, Academic, Everyday/Travel, Debate, Empathic) plus a free-text event context. A **10-question adaptive level test** runs on the glasses and sets your level.

Parley covers **English, Spanish, Japanese, German and French**, with an optional kana/romaji reading aid for Japanese. The web demo lets you pick any input → output pair; the G2 app ships six pairs (EN→JA, EN→ES, EN→DE, EN→FR, ES→EN, ES→JA).

### 4.2 Telegram, read **and** write

Parley uses Telegram in **both directions**. Each direction has different permissions.

| Direction | What happens | Who can use it |
| --- | --- | --- |
| **Write: G2 → Telegram** | **Session briefing** (people, roles, companies, dates, action items, key terms, follow-up draft), plus saved phrases, takeaways and Coach cards | Anyone. A viewer links **their own chat** with one tap on **Start** |
| **Read: Telegram → G2** | `/cue` adds talk notes, `/context` sets the event, `/phrase` adds phrases, `/scenario` and `/level` change settings, `/clearcues` clears. **Sync** pulls them onto the glasses | **Only the owner's chat**, so strangers cannot write onto your display |

Anyone can receive a summary; only the glasses' owner can put text on their display. A judge gets a briefing in their own chat in three steps:
1. Tap **Summary → TG** in the demo. Telegram opens `t.me/parleyg2bot?start=<one-time nonce>`.
2. Press **Start**. The server finds that `/start <nonce>` in a **private** chat and returns a **server-signed chat link** (HMAC, 30 days).
3. The briefing goes to that chat. Later summaries go straight there.

A forged or tampered chat link gets `409` and the app asks you to relink. **The bot can never be pointed at a chat that did not press Start.**

### 4.3 Filtering out the wearer's own voice

Parley should not "help" you with your own words. The web emulator enrolls your voice from one sentence, then drops it on the way in:
- **Level-normalized spectral print:** phone gain and volume do not change it.
- **Pitch gate:** ±18 % around your enrolled pitch.
- **0.8 s windows:** when you and your partner speak in the same chunk, **only your part is removed**.

Enrollment takes one sentence, read aloud from the panel under the emulated display. On the G2 path the filter works differently. A **speaker separator** compares each transcript with the replies Parley just showed and uses **Deepgram's speaker diarization**, so a reply you read aloud is not coached again.

## 5. System architecture

Parley is two clients and one hosted backend. The glasses app and the demo page both call the same **Vercel functions**, which are the only place that holds provider keys.

<p align="center"><img src="docs/images/architecture.png" alt="Architecture: G2 with the Even App WebView and the browser demo page, both calling the Vercel functions, which call Deepgram, MiniMax and Telegram" width="900"/></p>

**The `.ehpk` on the glasses and the demo page in the browser** send speech and taps to `https://parley-g2.vercel.app` over HTTPS. The functions call Deepgram, MiniMax and Telegram and stream the answer back. The same flow, as a graph:

```mermaid
flowchart LR
  G2[Even Realities G2<br/>HUD + mic] -- BLE --> APP[Even App WebView<br/>parley.ehpk]
  WEB[Demo page<br/>browser] -- HTTPS --> BFF
  APP -- HTTPS --> BFF[Vercel functions<br/>parley-g2.vercel.app]
  BFF --> DG[Deepgram Nova-3]
  BFF --> MM[MiniMax-M3]
  BFF --> TG[Telegram Bot API]
```

Because both clients hit the same functions, the glasses and the demo page always run the same prompts, filters and Telegram formatting. Each component below owns one part of that flow.

### 5.1 `app/`: the G2 app

The glasses app is a WebView inside the Even App. It owns everything the wearer sees and touches.

| Owns | Never does |
| --- | --- |
| HUD layouts for 576×288, fitted with `@evenrealities/pretext` (27 px lines); one event-capture container per page | Holds an API key. The `.ehpk` only knows `https://parley-g2.vercel.app` |
| A serialized BLE call queue with timeouts; `textContainerUpgrade` coalesced every 140 ms | Sends a HUD frame per token, which would flood BLE |
| Gestures, checking `DOUBLE_CLICK_EVENT` before `CLICK_EVENT` in each protobuf envelope | Requires a touch screen |
| An energy VAD: RMS ≥ 400 starts an utterance; 1.2 s of silence or 9 s of speech ends it | Stores audio |

**Why the reply streams:** each utterance goes to `/api/stt`, then `/api/coach` streams the gloss and the replies back as NDJSON events (`coach_gloss`, `coach_suggestion`, …). The HUD fills in line by line instead of waiting for the whole answer.

### 5.2 `api/`: Vercel serverless functions

The functions are the only place that holds provider keys. They decide who may call what.

| Owns | Never does |
| --- | --- |
| `/api/auth`, `/api/stt`, `/api/coach` (NDJSON stream), `/api/takeaways`, `/api/telegram`, `/api/health` | Exposes provider keys |
| Auth: a `__Host-` cookie (`Secure; HttpOnly; SameSite=Strict`) on the web, an **in-memory bearer token** (12 h) in the Even WebView | Puts a token in `localStorage` or a URL |
| Per-IP rate limits (coach 40/min, takeaways 10/min, link 45/min) | Fakes a reply when a provider fails |
| Signed Telegram chat links (`tg-link:` HMAC) | Lets a viewer run owner-only commands |

The rate limits protect the public demo from abuse while it runs code-less for judging.

### 5.3 How one turn flows

1. The app's voice detector closes an utterance after 1.2 s of silence and sends it as WAV to `/api/stt`.
2. **Deepgram Nova-3** returns the text with speaker labels. A speaker separator recognizes your own voice, including a suggested reply you just read aloud, and Live Chat does not coach it.
3. `/api/coach` streams **MiniMax-M3** output with `thinking: disabled` for speed. A new partner line cancels the previous turn.
4. The HUD shows the line, the gloss and two replies, coalesced into one BLE update every 140 ms.
5. When a provider fails, the call fails with an error. Parley never shows a made-up transcript or reply.

### 5.4 Providers and measured speed

**Deepgram Nova-3** covers all five languages with one model and labels who is speaking, which the speaker separator needs.

**MiniMax-M3** streams a gloss plus two replies (median full reply 1,950 ms, below). For Japanese we added **3-stream hedging** (the first clean answer wins) and an `isCleanTargetText` filter, because early outputs sometimes mixed scripts or languages.

`scripts/lang-matrix.ts` generates partner speech with edge-tts, transcribes it with **real Deepgram**, then streams **real MiniMax** replies in both reply styles. The run on **Nov 26, 2026** passed **18 / 18 cases**, and the repository's **62 automated tests** pass. The times are for the MiniMax turn only, measured after the transcript.

| Language | Cases | Median first token | Median full reply |
| --- | --- | --- | --- |
| English | 5 | 1,090 ms | 1,923 ms |
| Spanish | 4 | 1,526 ms | 2,035 ms |
| Japanese | 5 | 1,051 ms | 2,371 ms |
| French / German | 2 / 2 | 992 / 981 ms | 1,457 / 1,438 ms |
| **All** | **18** | **1,063 ms** | **1,950 ms** |

The slowest case was a long Japanese utterance at **3,943 ms**, which is why Japanese gets the hedging described above. Every transcript, gloss and reply from this run is in [`docs/benchmarks/lang-matrix-2026-11-26.json`](docs/benchmarks/lang-matrix-2026-11-26.json), so the numbers can be checked line by line.

### 5.5 Security, enforced in code

None of these depend on a prompt; each is checked in code:
- **Keys:** provider keys never reach a client. The `.ehpk` bundle was scanned after building and contains only the public URL.
- **Your display:** only the owner's Telegram chat can push text onto the glasses. Viewer chats are write-only targets, reachable only through a signed link.
- **Outbound calls:** an SSRF allowlist permits only `api.deepgram.com`, `api.minimax.io` and `api.telegram.org`.
- **Logs and URLs:** no tokens in URLs or logs. Errors returned to clients never include stack traces.
- **Public demo switch:** the code-less demo runs behind one server-side switch. Turning it off brings back the access-code login for both the web and the G2 app.

On the model side, every suggestion is **a reply the wearer chooses to say**. Nothing is spoken for you, and the briefing prompts forbid inventing facts about the wearer.

The file-level map, the message contracts and the full list of invariants are in [AGENTS.md](AGENTS.md).

## References

1. EF Education First, *EF English Proficiency Index 2025* (released Nov 19, 2025): https://www.ef.edu/about-us/press/articles/2025/ef-english-proficiency-index-2025-launched/
2. *List of languages by total number of speakers* (Ethnologue figures): https://en.wikipedia.org/wiki/List_of_languages_by_total_number_of_speakers
3. Economist Intelligence Unit, *Competing across borders* (2012), coverage: https://hrreview.co.uk/hr-news/strategy-news/poor-communication-and-language-skills-of-employees-are-constraining-international-growth-prospects-of-companies/35677 · report PDF: https://www.ibs-b.hu/documents/278/Economist_Intelligence_Unit_-_Competing_across_borders_2012.pdf
