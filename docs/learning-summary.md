# Calm Coach — Learning summary

One document: what you built, how it works, observability & evals, and core concepts explained.

---

## Part 1 — Your goal and what you built

**Goal:** Learn how AI products are built and what a PM should observe (observability, evals), using a local prototype with **no cloud API costs**.

**What you have today:**


| Area              | What you built                                                                          |
| ----------------- | --------------------------------------------------------------------------------------- |
| **Product UI**    | Calm Coach: Chat, Goals, Belief Journal, Progress (+ hidden Observability & Golden set) |
| **Real AI**       | Local LLM via Ollama (`llama3.2:3b`), not hard-coded replies                            |
| **Observability** | Log every chat turn (input, output, latency, simple checks, 👍/👎)                      |
| **Evals**         | Golden set (CSV) + automated runner with PASS/FAIL                                      |
| **Persistence**   | Browser `localStorage` + static CSV file (no database yet)                              |


---

## Part 2 — Architecture (how it’s wired)

### High-level diagram

```
┌─────────────────────────────────────────────────────────────┐
│  YOUR BROWSER (localhost:3000)                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  React UI (page.tsx) + Tailwind styling              │   │
│  │  • Chat, Goals, Observability, Golden set            │   │
│  │  • localStorage: chat + traces + dev toggle          │   │
│  └──────────────────────┬──────────────────────────────┘   │
└─────────────────────────┼──────────────────────────────────┘
                          │ fetch POST /api/chat
                          │ fetch GET /evals/*.csv
                          ▼
┌─────────────────────────────────────────────────────────────┐
│  NEXT.JS (same project — npm run dev)                       │
│  • Serves the web app                                       │
│  • API route: src/app/api/chat/route.ts  ← “tiny backend”   │
└─────────────────────────┼──────────────────────────────────┘
                          │ HTTP to localhost:11434
                          ▼
┌─────────────────────────────────────────────────────────────┐
│  YOUR MAC — OLLAMA                                          │
│  • Ollama = runtime / “AI server”                           │
│  • llama3.2:3b = the model (weights you downloaded)           │
└─────────────────────────────────────────────────────────────┘
```

### Frontend


| Piece     | Technology                                                         |
| --------- | ------------------------------------------------------------------ |
| Framework | **Next.js 16** (App Router)                                        |
| UI        | **React 19** (`"use client"` in `page.tsx`)                        |
| Styling   | **Tailwind CSS** (utility classes like `rounded-lg`, `bg-sky-500`) |
| Language  | TypeScript                                                         |


- **Single main file:** `src/app/page.tsx` — layout, state, all views.
- **View switching:** React state (`activeView`), not separate URLs for each tab.
- **Shell:** `src/app/layout.tsx` (fonts, HTML wrapper).

### Backend (“almost no backend”)


| Piece                       | What it does                                                              |
| --------------------------- | ------------------------------------------------------------------------- |
| `src/app/api/chat/route.ts` | Receives `{ messages, model }`, forwards to Ollama, returns `{ content }` |


There is **no** separate server app, database, or auth. Most logic runs in the **browser**. The API route is a thin **proxy** — still “backend” because it runs on the server, not in the browser.

**Why a proxy instead of browser → Ollama directly?**

- UI only calls `/api/chat` (same app, same origin).
- Later you can swap Ollama for OpenAI **without rewriting the UI**.
- API keys (if you use cloud later) stay on the server, not in the browser.
- Matches how production AI apps are structured.

For your local-only setup, the main benefit is **learning the right shape**, not hiding Ollama from your laptop.

### How data is stored (persistence)

**Persistence** = data survives refresh or restart.


| Storage                               | What                                                | Survives refresh?       |
| ------------------------------------- | --------------------------------------------------- | ----------------------- |
| **React state**                       | Goals, current view, in-flight UI                   | No                      |
| **localStorage** (browser)            | Chat thread, observability traces, dev-tools toggle | Yes (this browser only) |
| **Static CSV** (`public/evals/*.csv`) | Golden set scenarios                                | Yes (file on disk)      |
| **Database**                          | —                                                   | Not used yet            |


**localStorage** = a small key-value store inside Chrome/Safari for `localhost:3000`. Not the cloud.

**Static CSV** = a spreadsheet file in `public/evals/` served as `/evals/your-file.csv`. The Golden set tab loads it with `fetch`.

### LLM connection (chat flow)

1. User sends message in Chat.
2. Browser builds: **system prompt** + **history** + **new user message** (`src/lib/coach.ts`).
3. `fetch("/api/chat", { model: "llama3.2:3b", messages })`.
4. Next.js route → Ollama `POST http://localhost:11434/api/chat`.
5. Response text → chat bubble + observability trace in localStorage.

**Golden set:** same API path, one `user_message` per row (no chat history), then rule-based PASS/FAIL.

### Key files


| File                        | Role                                      |
| --------------------------- | ----------------------------------------- |
| `src/app/page.tsx`          | Entire UI, observability, golden runner   |
| `src/app/api/chat/route.ts` | Ollama proxy                              |
| `src/lib/coach.ts`          | System prompt, model name, prompt version |
| `src/lib/golden-set.ts`     | Parse CSV, score scenarios                |
| `public/evals/*.csv`        | Your golden set                           |
| `evals/README.md`           | Notes on CSV columns                      |


### Run the stack

```bash
# Terminal 1: app
cd "/Users/maksyn/Downloads/Cursor Tutorial/ai-coach"
npm run dev

# Ollama: open the app (or ensure it's running)
# Browser: http://localhost:3000
# Dev tools: Ctrl+Shift+O or Option+Shift+O
```

Verify Ollama: `ollama --version` and `ollama list`.

---

## Part 3 — Concepts glossary

### Next.js

Framework on top of **React** for web apps: pages, dev server (`npm run dev`), and **API routes** (small backend in the same repo). Your app is a Next.js project.

### React

Library for building UI with components and state (`useState`, `useEffect`). The interactive parts of your app are React.

### Tailwind CSS

Styling with **utility classes** in JSX (e.g. `px-4 py-2 rounded-lg`) instead of writing large custom CSS files. Fast for prototypes.

### Ollama vs Llama model


|             | **Ollama**                                   | **Llama model (e.g. llama3.2:3b)**    |
| ----------- | -------------------------------------------- | ------------------------------------- |
| **What**    | App/service that **runs** models on your Mac | The **trained weights** (“the brain”) |
| **Analogy** | Spotify app                                  | A specific album                      |
| **You did** | Installed from ollama.com                    | `ollama pull llama3.2:3b`             |


You need **both**: Ollama running + model downloaded.

### Cloud AI (ChatGPT) vs your setup


|             | **ChatGPT / cloud API** | **Your app (Ollama)**  |
| ----------- | ----------------------- | ---------------------- |
| Runs on     | Provider’s servers      | Your Mac               |
| Cost        | Pay per use             | Free locally           |
| Privacy     | Data leaves device      | Stays on device        |
| Typical use | Production              | Learning / prototyping |


Production shape is the same: **UI → your API → model host**. You swapped the host to Ollama for learning.

### Observability

**“Can we see what the system did?”**

Per interaction you log: user text, assistant text, model, prompt version, latency, simple checks, human 👍/👎. Stored in localStorage; export as JSON from the Observability tab.

### Evals

**Tests for AI behavior** (not “does the button work?”).

- **Rule-based:** e.g. has “Next step:”, has `?`, must-include phrases.
- **Golden set:** fixed scenarios in CSV; run all after each prompt change; compare pass rate.

If every trace “fails,” the rubric is too strict — calibrate from real 👍 replies.

### Golden set

A table of test cases: `user_message` + expectations. Run repeatedly to measure regressions when you change the prompt or model. Your file lives in `public/evals/` (export from Excel as CSV).

**Excel tip:** European Excel often uses `;` not `,` — the app parser supports both. Column `user_message` is required.

### Your “good coach” contract (from traces you liked)

1. Brief **acknowledgment**
2. **Reframe / insight** (CBT, leadership-as-product, outcome vs permission)
3. **“Next step:”** — one question or one small action

Not necessarily “I hear you” phrasing — your empathy heuristic often disagreed with your 👍 ratings. Trust human feedback + golden-set rules over broken heuristics.

---

## Part 4 — Observability & evals workflow (PM)

### Observability tab (dev only)

- Toggle: **Ctrl+Shift+O** or **Option+Shift+O**
- Review: traces, latency, eval badges, filters (thumbs-down, eval flags)
- **Export JSON** for analysis; **Clear** to reset

### Golden set tab

1. Put CSV in `public/evals/` (point `GOLDEN_SET_CSV_URL` in `page.tsx` at your filename if needed).
2. **Run golden set** → PASS/FAIL per row.
3. Record baseline pass rate (e.g. 3/5).
4. Change **one thing** (prompt in `src/lib/coach.ts`) → re-run → compare.

### PM review order

1. Thumbs down
2. Golden set failures
3. Latency outliers
4. Prompt version / model label on each trace

---

## Part 5 — What’s not in the app yet

- Database (SQLite/Postgres)
- User accounts / auth
- Cloud LLM (OpenAI, etc.)
- Streaming tokens
- LLM-as-judge evals
- Real URL routes per section
- Split `page.tsx` into many components

---

## Part 6 — One-page cheat sheet


| Question                    | Answer                                       |
| --------------------------- | -------------------------------------------- |
| What is the frontend?       | React + Tailwind in Next.js (`page.tsx`)     |
| What is the backend?        | One route: `/api/chat` → Ollama              |
| Where is data stored?       | localStorage + CSV file; goals not persisted |
| How does AI work?           | Ollama on Mac runs `llama3.2:3b`             |
| How to test systematically? | Golden set CSV + Run golden set              |
| How to observe behavior?    | Observability tab + export JSON              |
| How to start?               | Ollama + `npm run dev` + localhost:3000      |


---

*Last updated for the ai-coach prototype (local Ollama, observability v1, golden set runner).*