<p align="center"><img src="assets/parley-logo.png" alt="Parley logo" width="112" height="112" /></p>

# Parley — Heads-Up Language Copilot for Even Realities G2

Parley helps you hold a real conversation, or follow a talk, in a language you only half speak. It does this **without looking down at your phone**. Your G2 glasses show what the other person just said and two replies you can say out loud. When you are done, your **Telegram** gets a clean summary: who you met, their role and company, what was agreed, and the follow-ups.

Built for **Heads Up: Even Realities Hackathon** (Nov 23–29, 2026).

- **Track:** Messaging & News (Telegram)
- **Special prize:** Best Telegram Integration

## Try it in one minute (no glasses, no code)

| What | Where |
| --- | --- |
| **Live demo** (phone or desktop browser, G2 HUD emulator) | **https://parley-g2.vercel.app** |
| **G2 app build** (`.ehpk`, connects to the same backend) | `app/out.ehpk` in the DoraHacks submission, or build it with `npm run pack` |
| **Voice-filter lab** (compare your voice vs. a friend's) | https://parley-g2.vercel.app/test |

1. Open the demo. It starts straight away; no sign-up and no access code.
2. Pick **Live Chat** and tap one of the sample partner lines, or press the mic and talk.
3. The 576×288 HUD shows the partner's line, a short gloss in your language, and two replies you can say out loud.
4. Tap **Summary → TG**. Telegram opens **@parleyg2bot**; press **Start** once. Your session summary arrives in **your own chat**. Later summaries go straight there.

Everything on the HUD can be driven with the four G2 inputs: **up**, **down**, **tap** and **double-tap**. The emulator has buttons for them, and the keyboard works too.

## What it does

### Four modes, built for a glance

| Mode | The moment | What the glasses show |
| --- | --- | --- |
| **Live Chat** | Face-to-face talk in another language | The partner's line, a gloss in your language, and **2 replies you can say out loud**, matched to your level (A2–C1) and the scenario. Tap refreshes them, up sends a summary, down clears. |
| **Conference** | Sitting through a talk | The speaker's lines translated sentence by sentence, in order, then **Takeaways & Q&A** on demand. |
| **Teleprompter** | You are presenting | Your notes as a smooth reading head, with speed on double-tap up/down. Notes can come from Telegram (`/cue`). |
| **Coach** | Listening to learn | Translates what people say and explains idioms, jargon and rare words in **2 short tips**. |

- **Scenarios:** 8 conversation scenarios (Networking, Technical, Executive, Travel, and more), plus free-text event context.
- **Calibration:** a 10-question level test on the glasses.
- **Languages:** English, Spanish, Japanese (with an optional kana reading aid), German and French.

### Telegram: read and write

- **Write (G2 → Telegram):**
  - **Session briefing:** an AI summary that pulls out people, roles, companies, dates, action items, key terms and a follow-up draft.
  - **Other cards:** saved phrases, Conference takeaways and Coach cards.
  - **Where it goes:** to the viewer's own chat, linked with one tap on **Start** (deep link plus a server-signed chat link), or to the owner's chat.
- **Read (Telegram → G2):** the owner sends `/cue`, `/context`, `/phrase`, `/scenario`, `/level` or `/clearcues` to the bot. **Sync** pulls them onto the glasses: talk notes, event context, phrases and settings.
  - Inbound commands are accepted **only** from the owner's `TELEGRAM_CHAT_ID`, so strangers cannot push text onto your display.

### Your own voice stays out of the way

When you speak, Parley should not "help" you with your own words. The emulator learns your voice from one enrollment sentence and then ignores your voice. It compares two things:
- **A level-normalized spectral print:** volume and phone gain do not change it.
- **Your pitch.**

It works on ~0.8 s windows, so when you and your partner talk in the same chunk, **only your part is dropped**. The `/test` page shows the scores for you and for a friend side by side.

## How it works

```
G2 glasses ──BLE──> Even App WebView (app/, Even Hub SDK)
   ▲  HUD                │  mic PCM 16 kHz
   │                     ▼
   │          Vercel BFF (api/)  ── Deepgram Nova-3 (speech-to-text)
   └───────── streamed replies ── MiniMax-M3 (gloss, replies, summaries)
                         └─────── Telegram Bot API (briefings, /cue sync, viewer link)
```

- **`app/`: the G2 app.** Built on `@evenrealities/even_hub_sdk` and `@evenrealities/pretext`.
  - HUD layouts for the 576×288 4-bit display, with `pretext` line fitting and coalesced `textContainerUpgrade`.
  - A serialized BLE call queue and gesture handling (double-tap is checked before tap).
  - The packaged build cuts speech with a voice-activity detector, transcribes each utterance, and streams the coach reply as NDJSON.
- **`api/`: Vercel serverless functions.** They reuse `server/src/` providers. **All API keys live only here, in Vercel env vars. The `.ehpk` and the web page contain no keys.**
- **`server/`: Express + WebSocket backend** for local development and the official simulator.
  - Deepgram live streaming with interim transcripts.
  - Fails closed: when a provider key is missing, the call returns an error and nothing is faked.
- **`web-emulator/`: the browser emulator** behind the live demo. It is labeled as an emulator and uses the same backend.

### Security choices

- **Keys:** provider keys never reach a client. The `.ehpk` and the web page only know the public URL.
- **Telegram links:** a viewer's chat link is a server-signed capability that only works for the chat that pressed Start. The bot cannot be pointed at an arbitrary chat.
- **Public demo switch:** the demo runs code-less behind one switch, `PARLEY_G2_OPEN`. Turning it off brings back the access-code login (a signed `__Host-` cookie on the web, an in-memory bearer token in the G2 app).
- **Limits and safety:** per-IP rate limits on every function, an SSRF allowlist (`api.deepgram.com`, `api.minimax.io`, `api.telegram.org`), and no tokens in URLs or logs.

## Run it yourself

1. Install dependencies:
   ```powershell
   npm run install:all
   ```
2. Add your keys to `server/.env`. Without real keys Parley returns errors; it never fakes a transcript or a reply.
   ```powershell
   Copy-Item server\.env.example server\.env
   ```
   Set `DEEPGRAM_API_KEY` and `MINIMAX_API_KEY`. For Telegram, also set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
3. Start the backend (`:8787`) and the G2 app (`:5173`):
   ```powershell
   npm run dev
   ```
4. Open the official Even Hub simulator:
   ```powershell
   npm run sim
   ```
   For an automated check of every HUD screen, run `npm run sim:auto`, then `npm run sim:verify` in another terminal.
5. Run typecheck, tests and production builds:
   ```powershell
   npm run verify
   ```
6. Package the G2 app:
   ```powershell
   npm run pack
   ```
   This writes `app/out.ehpk`. The packaged build reads `app/.env.production`, which holds the public backend URL and the transport mode, never secrets.

Deploying the web demo and API to Vercel takes `vercel --prod` with these env vars:
- `DEEPGRAM_API_KEY`, `MINIMAX_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
- `PARLEY_ACCESS_CODE`, `PARLEY_SESSION_SECRET`
- `PARLEY_G2_OPEN=1` for the code-less public demo

## Known limitations

- **Packaged `.ehpk` responds after you pause.** It talks to Vercel over REST, so a reply appears after the speaker pauses (~1.2 s), not word by word. The local server path (`npm run dev`) streams interim transcripts.
- **Telegram read commands are owner-only.** Judges receive summaries in their own chat, but `/cue`, `/context` and the other read commands only work from the owner's chat, by design.
- **The voice filter lives in the web emulator.** On G2, the server separates speakers using echo matching against the replies it just showed, plus diarization.

## Hackathon starter disclosure

**What existed before Nov 23:**
- The official `@evenrealities/evenhub-cli` / `even-realities/evenhub-templates` minimal starter.
- The SDK packages: `@evenrealities/even_hub_sdk@^0.0.16`, `@evenrealities/pretext@^0.1.4`.
- The official Even Hub skill docs in `.agents/skills/`.
- Third-party APIs: Deepgram, MiniMax, Telegram Bot API.

**Built during the hackathon (Nov 23–29, 2026):**
- The product and the G2 HUD layouts and modes.
- The backend and the Vercel functions.
- The Telegram read/write integration and the viewer linking.
- The voice filter, the web emulator, and the test suite.
