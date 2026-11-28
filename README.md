<p align="center"><img src="assets/parley-logo.png" alt="Parley logo" width="140" height="140" /></p>

# Parley: speak a language you only half know, with your eyes up

> [!IMPORTANT]
> **Judges: everything below can be tested in a browser in one minute, with no glasses, no sign-up and no access code.**
> Live demo: **https://parley-g2.vercel.app** · G2 build: `out.ehpk` (attached to the DoraHacks BUIDL) · Track: **Messaging & News**, plus the **Best Telegram Integration** prize.

**Parley turns Even Realities G2 into a quiet language copilot.** While someone talks to you, the glasses show what they said, a short gloss in your language and **two replies you can say out loud right now**, matched to your level. When the conversation ends, **one tap sends an AI briefing to your Telegram**: who you met, their role and company, what was agreed and a follow-up draft. Telegram also works the other way: your talk notes and event context arrive on the glasses from the bot.

**Try it:** [Live web demo](https://parley-g2.vercel.app) · [Voice-filter lab](https://parley-g2.vercel.app/test) · [Telegram bot @parleyg2bot](https://t.me/parleyg2bot) · [DoraHacks text](docs/dorahacks-submission.md)

---

## 1. Thirty seconds

People who *partly* speak a language freeze in real conversations. The words exist somewhere in their head, but not in the two seconds they have to answer. The usual fixes all **break eye contact**: a translator app, a phone held between two people, or a pause to type. At a conference it is worse: you lose the talk while you look things up, and the names and promises you heard are gone by evening.

```
partner speaks ─► G2 mic ─► Deepgram Nova-3 ─► MiniMax-M3 ─► G2 HUD: their line + gloss + 2 replies you can say
                                                     └────► end of session ─► AI briefing ─► your Telegram chat
Telegram /cue /context /phrase ─► Parley ─► talk notes and event context on the glasses
```

**The one-minute test.** After reading this, the sentence to repeat is:
*"Parley shows what the other person said and two things I can say back, on my glasses, and sends me the summary on Telegram."*
The wrong sentence is *"Parley is a subtitle app"*. Subtitles only tell you what you heard; **Parley gives you the next thing to say.**

## 2. Demo: what is actually running

Every image below is a **real capture** of this repository's code, not a mock-up:
- The HUD frames come from the **official `evenhub-simulator`** (`/api/screenshot/glasses`), fed with real Japanese speech and answered by the **real Deepgram + MiniMax backend**. They are shown on black because G2 lights only the green pixels.
- The phone capture is the live Vercel demo answering a sample line.

<table>
<tr>
<td align="center" width="50%"><img src="docs/images/hud-live-chat.png" alt="Live Chat HUD: the partner's Japanese line, an English gloss and two speakable replies with romaji" width="420"/><br/><sub><b>Live Chat.</b> The partner says <i>"It's an en-musubi charm, 800 yen"</i>. The glasses show the gloss and 2 replies with romaji. The MiniMax turn took 3.2 s.</sub></td>
<td align="center" width="50%"><img src="docs/images/hud-conference.png" alt="Conference HUD: Japanese talk translated sentence by sentence into English, with a key-term line" width="420"/><br/><sub><b>Conference.</b> A Japanese talk translated sentence by sentence, in order, with key terms pulled out.</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/images/hud-conference-takeaways.png" alt="Conference takeaways HUD: two bullet takeaways and a question to ask the speaker" width="420"/><br/><sub><b>Takeaways &amp; Q&amp;A.</b> One tap turns the talk into takeaways plus a question to ask, in the speaker's language. Up/down sends them to Telegram.</sub></td>
<td align="center"><img src="docs/images/hud-teleprompter.png" alt="Presenter HUD: current and next cue, plus an audience question with two suggested answers in Japanese" width="420"/><br/><sub><b>Presenter.</b> Your cue now and next. When the audience asks a question, two answers appear in their language.</sub></td>
</tr>
<tr>
<td align="center"><img src="docs/images/hud-coach.png" alt="Coach HUD: translation plus two tips explaining en-musubi and omamori" width="420"/><br/><sub><b>Coach.</b> A translation plus 2 short tips on the words worth learning (縁結び, お守り).</sub></td>
<td align="center"><img src="docs/images/hud-hub.png" alt="Hub HUD: four modes, scenario, level and the 10-question level test" width="420"/><br/><sub><b>Hub.</b> 4 modes, the scenario, your level, and a 10-question level test. All of it is driven with up / down / tap / double-tap.</sub></td>
</tr>
</table>

<p align="center"><img src="docs/images/web-live-chat-mobile.png" alt="Parley web emulator on a phone answering a Spanish networking line in 721 ms" width="320"/><br/><sub><b>Live web demo on a phone.</b> Sofía (product director at EdgeLabs) asks how Parley connects to G2. The emulated HUD shows her line in English and two Spanish replies. First token 485 ms, full reply 721 ms, measured on production.</sub></p>

## 3. Why this matters

- **Speaking is the weak skill.** Across the 123 countries in the *EF English Proficiency Index 2025* (2.2 million test takers), speaking is the **weakest skill in more than half of them** [[1]](#references). People understand more than they can say, and that is exactly the gap Parley fills.
- **The audience is huge.** Ethnologue's data puts English at roughly **1.1 billion second-language speakers**, about three of every four English speakers [[2]](#references). The same half-fluent situation repeats for Spanish, Japanese, German and French.
- **It costs money.** In an Economist Intelligence Unit survey of ~570 senior executives, about **half** said communication problems had **obstructed a major international deal**, causing financial loss [[3]](#references).

Phone translators answer the question *"what did they say?"*. In a live conversation the hard question is *"what do I say back, right now, without looking away?"*. **A heads-up display is the only place where that answer does not break eye contact**, and that is why Parley is built for G2.

## 4. Features

### 4.1 Four modes, built for a glance

| Mode (HUD name) | The moment | What the glasses show | Inputs |
| --- | --- | --- | --- |
| **Live Chat** (Conversation Copilot) | Face-to-face talk | The partner's line, a gloss in your language, **2 replies you can say out loud** at your CEFR level (A2–C1). Words or full-phrase style. | Up/down pick · tap save / refresh / TG · double-tap hub |
| **Conference** (Conference Prompter) | Listening to a talk | Sentence-by-sentence translation **in order**, key terms, then **Takeaways & Q&A** on demand. | Tap takeaways · up/down scroll or send to Telegram |
| **Presenter** (Presenter Cue & Q&A) | You are presenting | Current and next cue as a reading head. Speed control. **Audience questions get 2 answers** in their language. | Up/down cue · tap Q&A · double-tap up/down speed |
| **Coach** (Language Coach) | Listening to learn | A translation plus **2 short tips** on idioms, jargon and rare words. | Tap refresh · up send to TG · down clear |

- **Scenarios:** 8 registers (Casual, Networking, Technical, Formal, Academic, Everyday/Travel, Debate, Empathic) plus a free-text event context.
- **Calibration:** a **10-question adaptive level test** that runs on the glasses.
- **Languages:** English, Spanish, Japanese (with an optional kana/romaji reading aid), German and French.
  - The web demo lets you pick any input → output pair.
  - The G2 app ships six pairs: EN→JA, EN→ES, EN→DE, EN→FR, ES→EN and ES→JA.

### 4.2 Telegram, read **and** write

Telegram is not a share button here. It is the **companion channel** for the glasses, in both directions.

| Direction | What happens | Who can use it |
| --- | --- | --- |
| **Write: G2 → Telegram** | **Session briefing:** an AI summary with people, roles, companies, dates, action items, key terms and a follow-up draft. Also saved phrases, conference takeaways and Coach cards. | Anyone. A viewer links **their own chat** with one tap on **Start** in @parleyg2bot. |
| **Read: Telegram → G2** | `/cue` adds talk notes to the teleprompter. `/context` sets the event context, `/phrase` adds phrases, `/scenario` and `/level` change settings, `/clearcues` clears notes. **Sync** pulls them onto the glasses. | **Only the owner's chat** (`TELEGRAM_CHAT_ID`), so strangers cannot write onto your display. |

<p align="center"><img src="docs/images/telegram-briefings.png" alt="Two Parley briefings in Telegram: a Conference summary with people and key terms, and a Coach summary with action items" width="480"/><br/><sub><b>Real briefings from @parleyg2bot</b>, sent on Nov 26 from two short test sessions (Japanese → English). Each has a summary, the people with their companies and roles, action items as checkboxes, and key terms.</sub></p>

**How a judge receives a summary:**
1. Tap **Summary → TG** in the demo. Telegram opens `t.me/parleyg2bot?start=<one-time nonce>`.
2. Press **Start**. The server finds that `/start <nonce>` in a **private** chat and returns a **server-signed chat link** (HMAC, 30 days).
3. The briefing goes to that chat. Later summaries go straight there.

A forged or tampered chat link gets `409` and the app asks you to relink. The bot can never be pointed at a chat that did not press Start.

### 4.3 Your own voice stays out of the way

Parley should not "help" you with your own words. The web emulator enrolls your voice from one sentence, then drops it on the way in:
- **Level-normalized spectral print:** phone gain and volume do not change it.
- **Pitch gate:** ±18 % around your enrolled pitch.
- **0.8 s windows:** when you and your partner speak in the same chunk, **only your part is removed**.

The [voice-filter lab](https://parley-g2.vercel.app/test) shows the similarity and pitch scores for you and for a friend side by side.

<p align="center"><img src="docs/images/web-voice-lab.png" alt="Voice-filter lab page with enrollment, live filter threshold and score table" width="640"/><br/><sub>The voice-filter lab: enroll, then watch your voice get filtered and a friend's pass.</sub></p>

## 5. System architecture

<p align="center"><img src="docs/images/architecture.png" alt="Architecture: G2 and Even App WebView or browser emulator, Vercel BFF and local Express server, then Deepgram, MiniMax and Telegram" width="900"/></p>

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

There are two paths to the same providers. **The packaged `.ehpk` and the public demo** talk to the **Vercel functions in `api/`** over HTTPS. **Local development and the official simulator** use the **Express + WebSocket server in `server/`**, which streams interim transcripts. The Vercel functions **reuse `server/src/` providers**, so prompts, filters and Telegram formatting are the same code in both paths.

### 5.1 `app/`: the G2 app

| Owns | Never does |
| --- | --- |
| HUD layouts for 576×288, sized with `@evenrealities/pretext` (27 px lines). One event-capture container per page. | Holds an API key. The `.ehpk` only knows the public URL `https://parley-g2.vercel.app`. |
| A serialized BLE call queue with timeouts. `textContainerUpgrade` coalesced every 140 ms. | Sends a new HUD frame per token. That would flood BLE. |
| Gesture handling that checks `DOUBLE_CLICK_EVENT` before `CLICK_EVENT` inside each protobuf envelope. | Requires a touch screen. Every screen, the level test and both Telegram directions work with **up / down / tap / double-tap**. |
| An energy VAD in the packaged build: RMS ≥ 400 starts an utterance; 1.2 s of silence or 9 s of speech ends it. The utterance goes out as WAV to `/api/stt`, then `/api/coach` streams NDJSON back. | Stores audio. |

**Why REST in the `.ehpk`:** Vercel functions cannot hold WebSockets. Instead of hosting another server, the app emits the **same event stream** (`coach_gloss`, `coach_suggestion`, …) from REST calls. The HUD code does not know which transport it is on.

### 5.2 `api/`: Vercel serverless BFF

| Owns | Never does |
| --- | --- |
| `/api/auth`, `/api/stt`, `/api/coach` (streamed), `/api/takeaways`, `/api/telegram`, `/api/health`. | Exposes provider keys. They live only in Vercel env vars. |
| Auth. On the web: a `__Host-` cookie (`Secure; HttpOnly; SameSite=Strict`). In the Even WebView: an **in-memory bearer token** (12 h). | Puts a token in `localStorage` or in a URL. |
| Per-IP rate limits on every route (for example coach 40/min, takeaways 10/min, link 45/min). | Fakes a reply. If a provider fails, the call fails. |
| Signed Telegram chat links (`tg-link:` HMAC). | Lets a viewer run the owner-only read commands. |

### 5.3 `server/`: local backend for the simulator

- Deepgram **live** WebSocket streaming with interim transcripts.
- MiniMax-M3 over the Anthropic-compatible SSE API, with `thinking: disabled` for latency, `AbortController` cancellation when a new line arrives, and an ordered conference queue so translations never come out of order.
- `/ws/session` checks `Origin` and rate-limits. It **fails closed**: with no `DEEPGRAM_API_KEY` or `MINIMAX_API_KEY`, the routes return an error instead of a made-up transcript.

### 5.4 Why these providers

- **Deepgram Nova-3:** one model covers all five languages, with live streaming for the simulator path and plain WAV upload for serverless.
- **MiniMax-M3:** fast enough to stream a gloss plus two replies in about 2 s (see below), and good in Japanese. For Japanese we added **3-stream hedging** (the first clean answer wins) and an `isCleanTargetText` filter, because early outputs sometimes mixed scripts or languages.

## 6. Measured latency

From `scripts/lang-matrix.ts`, run on **Nov 26, 2026**:
- The script generates partner speech with edge-tts, transcribes it with **real Deepgram**, then streams **real MiniMax** replies in both styles.
- **18 / 18 cases passed.** The raw results, including every transcript, gloss and reply, are in [`docs/benchmarks/lang-matrix-2026-11-26.json`](docs/benchmarks/lang-matrix-2026-11-26.json).
- The times below are for the MiniMax turn only, measured after the transcript. Speech-to-text time is not included.

| Language | Cases | Median first token | Median full reply | Slowest full reply |
| --- | --- | --- | --- | --- |
| English | 5 | 1,090 ms | 1,923 ms | 2,119 ms |
| Spanish | 4 | 1,526 ms | 2,035 ms | 2,071 ms |
| Japanese | 5 | 1,051 ms | 2,371 ms | 3,943 ms |
| French | 2 | 992 ms | 1,457 ms | 1,457 ms |
| German | 2 | 981 ms | 1,438 ms | 1,438 ms |
| **All** | **18** | **1,063 ms** | **1,950 ms** | |

## 7. Safety and security architecture

These are enforced **in code**, not in prompts:
- **Keys:** provider keys never reach a client. The `.ehpk` bundle was scanned after building and contains only the public URL.
- **Your display:** only the owner's Telegram chat can push text onto the glasses. Viewer chats are write-only targets, reachable only through a signed link.
- **Outbound calls:** an SSRF allowlist permits only `api.deepgram.com`, `api.minimax.io` and `api.telegram.org`.
- **Logs and URLs:** no tokens in URLs or logs. Errors returned to clients never include stack traces.
- **Public demo switch:** the code-less demo runs behind one switch, `PARLEY_G2_OPEN`. Removing it brings back the access-code login for both the web and the G2 app.

On the model side, every suggestion is **a reply the wearer chooses to say**. Nothing is spoken for you, and the briefing prompts forbid inventing facts about the wearer.

## 8. Run it yourself (about 10 minutes)

**You need:** Node.js 22, a Deepgram key, a MiniMax key and, for Telegram, a bot token from @BotFather. An Even Realities G2 is optional: the official simulator and the web emulator cover every screen.

1. Install dependencies:
   ```powershell
   npm run install:all
   ```
2. Copy the example env file:
   ```powershell
   Copy-Item server\.env.example server\.env
   ```
   Set `DEEPGRAM_API_KEY` and `MINIMAX_API_KEY`. For Telegram, also set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. Without real keys Parley returns errors; it never fakes a reply.
3. Start the backend (`:8787`) and the G2 app (`:5173`):
   ```powershell
   npm run dev
   ```
4. Open the official simulator:
   ```powershell
   npm run sim
   ```
   For a live end-to-end run, start the simulator with `npm --prefix app run simulate:feed` (it feeds sample Japanese speech), then run `npm run e2e`. It captures the HUD screenshots used above.
5. Typecheck, the 61 tests and the production builds:
   ```powershell
   npm run verify
   ```
6. Package the G2 app:
   ```powershell
   npm run pack
   ```
   This writes `app/out.ehpk`. It reads `app/.env.production`, which holds only the public backend URL and the transport mode.

**Deploy the demo:** run `vercel --prod` with `DEEPGRAM_API_KEY`, `MINIMAX_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `PARLEY_ACCESS_CODE` and `PARLEY_SESSION_SECRET` set. Add `PARLEY_G2_OPEN=1` for the code-less public demo.

## 9. Current capabilities

**Working now (verified):**
- All four modes, the scenarios, the level test and the HUD flows in the official simulator, with real Deepgram and MiniMax.
- The public web demo: no sign-up, live coach streaming, the voice filter.
- The Telegram briefing to the owner's chat, and `/cue`, `/context`, `/phrase`, `/scenario`, `/level` sync.
- The server side of viewer chat linking: the link poll, signed-link rejection (`409`) and nonce validation (`400`) were checked on production. The full tap-Start-receive flow with a fresh Telegram account is still being checked.
- The `.ehpk` build: it connects to the production backend with no access code and streams coach replies. Checked in a desktop browser.

**Known limitations, stated honestly:**
- **Not yet tested on physical G2 glasses or inside the Even App.** The `.ehpk` was verified in the official simulator and a desktop browser only.
- **The packaged `.ehpk` replies after the speaker pauses** (~1.2 s of silence), because it uses REST on Vercel. The local server path streams interim transcripts word by word.
- **For about 2 seconds after a new partner line, the previous gloss can stay under it.** It is replaced when the new turn's gloss arrives.
- **The voice filter runs in the web emulator.** On G2, the server separates speakers by echo matching against the replies it just showed.
- **Telegram read commands are owner-only by design.** Judges receive summaries in their own chat, but cannot push notes onto someone else's glasses.
- **Rate limits are kept in memory per serverless instance:** a best-effort guard, not a global quota.

**Roadmap:**
- Test on real G2 hardware.
- Streaming STT for the packaged build through a WebSocket-capable relay.
- Per-user Telegram read commands, once each user has their own paired glasses.
- Bring the voice filter to the G2 mic path.

## 10. Hackathon disclosure

Built for **Heads Up: Even Realities Hackathon** (Nov 23–29, 2026). The first commit is from Nov 23.

**What existed before:**
- The official Even Hub starter (`@evenrealities/evenhub-cli`, `even-realities/evenhub-templates`).
- `@evenrealities/even_hub_sdk@^0.0.16` and `@evenrealities/pretext@^0.1.4`.
- The official Even Hub skill docs in `.agents/skills/`.
- The third-party APIs: Deepgram, MiniMax and the Telegram Bot API.

**Built during the hackathon:**
- The product, its modes and the HUD layouts.
- The Express/WebSocket backend and the Vercel functions.
- The Telegram read/write integration and the viewer linking.
- The voice filter, the web emulator, the language test matrix and the 61 automated tests.

## 11. Code map

| Path | What is there |
| --- | --- |
| `app/src/hud/layouts.ts` | All 576×288 HUD screens and their gesture maps |
| `app/src/g2/` | BLE queue, render scheduler, `pretext` fitting, protobuf event normalizer, PCM→WAV |
| `app/src/lib/restSession.ts` | VAD + REST transport used by the `.ehpk` |
| `app/src/domain/catalog.ts` | Modes, scenarios, CEFR levels, language pairs, the 10-question test |
| `api/` | Vercel functions (auth, STT, coach, takeaways, Telegram) |
| `server/src/providers/` | Deepgram, MiniMax and Telegram clients shared by both backends |
| `web-emulator/` | The public demo and the voice-filter lab |
| `scripts/` | `e2e-simulator.mjs`, `verify-simulator.mjs`, `lang-matrix.ts` |

## References

1. EF Education First, *EF English Proficiency Index 2025* (released Nov 19, 2025): https://www.ef.edu/about-us/press/articles/2025/ef-english-proficiency-index-2025-launched/
2. *List of languages by total number of speakers* (Ethnologue figures): https://en.wikipedia.org/wiki/List_of_languages_by_total_number_of_speakers
3. Economist Intelligence Unit, *Competing across borders* (2012), coverage: https://hrreview.co.uk/hr-news/strategy-news/poor-communication-and-language-skills-of-employees-are-constraining-international-growth-prospects-of-companies/35677 · report PDF: https://www.ibs-b.hu/documents/278/Economist_Intelligence_Unit_-_Competing_across_borders_2012.pdf

Thank you for reading. We hope Parley gets you through your next conversation without looking down.
