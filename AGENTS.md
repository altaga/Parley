# Parley — Workspace Guide

Real-time *heads-up* communication copilot for **Even Realities G2** smart glasses, built on `@evenrealities/even_hub_sdk@^0.0.16`, `@evenrealities/pretext@^0.1.4`, Express, WebSocket streaming (`/ws/session`), and bidirectional **Telegram Bot** sync (`AI Assistants & Work` + `Best Telegram Integration`).

## Workspace Layout

- `app/` — Official Even Hub G2 WebView + HUD (`@evenrealities/even_hub_sdk@^0.0.16`, `@evenrealities/pretext@^0.1.4`)
  - `app/app.json` — Even Hub manifest (`com.parley.g2`, `min_sdk_version: "0.0.16"`, `g2-microphone`, `phone-microphone`)
  - `app/src/domain/catalog.ts` — 4 modes (`conversation`, `conference`, `presenter`, `bridge`/Coach translate+tips), 8 scenarios + `custom`, CEFR levels `A2–C1`, language pairs, and adaptive 10-question test
  - `app/src/g2/` — `G2BridgeClient` (serial BLE queue + timeout), `G2RenderScheduler` (140 ms `textContainerUpgrade` coalescing), `textFit.ts` (`@evenrealities/pretext`), protobuf normalizer (`normalizeEvenHubEvent`), PCM->WAV encoder, and background persistence
  - `app/src/hud/layouts.ts` — 576x288 monochrome layouts fully operable with `up`/`down`/`click`/`double_click`, including G2-triggered Telegram Read & Write actions
  - `app/src/appController.ts` & `app/src/ui/companion.ts` — unified state machine and DOM-only companion UI (zero `innerHTML`)
  - `app/src/devFeed.ts` — dev-only speech feeder for the official simulator (`?feed=<lang>&native=<lang>`)
- `server/` — Zero-Trust Express + WebSocket proxy backend (`PORT=8787`)
  - `server/src/config.ts` — Deepgram Nova-3 + MiniMax-M3 + Telegram Bot runtime configuration without exposing secrets
  - `server/src/providers/stt.ts` — Deepgram Nova-3 WebSocket streaming + WAV REST transcription (fails closed if key missing)
  - `server/src/providers/coach.ts` — MiniMax-M3 Anthropic-compatible SSE streaming (`thinking: disabled`), Japanese 3-stream hedging, `isCleanTargetText` filter, `AbortController` cancellation
  - `server/src/providers/telegram.ts` — Bidirectional Telegram Bot integration (`/cue`, `/context`, `/phrase`, `/scenario`, `/clearcues` inbound sync filtered strictly by `TELEGRAM_CHAT_ID`; outbound phrasebook/takeaways/bridge cards)
  - `server/src/ws/sessionServer.ts` — `/ws/session` orchestrator with `Origin` validation, rate limit, ordered conference queue, and immediate teardown
  - `server/src/lib/safeFetch.ts` & `server/src/middleware/` — SSRF allowlist, exact CORS + `Vary: Origin`, `Sec-Fetch-Site`, `RateLimit`, BOPLA allowlist, `REC-API-18` token-free telemetry
- `web-emulator/` + `api/` — Phone-friendly G2 Web Emulator (clearly labeled `EMULATOR`) + Vercel Serverless BFF functions reusing `server/src/`
- `scripts/` — `dev.mjs`, `verify-simulator.mjs`, `e2e-simulator.mjs`
- `.agents/skills/` — 13 official skills from `even-realities/everything-evenhub`

## Commands

- `npm run dev` — starts `server` (`:8787`) and `app` (`:5173`) with `/api`, `/health`, and `/ws` proxied
- `npm run sim` / `npm run sim:auto` — opens official `evenhub-simulator`
- `npm run sim:verify` — verifies all 8 HUD screens on a live official simulator
- `npm run e2e` — runs live E2E against official simulator (`devFeed` + real Deepgram/MiniMax backend)
- `npm run verify` — runs `typecheck`, `test`, and `build` across `app` and `server`
- `npm run pack` — builds and packages `app/out.ehpk`

## Engineering, G2 Hardware & No-Mocks Rules

1. **Product language:** Everything inside the product UI, G2 HUD, README, and comments is **English-only**.
2. **No production mocks:** Real Deepgram Nova-3, real MiniMax-M3, and real Telegram Bot API only. Missing credentials fail closed with `503` or clear status; never return fake transcripts, fake coach suggestions, or fake telemetry.
3. **Display & Containers:** 576 x 288 px monochrome 4-bit green; size text with `@evenrealities/pretext` (`27px` line height); 1–12 containers per page; max 8 `textObject`; max 4 `imageObject`; **exactly one** `isEventCapture: 1`.
4. **Lifecycle & Protobuf:** Call `createStartUpPageContainer` once; coalesce `textContainerUpgrade`; resolve `eventType ?? OsEventTypeList.CLICK_EVENT` inside each envelope checking `DOUBLE_CLICK_EVENT` before `CLICK_EVENT`.
5. **Simulator compatibility:** Every screen, scenario, 10Q test, and Telegram read/write flow must remain 100% reachable via `up`, `down`, `click`, `double_click`.
6. **Security:** Keep all secrets exclusively in `server/.env` or Vercel env vars; keep `UPSTREAM_ALLOWED_HOSTS` strictly scoped to `api.deepgram.com,api.minimax.io,api.telegram.org`.
