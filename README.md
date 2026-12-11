# VoiceOps AI

A voice-first growth agent for founders and MSMEs, built on the **Gemini Live API**. Ask, in Hinglish, Hindi, English or Tamil, why your website isn't selling. The agent pulls the analytics, finds the root cause and turns the fix into tasks, alerts and store changes. It reads each change back before running it and sends risky ones to a human for approval.

> Prototype for **Build with Google Gemini** (YourStory × Google Cloud × Hack2skill), track **Voice-Driven Agentic Workflow Automation**. Team doomsters.

## The problem

A founder's analytics live across Google Analytics, Search Console and PageSpeed. Answering "traffic is up, so why are sales down?" takes an analyst, three dashboards and an afternoon. Turning the answer into action (filing a dev task, setting an alert, changing a budget) is another round of manual work, usually in English-only tools.

## What the prototype does

| Founder says | Agent does |
|---|---|
| "Meri website par traffic aa raha hai, lekin sales kyun nahi ho rahi?" | Chains GA4 traffic → checkout funnel → PageSpeed, answers with the root cause: Instagram traffic +112% but mobile shipping-step drop-off is 71%, a ₹99 fee appears late and checkout LCP is 5.8s |
| "Dev team ke liye task bana do… Friday tak. Nahi nahi, Monday tak." | Handles the correction mid-sentence, drafts the task, **reads it back**, saves only after "haan" |
| "500 se upar free shipping kar do" | Drafts the change. Policy says margin changes need approval, so it goes to the **Ops Manager** queue. When the manager approves on screen, the agent confirms by voice |
| "Poori site pe 50% discount laga do" | Refused by policy (over 40%); the agent suggests a compliant alternative |
| "Instagram ka budget pandrah… kuch" (noisy) | Logs an **unclear-input exception** and asks a clarifying question instead of guessing the amount |
| "Last wala undo kar do" | Reverts the last executed action |

## How it maps to the brief

| Requirement | Where |
|---|---|
| Native audio-to-audio, sub-second | Browser streams 16 kHz PCM straight to Gemini Live over WebSocket using a single-use **ephemeral token** (`/api/token`); 24 kHz audio is played back gaplessly |
| Interruptions and spoken corrections | `serverContent.interrupted` flushes playback instantly (barge-in); corrections → `cancel_action` + redraft |
| Vernacular / code-switched speech | System prompt mirrors the user's language mix; each transcript line is tagged Hindi / Hinglish / Tamil / Tanglish / English |
| Multi-step workflow, real backend action | Function calling across 11 tools: 4 data reads, 3 drafts, confirm / cancel / undo, unclear-input flag. Writes go to the workspace (tasks, monitors, store settings); a mocked system is allowed by the brief |
| Exceptions | Validation (bad owner, unknown campaign, non-numeric amount, title too long), duplicate-task detection, policy refusals, low-confidence speech |
| Human in the loop | Policy engine routes discounts over 10%, ad-budget changes over ₹5,000/day or 50%, and free-shipping changes to an approval queue |
| Transaction safety | Every write is draft → spoken read-back → explicit yes → `confirm_action`; undo for anything executed |
| Workflow visibility | Action log of every tool call with arguments, status and timing; approvals tab; workspace view |
| Visible latency | Per-turn latency (end of speech → first audio byte) on each reply, plus median in the header |
| Noise resilience | Browser noise suppression on the mic, plus an **"inject café noise"** slider that mixes noise into the stream sent to Gemini so robustness can be shown live |

## Architecture

```
Browser (Next.js)                                   Server (Next.js route handlers)
┌───────────────────────────────┐                 ┌──────────────────────────────┐
│ Mic → AudioWorklet (16k PCM)  │── POST ───────▶ │ /api/token  → authTokens.create│
│   (+ optional injected noise) │◀─ ephemeral ─── │   (GEMINI_API_KEY stays here)  │
│                               │                 │ /api/pagespeed → PSI v5 (live) │
│ GoogleGenAI.live.connect ─────┼── WebSocket ──▶ Gemini Live API (gemini-3.8-live)
│   audio ⇄, transcripts,       │                 └──────────────────────────────┘
│   toolCall → runTool()        │
│   → sendToolResponse          │
│ Policy engine + workspace     │  tasks · monitors · store settings · drafts · audit log
│ (localStorage)                │
└───────────────────────────────┘
```

Key files:

- `src/lib/useLiveAgent.ts`: Live session, audio, barge-in, transcripts, tool loop, latency, approval feedback
- `src/lib/tools.ts`: function declarations, policy engine, validation, duplicate detection
- `src/lib/workspace.ts`: the business system the agent writes to, with undo
- `src/lib/prompt.ts`: agent behaviour (language mirroring, read-back, exceptions)
- `src/lib/mockData.ts`: sample GA4 / Search Console / PageSpeed data for the demo store

## Run it

```bash
cp .env.example .env.local   # add GEMINI_API_KEY
npm install
npm run dev                  # http://localhost:3000, allow the microphone
npm run test:tools           # exercises every tool and policy path without a Live session
```

Deploy to Cloud Run:

```bash
gcloud run deploy voiceops-ai --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY,DEMO_PASSCODE=pick-one
```

It also deploys to Vercel as-is (set the same environment variables).

## Honest scope

- **Chandan & Co. is fictional.** Its GA4, Search Console and funnel numbers are sample data shaped like the real API responses. PageSpeed checks on real URLs call the live API (set `PAGESPEED_API_KEY`; the keyless quota is shared).
- OAuth to a founder's real GA4 / Search Console properties is the next step. The data functions in `mockData.ts` are the seam where the real API calls go.
- The workspace persists in the browser, not Firestore yet; the `Workspace` class is the adapter boundary.
- The rate limit on `/api/token` is per server instance. For a public link, set `DEMO_PASSCODE`.

## Impact and unit economics (pilot targets)

- Investigation time: one spoken question replaces pulling and reading 3–4 reports by hand (the Impact tab estimates 6 min per report and 4 min per filed action).
- Who it's for: D2C brands, MSMEs and agencies that have analytics but no analyst, most of whom think in Hindi or a regional language first.
- Model: SaaS subscription per connected site. Cost per conversation is dominated by Live API audio minutes, so short operator-style turns (enforced in the prompt) keep it low.
