<p align="center"><img src="assets/parley-logo.png" alt="Parley logo" width="112" height="112" /></p>

# Parley — Heads-Up Language Copilot for Even Realities G2

Real-time *heads-up* communication and conference copilot for **Even Realities G2** smart glasses, built fresh for **Heads Up: Even Realities Hackathon** (Nov 23–29, 2026) targeting **AI Assistants & Work** and the **Best Telegram Integration** bounty.

Designed for people who already have a foundation in another language and want to hold natural face-to-face conversations or follow technical conferences **without looking down at a phone or breaking eye contact**.

## Key Capabilities

- **Four Purpose-Built G2 Modes (100% reachable via `up`, `down`, `click`, `double_click`):**
  1. **`Conversation` (Live Copilot):** Context-aware gloss tailored to your level plus 3 natural, ready-to-glance reply options (save any phrase to your Phrasebook or push to Telegram with one tap).
  2. **`Conference` (Quiet Prompter):** Ordered real-time sentence-by-sentence translation while you watch slides, plus instant toggle to **Takeaways & Q&A** (and one-tap push to Telegram).
  3. **`Presenter` (Stage Cue & Q&A Bridge):** Concise talk bullets synced directly from Telegram (`/cue`) or companion UI, plus live audience-question bridge phrasing on demand.
  4. **`Coach` (Translate + Tips):** Classroom-style listen mode — translates what people say into your language and explains rare words, idioms, or jargon.
- **8 Conversational Scenarios + Custom Context:** Casual/Social, Networking, Technical/Engineering, Executive/Formal, Academic Q&A, Everyday/Travel, Nuanced Debate, Empathic/Cultural, plus free-form event context.
- **Adaptive Level Calibration (`A2` → `C1`):** Interactive 10-question diagnostic directly inside the G2 HUD (`EN`, `JA`, `ES`) plus manual level override and optional Japanese phonetic readings.
- **Bidirectional Telegram Integration (Read + Write):**
  - **Write from G2 / Emulator:** Push saved phrases, Coach translation cards, or Conference Takeaways + Q&A summaries directly to your Telegram chat for post-event review.
  - **Read into G2:** Send `/cue <bullet>`, `/context <event info>`, `/phrase <text>`, `/scenario <id>`, or `/clearcues` from Telegram and pull them onto the G2 glasses with one tap (`Sync from Telegram`).
- **Real Streaming Architecture (`/ws/session` + Zero-Trust Proxy):**
  - **STT:** Real **Deepgram Nova-3** WebSocket streaming (`16 kHz` `s16le` mono PCM, no audio stored on disk).
  - **LLM:** **MiniMax-M3** via Anthropic-compatible SSE (`thinking: disabled`) with language-purity filtering (`isCleanTargetText`), Japanese 3-stream hedging, and `AbortController` cancellation.
  - **G2 HUD Engine:** `@evenrealities/pretext` pixel line fitting (`27 px` line height, `576×288` 4-bit green display), `140 ms` coalesced `textContainerUpgrade`, and serialized BLE queue.

## Quickstart (Official Even Hub Simulator)

1. **Install dependencies:**
   ```powershell
   npm run install:all
   ```

2. **Configure server credentials (`server/.env`):**
   ```powershell
   Copy-Item server\.env.example server\.env
   ```
   Set `DEEPGRAM_API_KEY`, `MINIMAX_API_KEY` (and optionally `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` for Telegram Read/Write sync). Parley fails closed if required keys are missing—no synthetic or mocked responses are served at runtime.

3. **Start backend (`:8787`) and G2 app (`:5173`):**
   ```powershell
   npm run dev
   ```

4. **Launch the official Even Realities G2 simulator:**
   ```powershell
   npm run sim
   ```
   Automated HUD check (`:9898`): `npm run sim:auto` in one terminal and `npm run sim:verify` in another.

5. **Run typecheck, unit tests, and production builds:**
   ```powershell
   npm run verify
   ```

6. **Package for Even Hub (`.ehpk` + `24×24` store icon):**
   ```powershell
   npm run pack
   ```
   Generates `app/out.ehpk`. When registering a new app on Even Hub, pass `app/icon.png` (`24×24` monochrome pixel icon) to `evenhub create`:
   ```powershell
   npx evenhub create out.ehpk --name "Parley" --tagline "Heads-up language copilot for Even G2" --icon icon.png
   ```

## Hackathon Starter Disclosure

- Bootstrapped using the official `@evenrealities/evenhub-cli` / `even-realities/evenhub-templates/minimal` SDK baseline (`@evenrealities/even_hub_sdk@^0.0.16`, `@evenrealities/pretext@^0.1.4`) and official skill documentation (`.agents/skills/`).
- All Parley product architecture, G2 HUD multi-screen layouts, Zero-Trust WebSocket/BFF server, MiniMax-M3 language-purity hedging, Telegram bidirectional sync, Web Emulator, and automated verification suite were built fresh during the Nov 23–29, 2026 hackathon period.
