# DoraHacks submission — copy/paste text

## Name
Parley

## Tagline
Your G2 shows what they said and two replies to say out loud, then sends the summary to your Telegram.

## Tracks
- Main track: **Messaging & News** (Telegram)
- Special prize: **Best Telegram Integration**

## Links
- Live demo, no sign-up: https://parley-g2.vercel.app
- Repository: https://github.com/altaga/Parley
- G2 build: `out.ehpk` (attached)

## Description

**Problem.** Talking to someone in a language you only half speak means one of three things: freezing, mumbling, or staring at a translator on your phone. Each of them breaks eye contact and the flow of the conversation. Conferences are worse: you lose the thread of a talk while you look things up. Afterwards, the names, companies and promises you heard are gone.

**Who it's for.** People who already know some of a language and need to use it for real:
- founders and engineers at international events;
- expats and travelers;
- anyone presenting or networking in their second or third language.

**How it works.** Parley turns G2 into a quiet copilot.
- **Live Chat:** you hear your partner, and the glasses show a short gloss in your language plus **two replies you can say out loud**, matched to your level (A2–C1) and the setting (networking, technical, executive, travel…). Tap to refresh, up to summarize, down to clear.
- **Conference:** sentence-by-sentence translation of a talk, then takeaways and questions to ask.
- **Teleprompter:** your talk notes as a smooth reading head. You can send them from Telegram with `/cue`.
- **Coach:** translates what people say and explains idioms and jargon in two short tips.

**Read and write with Telegram.**
- **Write:** one tap sends an AI session briefing to *your own* Telegram chat. It lists who you met, their role and company, dates, action items, key terms and a follow-up draft. Linking takes one tap on Start in @parleyg2bot.
- **Read:** send `/cue`, `/context`, `/phrase`, `/scenario` or `/level` to the bot, and Parley pulls it onto the glasses. Talk notes and event context arrive without opening the phone. Inbound commands are accepted only from the owner's chat.

**Tech.**
- **App:** an Even Hub SDK WebView with HUD layouts fitted to 576×288 using `pretext`, fully usable with up, down, tap and double-tap.
- **Speech and AI:** Deepgram Nova-3 transcribes and MiniMax-M3 streams the replies and summaries.
- **Keys:** all keys stay server-side in Vercel functions; the `.ehpk` ships none.
- **Voice filter:** a self-voice filter (level-normalized voiceprint plus pitch) drops your own speech, so Parley only coaches you on what your partner says.
- **Quality:** 61 automated tests.

**Business potential and safety.**
- **Market:** language learners, international teams and event-goers. A natural fit for subscriptions.
- **Privacy:** no audio is stored; the summary goes only to the chat the user links.
- **Safety by design:** every AI suggestion is a reply *you* choose to say, and the prompts forbid inventing facts about the wearer.

## Feature requests (optional, max 5)

1. **Even Hub SDK: open an external link or deep link.** We need a supported call to open a link like `t.me/<bot>?start=…` in the Telegram app or the system browser. Inside the WebView we rely on `window.open`, whose behavior is undocumented.
2. **Even Hub: document the WebView origin of packaged `.ehpk` builds.** Backends could then use exact-origin CORS. Without it we had to allow any origin and protect the API with bearer tokens instead.
3. **Even Hub SDK: secure storage for a session token.** Keychain or Keystore access from the WebView would keep users signed in across launches. Without it we keep tokens in memory only, so the user re-authenticates on every launch.
4. **G2 microphones: a "wearer is speaking" signal.** It could come from the mic array or bone conduction. That would make separating your voice from your partner's reliable, instead of estimating it from audio.
5. **Telegram Bot API: a filtered or per-chat `getUpdates`.** Today the update offset is global, so deep-link pairing and command sync read from the same queue. A filtered fetch, or webhooks that work without server state, would make linking users from serverless backends simple.
