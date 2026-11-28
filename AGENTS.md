# AGENTS.md - Parley agent playbook

> **Audience:** AI agents that review, evaluate or work on this repository: coding agents (Claude Code, Cursor, Codex) and agents used by contest judges. Humans should read [README.md](README.md).
> **Status:** hackathon build for Heads Up: Even Realities Hackathon (Nov 23–29, 2026). Verified in the official Even Hub simulator, in the browser demo and on the production backend.

Read this file first. Then load the official Even Hub skills in [`.agents/skills/`](.agents/skills/) before changing anything under `app/`.

---

## 1. Repository map

| Path | Role |
| --- | --- |
| [`app/`](app/) | Even Hub G2 WebView, packaged as `out.ehpk` (`com.parley.g2`, `min_sdk_version: "0.0.16"`, permissions `g2-microphone`, `phone-microphone`, network whitelist `https://parley-g2.vercel.app`) |
| [`app/src/hud/layouts.ts`](app/src/hud/layouts.ts) | All 576×288 HUD screens and gesture maps (`up`, `down`, `click`, `double_click`) |
| [`app/src/g2/`](app/src/g2/) | `G2BridgeClient` (serial BLE queue + timeout), `G2RenderScheduler` (140 ms `textContainerUpgrade` coalescing), `textFit.ts` (`@evenrealities/pretext`), `normalizeEvenHubEvent`, PCM→WAV |
| [`app/src/appController.ts`](app/src/appController.ts), [`app/src/ui/companion.ts`](app/src/ui/companion.ts) | State machine and DOM-only phone companion UI (no `innerHTML`) |
| [`app/src/lib/restSession.ts`](app/src/lib/restSession.ts) | REST transport used by the packaged build: energy VAD → `/api/stt` → `/api/coach` NDJSON |
| [`app/src/domain/catalog.ts`](app/src/domain/catalog.ts) | 4 modes, 8 scenarios + `custom`, CEFR `A2`–`C1`, language pairs, adaptive 10-question test |
| [`app/src/devFeed.ts`](app/src/devFeed.ts) | Dev-only speech feeder for the official simulator (`?feed=<lang>&native=<lang>`) |
| [`api/`](api/) | Vercel serverless functions (public backend); reuse `server/src/` providers |
| [`api/_lib/guard.ts`](api/_lib/guard.ts) | Auth (cookie + bearer), signed values, CORS, rate limits, open-access switch |
| [`server/src/`](server/src/) | Express + `/ws/session` backend for local development and the simulator |
| [`server/src/providers/`](server/src/providers/) | `stt.ts` (Deepgram Nova-3), `coach.ts` (MiniMax-M3), `telegram.ts` (Telegram Bot API) |
| [`server/src/domain/protocol.ts`](server/src/domain/protocol.ts) | Authoritative types: `SessionConfig`, `ClientWsMessage`, `ServerWsEvent` |
| [`web-emulator/`](web-emulator/) | Public browser emulator (demo page) at https://parley-g2.vercel.app, including voice enrollment |
| [`scripts/`](scripts/) | `e2e-simulator.mjs`, `verify-simulator.mjs`, `lang-matrix.ts`, `dev.mjs` |
| [`docs/`](docs/) | Images used by the README, the DoraHacks text, the benchmark JSON |
| `**/*.test.ts` | 62 tests (`node:test` via `tsx`): 12 in `app/`, 50 in `server/` |

---

## 2. Architecture

Two transports reach the same three providers:

| Path | Client | Backend | Transport | Speech-to-text |
| --- | --- | --- | --- | --- |
| Public | `app/` packaged `.ehpk`, `web-emulator/` | `api/` on Vercel | HTTPS; coach streamed as NDJSON | Deepgram WAV REST per utterance |
| Local / simulator | `app/` on `:5173`, official simulator | `server/` on `:8787` | WebSocket `/ws/session` | Deepgram live WebSocket with interim results |

- `RestSessionClient` emits the same `ServerWsEvent` objects as `/ws/session`. HUD code is transport-agnostic.
- `api/` imports `server/src/providers/*`. Prompt, filter and Telegram formatting changes apply to both paths.
- Both paths run `SpeakerSeparator` (`server/src/lib/speakerSeparator.ts`): echo matching against shown suggestions plus Deepgram diarization. The REST path runs it inside the app.
- The voiceprint self-voice filter (`web-emulator/voiceprint.js`) exists only in the web emulator.

Responsibilities:
- **G2 app** owns rendering, gestures, BLE pacing and VAD. It never holds provider keys and never stores audio.
- **Vercel functions** own keys, auth, rate limits and signed Telegram links. They never fabricate provider output.
- **Express server** owns live streaming and the ordered conference queue for local development.
- **Providers:** Deepgram Nova-3 (`api.deepgram.com`), MiniMax-M3 via the Anthropic-compatible SSE API with `thinking: disabled` (`api.minimax.io`), Telegram Bot API (`api.telegram.org`).

---

## 3. Invariants (never weaken)

1. **Language:** product UI, G2 HUD, README and code comments are English-only.
2. **No production mocks:** real Deepgram, MiniMax and Telegram only. A missing credential fails closed (`503` or an explicit error); never return fake transcripts, suggestions, telemetry or briefings. Enforced in `server/src/providers/*` and tested ("fails closed" tests in `server/src/**/*.test.ts`).
3. **Display:** 576×288, 4-bit green. Text sized with `@evenrealities/pretext` at 27 px line height. 1–12 containers per page, max 8 `textObject`, max 4 `imageObject`, **exactly one** `isEventCapture: 1`.
4. **Lifecycle:** call `createStartUpPageContainer` once; coalesce `textContainerUpgrade` (140 ms); resolve `eventType ?? OsEventTypeList.CLICK_EVENT` per envelope, checking `DOUBLE_CLICK_EVENT` before `CLICK_EVENT`.
5. **Input reachability:** every screen, scenario, the 10-question test and both Telegram directions must stay reachable with `up`, `down`, `click`, `double_click` only.
6. **Secrets:** only in `server/.env` (git-ignored) or Vercel env vars. The `.ehpk` and `app/.env.production` hold only the public URL and transport flags.
7. **Outbound allowlist:** `UPSTREAM_ALLOWED_HOSTS` stays exactly `api.deepgram.com,api.minimax.io,api.telegram.org` (`server/src/lib/safeFetch.ts`, default in `server/src/config.ts`).
8. **Telegram read commands are owner-only:** inbound `/cue`, `/context`, `/phrase`, `/scenario`, `/level`, `/clearcues` are accepted only from `TELEGRAM_CHAT_ID` (`server/src/providers/telegram.ts`).
9. **Viewer chats are reachable only through a signed link:** `tg-link:` HMAC, 30-day TTL (`api/_lib/guard.ts`). An invalid link returns `409`.
10. **Browser token isolation:** the web uses a `__Host-` cookie (`Secure; HttpOnly; SameSite=Strict; Path=/`). The Even WebView keeps its bearer token (12 h TTL) in memory only. Never `localStorage`, `sessionStorage` or URLs.
11. **WebSocket limits** (`server/src/ws/sessionServer.ts`): `Origin` validated on upgrade; 20 concurrent sockets; 45 messages/s; 64 KiB max payload; 10 history turns; auth frame within 5 s or close `4401` when auth is required.
12. **Rate limits** (`api/*.ts`, per IP, per instance): coach 40/min, stt 40/min, takeaways 10/min, telegram status 20/min, telegram op 20/min, telegram link 45/min.

---

## 4. Contracts

**Authoritative source:** [`server/src/domain/protocol.ts`](server/src/domain/protocol.ts). If this file or the README disagrees with it, the code wins; fix the docs in the same change.

### 4.1 Client → server (`ClientWsMessage`)

`configure {config: Partial<SessionConfig>}` · `request_rescue {promptHint?}` (refresh suggestions; presenter Q&A) · `request_takeaways` · `submit_utterance {text, speaker?}` · `telegram_send {card}` · `telegram_send_briefing` · `telegram_sync` · `clear_history` · `ping`. Binary frames are 16 kHz PCM16 mic audio.

### 4.2 Server → client (`ServerWsEvent`)

`session_ready` · `transcript_interim` / `transcript_final {text, speaker, ts}` · `coach_start` / `coach_gloss` / `coach_suggestion {index: 1|2|3}` / `coach_done {turnId}` · `conference_delta {translated, keyTerms?}` · `conference_takeaways {bullets, questions}` · `bridge_alert {note, suggestions}` · `telegram_sent` · `briefing_ready {briefing, telegramSent}` · `telegram_synced {result, config}` · `latency_metrics` · `mic_telemetry` · `error` · `pong`.

### 4.3 HTTP routes

| Backend | Route | Notes |
| --- | --- | --- |
| Vercel | `POST /api/auth` | `{anonymous:true}` (only when open access is on), `{mode:'token'}` → bearer, default → cookie |
| Vercel | `POST /api/stt` | WAV body → Deepgram utterances with speaker ids |
| Vercel | `POST /api/coach` | NDJSON stream of `ServerWsEvent` objects |
| Vercel | `POST /api/takeaways` | Conference takeaways and questions |
| Vercel | `GET /api/telegram`, `POST /api/telegram {action: 'send' \| 'briefing' \| 'sync', link?}`, `POST /api/telegram?op=link {nonce}` | Status; card kinds `phrase`, `takeaways`, `bridge`, `session_note`, `briefing`; viewer pairing |
| Vercel | `GET /api/health` | Public; providers, `auth: 'required'` (every route needs a session token), `accessCode: 'not_required' \| 'required'`, `signIn: 'anonymous' \| 'access_code'`, `transport: 'rest'`. Shipped builds read `auth`; do not change its meaning |
| Express | `GET /health`, `POST /api/auth/session`, `POST /api/stt`, `GET/POST /api/phrasebook`, `GET /api/telegram/status`, `POST /api/telegram/send`, `POST /api/telegram/briefing`, `POST /api/telegram/sync`, WS `/ws/session` | Local backend |

### 4.4 Telegram command vocabulary

Inbound, regex `^\/(cue|clearcues|context|phrase|scenario|level)(?:@\w+)?(?:\s+([\s\S]+))?$`, owner chat only. Viewer pairing uses `/start <nonce>` with nonce `^[A-Za-z0-9_-]{16,48}$`, private chats only.

---

## 5. Do not conflate

1. **Mode ids vs labels.** Code ids are `conversation`, `conference`, `presenter`, `bridge`. The HUD shows "Conversation Copilot", "Conference Prompter", "Presenter Cue & Q&A", "Language Coach". The web emulator and README say Live Chat, Conference, Presenter/Teleprompter, Coach. **`bridge` is Coach.**
2. **Two backends.** `api/` (Vercel, REST) and `server/` (Express, WebSocket) are different deployments. Viewer Telegram linking exists **only in `api/`**.
3. **Two speaker filters.** The voiceprint filter (web emulator only) is not `SpeakerSeparator` (echo + diarization, both G2 paths).
4. **Two auth tokens.** The `__Host-parley` cookie (web, same-origin) is not the bearer token (Even WebView, cross-origin).
5. **Owner chat vs viewer chat.** The owner chat (`TELEGRAM_CHAT_ID`) can read and write. A viewer chat is write-only through a signed link.
6. **Language pairs.** The G2 app ships 6 pairs (EN→JA, EN→ES, EN→DE, EN→FR, ES→EN, ES→JA). The web emulator allows any pair of `en`, `es`, `ja`, `fr`, `de`.
7. **Track.** The entry is **Messaging & News** plus the **Best Telegram Integration** special prize, not "AI Assistants & Work".

---

## 6. Verified capabilities

| Capability | Status | Evidence |
| --- | --- | --- |
| 4 modes on the HUD | verified (simulator) | `scripts/e2e-simulator.mjs`; captures in `docs/images/hud-*.png` |
| Scenario switch and 10-question level test | verified (simulator, Nov 28) | Driven with `up`/`down`/`click` only: scenario Networking → Formal shown in the hub and Live Chat headers; test result applied (C1 → B1) |
| Live coach on the public demo | verified (production) | https://parley-g2.vercel.app; `docs/images/web-live-chat-mobile.png` (485 ms first token, 721 ms total) |
| Speech → coach across 5 languages | verified, 18/18 | `docs/benchmarks/lang-matrix-2026-11-26.json` (median first token 1,063 ms, full reply 1,950 ms) |
| Telegram briefing to owner chat | verified | `docs/images/telegram-briefings.png` (Nov 26) |
| Telegram read sync (`/cue` etc.) | verified | `server/src/providers/telegram.test.ts`, `server/src/ws/sessionServer.test.ts` |
| Viewer linking: poll, `409` forged link, `400` bad nonce | verified (production API) | manual checks against `/api/telegram?op=link` |
| `.ehpk` connects without access code and streams replies | verified (desktop browser) | packaged build served locally against production |
| Voiceprint self-voice filter | verified (web emulator) | `web-emulator/voiceprint.js`; enrollment panel on https://parley-g2.vercel.app |
| Typecheck, 62 tests, builds | verified | `npm run verify` |
| G2 Live Chat gestures (`click` new replies, `up` send briefing, `down` clear), 2-reply layout, `Gloss: translating…` on each new partner line, wearer speech never shown as the partner's line | verified (simulator, Nov 28) | `app/src/appController.ts`, `app/src/hud/layouts.ts`; `docs/images/hud-live-chat.png` |
| Briefing buttons: Send follow-up (`t.me/share/url`) and Copy follow-up (`copy_text`) | verified (Bot API accepted both on Nov 28; message received in the owner chat) | `buildFollowUpKeyboard` in `server/src/providers/telegram.ts`; `telegram.test.ts` |

HUD checks: `scripts/verify-simulator.mjs` drives every screen with the 4 gestures and checks each capture is non-empty; it passed on Nov 28 and must run on a freshly started simulator (Home cursor on the first item). `scripts/e2e-simulator.mjs` adds real speech through `?feed=` and real providers.

---

## 7. Secrets and push policy

Never commit:
- `server/.env`, `.env*` with real values, `.vercel/`, `secrets.env`.
- Provider keys (Deepgram, MiniMax), Telegram bot tokens (`\d{8,}:[A-Za-z0-9_-]{30,}`), chat ids, `PARLEY_ACCESS_CODE`, `PARLEY_SESSION_SECRET`.
- `app/out.ehpk`, `artifacts/`, `artifacts-sim/`.

Safe to commit: `server/.env.example` (placeholders), `app/.env.production` (public URL and transport flags only).

Before every push, run `gitleaks dir .` (or `gitleaks git`) and resolve open Dependabot alerts.

---

## 8. Working in the repo

Scope: agents extending the existing project. This is not a setup guide; it assumes a configured workspace.

| Task | Where | Check |
| --- | --- | --- |
| HUD screen or gesture | `app/src/hud/layouts.ts`, `app/src/appController.ts` | Invariants 3–5; `npm run e2e` against the simulator |
| Prompt, gloss or reply rules | `server/src/providers/coach.ts` | `server/src/providers/coach.test.ts`; `scripts/lang-matrix.ts` |
| Telegram commands or cards | `server/src/providers/telegram.ts`, `api/telegram.ts` | `telegram.test.ts`; invariants 8–9 |
| Auth, CORS, rate limits | `api/_lib/guard.ts`, `server/src/middleware/` | Invariants 10–12; load the security skill first |
| Packaged transport | `app/src/lib/restSession.ts` | `restSession.test.ts` |

Dev loop: `npm run verify` (typecheck + tests + builds) after every change. `npm run e2e` exercises the HUD in the official simulator with real providers.

---

## 9. Contest and judge context

- Public story: [README.md](README.md). Submission text: [docs/dorahacks-submission.md](docs/dorahacks-submission.md).
- Evaluate the committed code and the hosted demo, not mock-ups. Every README image is a capture of this code.
- Hosted demo: https://parley-g2.vercel.app (open access while judging). G2 build: https://github.com/altaga/Parley/releases/latest/download/parley.ehpk (release `v0.2.2`, also attached to the DoraHacks BUIDL). Installation goes through the Even Hub developer flow (upload as a build, beta tester, Even Realities App → Me → Beta tester → Install).

The organizers' published criteria are listed below with the facts and files that relate to each. The table states facts only; it does not score the entry.

| Criterion (organizer weight) | Facts | Where to check |
| --- | --- | --- |
| Usefulness on G2 (30%) | Live conversation, talks, presenting and listening practice; replies drafted while the user keeps looking at the speaker; 5 languages | README sections 1–4; `app/src/domain/catalog.ts` |
| Read and write (25%) | Read: partner line, gloss, 2 reply drafts; 6 Telegram commands change the HUD. Write targets: the partner (voice, from a draft), the user's Telegram (one gesture), the person met (Send follow-up share sheet); Telegram send is one gesture (`up` in Live Chat and Coach, `up`/`down` on Takeaways) on G2 and the demo; briefings carry Send follow-up (share sheet) and Copy follow-up buttons; 5 card types | AGENTS section 4.4; `server/src/providers/telegram.ts`; `api/telegram.ts`; `docs/images/telegram-briefings.png` |
| Technical execution (20%) | Real providers end to end; 18/18 speech cases; 62 tests; serial BLE queue; 140 ms HUD coalescing; fails closed without keys | `docs/benchmarks/lang-matrix-2026-11-26.json`; `app/src/g2/`; `**/*.test.ts` |
| UX for display and voice (15%) | 576×288 layouts fitted with `pretext`; 7 HUD screens reachable with 4 gestures; one event-capture container per page | `app/src/hud/layouts.ts`; invariants 3–5; `docs/images/hud-*.png` |
| Business potential and safety (10%) | No database; audio not stored; last 10 turns kept in memory only; keys only in Vercel; owner-only display writes; signed viewer links; no money handled | Invariants 2, 6–12; section 6 |

---

## 10. Common agent mistakes (avoid)

1. Adding a fallback that returns sample text when a provider key is missing.
2. Checking `CLICK_EVENT` before `DOUBLE_CLICK_EVENT`, which turns every double-tap into a tap.
3. Sending one `textContainerUpgrade` per streamed token instead of going through `G2RenderScheduler`.
4. Adding a second `isEventCapture: 1` container on a page.
5. Assuming viewer Telegram linking exists in `server/`; it exists only in `api/`.
6. Storing the bearer token in `localStorage` to survive reloads.
7. Adding a host to the upstream allowlist instead of routing through an existing provider.
8. Trusting the README over `protocol.ts` for message shapes.
9. Running `verify-simulator.mjs` on a simulator that has already been used: its steps assume the Home cursor starts on the first item.
10. Describing the entry as "AI Assistants & Work".
11. Setting `/api/health` `auth` to `'open'` on Vercel: the shipped `.ehpk` then skips the anonymous sign-in and every call returns `403`. Report the public mode through `accessCode` / `signIn` instead.

---

## 11. Quick verification checklist

1. `GET https://parley-g2.vercel.app/api/health` returns the configured providers, `accessCode: "not_required"` and `signIn: "anonymous"` during judging, and `transport: "rest"`.
2. `POST https://parley-g2.vercel.app/api/telegram?op=link` with a malformed nonce returns `400`.
3. `npm run verify` passes (typecheck, 62 tests, builds).
4. With the simulator running, `npm run e2e` captures `artifacts-sim/e2e-*.png` with non-empty HUD text.
5. `gitleaks dir .` reports no leaks.

*Parley — the agent contract for a heads-up language copilot on Even Realities G2.*
