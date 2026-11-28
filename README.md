<p align="center"><img src="assets/parley-logo.png" alt="Parley logo" width="140" height="140" /></p>

# Parley: speak a language you only half know, with your eyes up

**Parley turns Even Realities G2 into a quiet language copilot.** While someone talks to you, the glasses show what they said, a short gloss in your language and **two replies you can say out loud right now**, matched to your level. When the conversation ends, **one tap sends an AI briefing to your Telegram**: who you met, their role and company, what was agreed and a follow-up draft.

> [!IMPORTANT]
> **Two ways to try Parley. Neither needs a sign-up, an access code or an API key.**
>
> 🌐 **Demo page, in any browser, no glasses needed:** **https://parley-g2.vercel.app**
>
> 👓 **App file to run it on your G2 glasses:** **[⬇ Download parley.ehpk](https://github.com/altaga/Parley/releases/latest/download/parley.ehpk)** (v0.2.0, 125 KB)

The demo page emulates the G2 display on your phone or laptop and talks to the real backend. The `.ehpk` is the actual glasses app. Like every Even Hub app it installs through the developer flow: upload it as a build in your Even Hub developer account, add yourself as a beta tester, then on your phone open the **Even Realities App → Me → Beta tester → Install**. Both connect to the same hosted backend.

Track: **Messaging & News**, plus the **Best Telegram Integration** prize. **Humans: this README. AI agents: read [AGENTS.md](AGENTS.md).**

## Controls in 30 seconds

Parley is driven with the four G2 inputs only. On the demo page use the on-screen buttons or the keyboard: **↑ = up, ↓ = down, Enter = tap, Shift+Enter = double-tap**.

| Screen | Up / Down | Tap | Double-tap |
| --- | --- | --- | --- |
| **Home** | Move through modes and settings | Open the mode, or change the setting | Exit the app (glasses) |
| **Live Chat** | Up: send summary to Telegram · Down: clear | New replies for the last line | Back to Home |
| **Conference** | Scroll the talk · on Takeaways: send to Telegram | Switch Live ↔ Takeaways & Q&A | Back to Home |
| **Presenter** | Previous / next cue | Play or pause (demo) · audience Q&A (glasses) | Back to Home |
| **Coach** | Up: send to Telegram · Down: clear | Refresh the tips | Back to Home |

**On the glasses, Live Chat works as a menu:** up/down move the cursor over the two replies, *Refresh* and *Send Session Briefing to Telegram*, and a tap acts on the selected line (tapping a reply saves it to your phrasebook). On the demo page, pressing up or down twice quickly while the teleprompter plays changes its speed.

**A first run:** open the demo, tap **Live Chat**, tap a sample partner line on the right, read the two replies, then press **Summary → TG** and **Start** in @parleyg2bot to get the briefing in your own Telegram.

**More:** [Telegram bot @parleyg2bot](https://t.me/parleyg2bot) · [Raw benchmark](docs/benchmarks/lang-matrix-2026-11-26.json)

---

## 1. Thirty seconds

People who *partly* speak a language freeze in real conversations. The words exist somewhere in their head, but not in the two seconds they have to answer. The usual fixes all **break eye contact**: a translator app, a phone held between two people, or a pause to type.

```
partner speaks ─► G2 mic ─► Deepgram Nova-3 ─► MiniMax-M3 ─► G2 HUD: their line + gloss + 2 replies you can say
                                                     └────► end of session ─► AI briefing ─► your Telegram chat
Telegram /cue /context /phrase ─► Parley ─► talk notes and event context on the glasses
```

**The one-minute test.** After reading this, the sentence to repeat is *"Parley shows what the other person said and two things I can say back, on my glasses, and sends me the summary on Telegram."* The wrong sentence is *"Parley is a subtitle app"*. Subtitles only tell you what you heard; **Parley gives you the next thing to say.**

## 2. Demo: what is actually running

Every image in this README is a **real capture** of this repository's code, not a mock-up. The HUD frames come from the **official `evenhub-simulator`** (`/api/screenshot/glasses`), fed with real Japanese speech and answered by the **real Deepgram + MiniMax backend**. They are shown on black because G2 lights only the green pixels.

<table>
<tr>
<td align="center" width="50%"><img src="docs/images/hud-live-chat.png" alt="Live Chat HUD: the partner's Japanese line, an English gloss and two speakable replies with romaji" width="420"/><br/><sub><b>Live Chat.</b> The partner says <i>"It's an en-musubi charm, 800 yen"</i>. The glasses show the gloss and 2 replies with romaji.</sub></td>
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

Every screen above is driven with the four G2 inputs only: **up, down, tap and double-tap**. The Live Chat header shows the turn time, **3.2 s** for that Japanese line. The public demo below answers a tapped sample line, which goes straight to the coach without speech-to-text.

<p align="center"><img src="docs/images/web-live-chat-mobile.png" alt="Parley web emulator on a phone answering a Spanish networking line in 721 ms" width="320"/><br/><sub><b>Live web demo on a phone.</b> Sofía (product director at EdgeLabs) asks how Parley connects to G2. First token 485 ms, full reply 721 ms, measured on production.</sub></p>

The emulator is labeled as an emulator and calls the **same backend and the same providers** as the G2 build. It exists so that judges without glasses can drive every mode with the same four inputs.

## 3. Why this matters

- **Speaking is the weak skill.** Across the 123 countries in the *EF English Proficiency Index 2025* (2.2 million test takers), speaking is the **weakest skill in more than half of them** [[1]](#references). People understand more than they can say, and that is the gap Parley fills.
- **The audience is huge.** Ethnologue's data puts English at roughly **1.1 billion second-language speakers**, about three of every four English speakers [[2]](#references). The same half-fluent situation repeats for Spanish, Japanese, German and French.
- **It costs money.** In an Economist Intelligence Unit survey of ~570 senior executives, about **half** said communication problems had **obstructed a major international deal**, causing financial loss [[3]](#references).

Phone translators answer *"what did they say?"*. In a live conversation the hard question is *"what do I say back, right now, without looking away?"* **A heads-up display is the only place where that answer does not break eye contact**, and that is why Parley is built for G2.

## 4. Features

### 4.1 Four modes, built for a glance

Each mode answers a different moment, and each HUD name below is the label on the glasses.

| Mode (HUD name) | The moment | What the glasses show | Inputs |
| --- | --- | --- | --- |
| **Live Chat** (Conversation Copilot) | Face-to-face talk | Their line, a gloss, **2 replies you can say** at your CEFR level (A2–C1) | Up/down pick · tap save, refresh or TG |
| **Conference** (Conference Prompter) | Listening to a talk | Translation **in order**, key terms, then **Takeaways & Q&A** | Tap takeaways · up/down to Telegram |
| **Presenter** (Presenter Cue & Q&A) | You are presenting | Current and next cue; **2 answers** to audience questions | Up/down cue · double-tap up/down speed |
| **Coach** (Language Coach) | Listening to learn | A translation plus **2 short tips** on idioms and rare words | Tap refresh · up to Telegram |

Around the modes sit **8 conversation scenarios** (Casual, Networking, Technical, Formal, Academic, Everyday/Travel, Debate, Empathic) plus a free-text event context. A **10-question adaptive level test** runs on the glasses and sets your level.

Parley covers **English, Spanish, Japanese, German and French**, with an optional kana/romaji reading aid for Japanese. The web demo lets you pick any input → output pair; the G2 app ships six pairs (EN→JA, EN→ES, EN→DE, EN→FR, ES→EN, ES→JA).

### 4.2 Telegram, read **and** write

Telegram is not a share button here. It is the **companion channel** for the glasses, in both directions, and each direction has its own audience.

| Direction | What happens | Who can use it |
| --- | --- | --- |
| **Write: G2 → Telegram** | **Session briefing** (people, roles, companies, dates, action items, key terms, follow-up draft), plus saved phrases, takeaways and Coach cards | Anyone. A viewer links **their own chat** with one tap on **Start** |
| **Read: Telegram → G2** | `/cue` adds talk notes, `/context` sets the event, `/phrase` adds phrases, `/scenario` and `/level` change settings, `/clearcues` clears. **Sync** pulls them onto the glasses | **Only the owner's chat**, so strangers cannot write onto your display |

The split is deliberate. Anyone can receive a summary, but only the glasses' owner can put text in front of their eyes. Here is what a briefing looks like when it lands:

<p align="center"><img src="docs/images/telegram-briefings.png" alt="Two Parley briefings in Telegram: a Conference summary with people and key terms, and a Coach summary with action items" width="480"/><br/><sub><b>Real briefings from @parleyg2bot</b>, sent on Nov 26 from two short test sessions (Japanese → English).</sub></p>

Each briefing has a summary, the people with their companies and roles, action items as checkboxes, and key terms. A judge gets one in three steps:
1. Tap **Summary → TG** in the demo. Telegram opens `t.me/parleyg2bot?start=<one-time nonce>`.
2. Press **Start**. The server finds that `/start <nonce>` in a **private** chat and returns a **server-signed chat link** (HMAC, 30 days).
3. The briefing goes to that chat. Later summaries go straight there.

A forged or tampered chat link gets `409` and the app asks you to relink. **The bot can never be pointed at a chat that did not press Start.**

### 4.3 Your own voice stays out of the way

Parley should not "help" you with your own words. The web emulator enrolls your voice from one sentence, then drops it on the way in:
- **Level-normalized spectral print:** phone gain and volume do not change it.
- **Pitch gate:** ±18 % around your enrolled pitch.
- **0.8 s windows:** when you and your partner speak in the same chunk, **only your part is removed**.

Enrollment takes one sentence, read aloud from the panel under the emulated display. On the G2 path the filter works differently. A **speaker separator** compares each transcript with the replies Parley just showed and uses **Deepgram's speaker diarization**, so a reply you read aloud is not coached again.

## 5. System architecture

The diagram below shows what ships today. Provider keys exist only on the server side, never in the glasses app or the web page.

<p align="center"><img src="docs/images/architecture.png" alt="Architecture: G2 and Even App WebView or browser emulator, Vercel BFF and local Express server, then Deepgram, MiniMax and Telegram" width="900"/></p>

There are two paths to the same providers. **The packaged `.ehpk` and the public demo** call the **Vercel functions in `api/`** over HTTPS. **Local development and the official simulator** use the **Express + WebSocket server in `server/`**, which streams interim transcripts. The same split, as a graph:

```mermaid
flowchart LR
  G2[Even Realities G2<br/>HUD + mic] -- BLE --> APP[app/ Even App WebView<br/>.ehpk]
  EMU[web-emulator/<br/>browser G2] --> BFF
  APP -- HTTPS bearer --> BFF[api/ Vercel BFF]
  SIM[official simulator] --> SRV[server/ Express + /ws/session]
  BFF --> DG[Deepgram Nova-3]
  BFF --> MM[MiniMax-M3]
  BFF --> TG[Telegram Bot API]
  SRV --> DG & MM & TG
```

Because the Vercel functions **import the same `server/src/` provider modules**, a prompt fix or a filter change ships to both paths at once. Each component below owns one side of that split.

### 5.1 `app/`: the G2 app

The glasses app is a WebView inside the Even App. It owns everything the wearer sees and touches.

| Owns | Never does |
| --- | --- |
| HUD layouts for 576×288, fitted with `@evenrealities/pretext` (27 px lines); one event-capture container per page | Holds an API key. The `.ehpk` only knows `https://parley-g2.vercel.app` |
| A serialized BLE call queue with timeouts; `textContainerUpgrade` coalesced every 140 ms | Sends a HUD frame per token, which would flood BLE |
| Gestures, checking `DOUBLE_CLICK_EVENT` before `CLICK_EVENT` in each protobuf envelope | Requires a touch screen |
| An energy VAD: RMS ≥ 400 starts an utterance; 1.2 s of silence or 9 s of speech ends it | Stores audio |

**Why REST in the `.ehpk`:** Vercel functions cannot hold WebSockets. Instead of hosting another server, the app turns REST calls into the **same event stream** (`coach_gloss`, `coach_suggestion`, …) that the WebSocket server sends. The HUD code does not know which transport it is on.

### 5.2 `api/`: Vercel serverless functions

The functions are the only place that holds provider keys. They decide who may call what.

| Owns | Never does |
| --- | --- |
| `/api/auth`, `/api/stt`, `/api/coach` (NDJSON stream), `/api/takeaways`, `/api/telegram`, `/api/health` | Exposes provider keys |
| Auth: a `__Host-` cookie (`Secure; HttpOnly; SameSite=Strict`) on the web, an **in-memory bearer token** (12 h) in the Even WebView | Puts a token in `localStorage` or a URL |
| Per-IP rate limits (coach 40/min, takeaways 10/min, link 45/min) | Fakes a reply when a provider fails |
| Signed Telegram chat links (`tg-link:` HMAC) | Lets a viewer run owner-only commands |

The rate limits live in memory per serverless instance. They are a best-effort guard against abuse of the public demo, **not a global quota**.

### 5.3 `server/`: local backend for the simulator

- **Deepgram live** WebSocket streaming with interim transcripts.
- **MiniMax-M3** over the Anthropic-compatible SSE API, with `thinking: disabled` for latency, `AbortController` cancellation when a new line arrives, and an ordered conference queue so translations never come out of order.
- **`/ws/session` checks `Origin` and rate-limits**, and fails closed: when a provider key is missing, the routes return an error instead of a made-up transcript.

### 5.4 Why these providers

**Deepgram Nova-3** covers all five languages with one model, with live streaming for the simulator path and plain WAV upload for serverless.

**MiniMax-M3** streams a gloss plus two replies in about 2 s and handles Japanese well. For Japanese we added **3-stream hedging** (the first clean answer wins) and an `isCleanTargetText` filter, because early outputs sometimes mixed scripts or languages.

## 6. Measured latency

`scripts/lang-matrix.ts` generates partner speech with edge-tts, transcribes it with **real Deepgram**, then streams **real MiniMax** replies in both reply styles. The run on **Nov 26, 2026** passed **18 / 18 cases**. The times are for the MiniMax turn only, measured after the transcript.

| Language | Cases | Median first token | Median full reply |
| --- | --- | --- | --- |
| English | 5 | 1,090 ms | 1,923 ms |
| Spanish | 4 | 1,526 ms | 2,035 ms |
| Japanese | 5 | 1,051 ms | 2,371 ms |
| French / German | 2 / 2 | 992 / 981 ms | 1,457 / 1,438 ms |
| **All** | **18** | **1,063 ms** | **1,950 ms** |

The slowest case was a long Japanese utterance at **3,943 ms**, which is why Japanese gets the hedging described above. Every transcript, gloss and reply from this run is in [`docs/benchmarks/lang-matrix-2026-11-26.json`](docs/benchmarks/lang-matrix-2026-11-26.json), so the numbers can be checked line by line.

## 7. Safety and security architecture

These are enforced **in code**, not in prompts:
- **Keys:** provider keys never reach a client. The `.ehpk` bundle was scanned after building and contains only the public URL.
- **Your display:** only the owner's Telegram chat can push text onto the glasses. Viewer chats are write-only targets, reachable only through a signed link.
- **Outbound calls:** an SSRF allowlist permits only `api.deepgram.com`, `api.minimax.io` and `api.telegram.org`.
- **Logs and URLs:** no tokens in URLs or logs. Errors returned to clients never include stack traces.
- **Public demo switch:** the code-less demo runs behind one server-side switch. Turning it off brings back the access-code login for both the web and the G2 app.

On the model side, every suggestion is **a reply the wearer chooses to say**. Nothing is spoken for you, and the briefing prompts forbid inventing facts about the wearer.

## 8. Components

Parley is a thin layer that joins six parts. Each part does one job.

| Part | Role in Parley |
| --- | --- |
| **Even Realities G2** | The display and the microphone, driven with four inputs |
| **Even App + Even Hub SDK** | Runs the Parley WebView on the phone and bridges HUD and mic over BLE |
| **Vercel functions** | Hold the provider keys; authenticate, rate-limit and call the providers |
| **Deepgram Nova-3** | Turns the partner's speech into text in five languages |
| **MiniMax-M3** | Writes glosses, replies, translations, takeaways, Coach tips and briefings |
| **Telegram Bot API** | Delivers briefings and brings `/cue`, `/context` and `/phrase` back to the glasses |

The **official `evenhub-simulator`** is the seventh piece, used only for checks: it produced every HUD capture in section 2.

**How judges test it:** open the [demo page](https://parley-g2.vercel.app), or [download parley.ehpk](https://github.com/altaga/Parley/releases/latest/download/parley.ehpk) and install it on a G2 through the Even Hub beta-tester flow described at the top. Both use the same hosted backend, so no keys or access codes are needed.

## 9. Current capabilities

### Working now (verified)

- All four modes, the scenarios, the level test and the HUD flows in the official simulator, with real Deepgram and MiniMax.
- The public web demo: no sign-up, live coach streaming, the voice filter.
- The Telegram briefing to the owner's chat, and `/cue`, `/context`, `/phrase`, `/scenario`, `/level` sync.
- The server side of viewer chat linking: the link poll, signed-link rejection (`409`) and nonce validation (`400`), checked on production. The full tap-Start-receive flow with a fresh Telegram account is still being checked.
- The `.ehpk` build connects to the production backend with no access code and streams coach replies, checked in a desktop browser. **61 automated tests** pass.

### Known limitations

- **Not yet tested on physical G2 glasses or inside the Even App.** The `.ehpk` was verified in the official simulator and a desktop browser only.
- **The packaged `.ehpk` replies after the speaker pauses** (~1.2 s of silence), because it uses REST. The local server path streams interim transcripts word by word.
- **For about 2 seconds after a new partner line, the previous gloss can stay under it.** It is replaced when the new turn's gloss arrives.
- **The voiceprint filter runs in the web emulator.** On G2, speaker separation relies on echo matching and diarization.
- **Telegram read commands are owner-only by design.** Judges receive summaries in their own chat, but cannot push notes onto someone else's glasses.

### Roadmap

- Test on real G2 hardware.
- Streaming speech-to-text for the packaged build through a WebSocket-capable relay.
- Per-user Telegram read commands, once each user has their own paired glasses.
- Bring the voiceprint filter to the G2 mic path.

## 10. Hackathon disclosure

Built for **Heads Up: Even Realities Hackathon** (Nov 23–29, 2026). The first commit is from Nov 23.

**What existed before:** the official Even Hub starter (`@evenrealities/evenhub-cli`, `even-realities/evenhub-templates`); `@evenrealities/even_hub_sdk@^0.0.16` and `@evenrealities/pretext@^0.1.4`; the official Even Hub skill docs in `.agents/skills/`; and the third-party APIs (Deepgram, MiniMax, the Telegram Bot API).

**Built during the hackathon:** the product, its modes and HUD layouts; the Express/WebSocket backend and the Vercel functions; the Telegram read/write integration and viewer linking; the voice filter, the web emulator, the language test matrix and the 61 automated tests.

## 11. Code map

The glasses side lives in `app/`. These are the files that decide what the wearer sees:

| Path | What is there |
| --- | --- |
| `app/src/hud/layouts.ts` | All 576×288 HUD screens and their gesture maps |
| `app/src/g2/` | BLE queue, render scheduler, `pretext` fitting, protobuf events, PCM→WAV |
| `app/src/lib/restSession.ts` | VAD + REST transport used by the `.ehpk` |
| `app/src/domain/catalog.ts` | Modes, scenarios, CEFR levels, language pairs, the level test |

The services and the evidence live outside `app/`. Both backends share the provider modules, and the scripts produced the captures and the benchmark above:

| Path | What is there |
| --- | --- |
| `api/` | Vercel functions (auth, STT, coach, takeaways, Telegram) |
| `server/src/providers/` | Deepgram, MiniMax and Telegram clients shared by both backends |
| `web-emulator/` | The public demo page, including voice enrollment |
| `scripts/` | `e2e-simulator.mjs`, `verify-simulator.mjs`, `lang-matrix.ts` |

Contracts, invariants and the full evidence map for automated reviewers are in [AGENTS.md](AGENTS.md).

## References

1. EF Education First, *EF English Proficiency Index 2025* (released Nov 19, 2025): https://www.ef.edu/about-us/press/articles/2025/ef-english-proficiency-index-2025-launched/
2. *List of languages by total number of speakers* (Ethnologue figures): https://en.wikipedia.org/wiki/List_of_languages_by_total_number_of_speakers
3. Economist Intelligence Unit, *Competing across borders* (2012), coverage: https://hrreview.co.uk/hr-news/strategy-news/poor-communication-and-language-skills-of-employees-are-constraining-international-growth-prospects-of-companies/35677 · report PDF: https://www.ibs-b.hu/documents/278/Economist_Intelligence_Unit_-_Competing_across_borders_2012.pdf

Thank you for reading. We hope Parley gets you through your next conversation without looking down.
