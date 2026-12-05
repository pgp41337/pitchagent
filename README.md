# Portfolio Pitch Agent (web app)

A working multi-agent web app. A seller types a **company name**, and:

1. the **Research Agent** runs a loop: each turn the LLM chooses its next action
   (web search, read a page in full, or stop) based on what the last one
   returned, until it has enough evidence or hits a hard cap;
2. it writes a **cited brief**: every claim carries the numbers of the sources
   it came from, and a code check removes any claim without one;
3. the **Fit Agent** runs a second loop: it can't see the catalogue, so it
   **retrieves** product cards one engineering problem at a time, then proposes
   2-4 fits that each point at a claim in the brief;
4. **code checks** (not the model) block any product that isn't an exact
   catalogue name, wasn't retrieved, has no supporting claim, or the customer
   already uses;
5. for each product the agent **advises pitch or hold back**, with a one-line reason
   from the evidence (it never guesses deal size or buying likelihood). Held-back
   products start unticked and one product is marked **lead with this**;
6. the seller approves the fit (**Gate 1**). Any time they go against the agent's
   advice, it's logged as an override;
7. the app suggests 2-3 **personas**, the seller **picks one**, and the email is
   drafted for that person from only their approved products. The seller approves
   it at **Gate 2**;
8. a separate **Slides** step builds a 5-slide outline for the first meeting with
   that persona;
9. the package (email, slides, full audit log) is ready to copy and download.
   Code checks every draft for unapproved products.

Every agent decision is streamed to the screen as it happens ("Agents at work",
and "What the agents did" at Gate 1), so the audience can see the loop.

Built with **Next.js**, deploys to **Vercel**. LLM: **Groq** (free). Search: **Tavily** (free).

> **The thesis (say this in your demo):** agents research and propose; the human
> decides what is pitched and what is sent. That shift in decision rights, plus
> the grounding gate, is the "ontological reversal" the course is about.

---

## What's inside

```
app/
  page.tsx              the seller's screen (inputs -> agents -> Gate 1 -> persona + email (Gate 2) -> slides -> package)
  components.tsx        agent timeline, citations, claim editors
  layout.tsx, globals.css
  api/
    research/route.ts   Research Agent (streams each step)
    fit/route.ts        Fit Agent + code checks (streams each step)
    content/route.ts    personas / email / slides (one part per call) + product check
    status/route.ts     which API keys are configured (never returns them)
lib/
  agents/research.ts    the research loop, citation check, fallbacks
  agents/fit.ts         the retrieval loop, grounding/evidence/expansion checks
  agents/content.ts     personas, email, slides: one generation each + template fallback
  catalogue.ts          REAL product cards, BM25 retrieval, grounding check
  demo/world.ts         DEMO MODE: two fictional companies + simulated web pages
  llm.ts                Groq client with retry + model fallback
  tavily.ts             web search + page fetch
  prompts.ts            the agent prompts, version 2 (log these in your appendix)
  config.ts             company settings + agent budgets (step caps, time limit)
  stream.ts, types.ts
```

## Demo mode (use it when APIs fail, or as your safe first demo)

Switch **Live web → Demo · simulated** on the first screen. You get two
**fictional** companies with a small simulated web (every URL is on a `.example`
domain, and the screen shows a SIMULATED DATA badge):

- **Voltara Motors**: EV maker, new prospect. Planted lead: a battery
  thermal-runaway job post that only turns up once the agent searches for jobs.
- **Nexacore Semiconductor**: AI-chip company, expansion mode (already uses
  VCS + PrimeTime). Planted lead: a 3D-stacked-die thermal job post.

Two drivers:
- **LLM decides**: the real agent loop and the real LLM, only the search tool
  points at the simulated pages. If Groq fails mid-run, it switches to the script
  and says so on screen.
- **Scripted · no API calls**: a pre-planned run that needs no keys at all.
  Use this if Groq is rate-limited during the presentation.

Be honest about which one you're showing: the trace labels every step
"LLM decided", "scripted" or "code".

## When things fail

| Failure | What happens |
|---|---|
| Groq rate limit (429) | waits the suggested time, retries, then tries the next model in `GROQ_FALLBACK_MODELS` |
| Groq down mid-research (live) | falls back to the fixed 2-search pipeline, labelled on screen |
| Groq down at Fit (live) | code-only matching by retrieval, every fit marked **low** confidence |
| Groq down at personas / email / slides | template version from the approved fits, with a warning |
| Groq unavailable (demo) | scripted driver takes over from the step it reached |
| Tavily missing/out of quota | no web evidence; the brief is marked **evidence thin**, never padded from model memory |
| Slow APIs | hard step caps + a 35 s agent time budget (Vercel limit is 60 s) |
| Everything down on demo day | **Load saved run** (first screen): replay a run you downloaded earlier |

**Before your presentation:** do 3-4 real live runs, download each one
(**Download run + audit log**), and keep the files. If the APIs fail live,
load one and walk through it. It's a real recorded run, and the app shows a
REPLAY badge.

---

## Part A — Run it on your computer first

**You need:** Node.js 18+ ( https://nodejs.org — install the LTS version ).

1. Open a terminal **in this folder** (where `package.json` is).
2. Install:
   ```bash
   npm install
   ```
3. Get your two **free** API keys:
   - **Groq** (the AI): https://console.groq.com/keys → create a key.
   - **Tavily** (web search): https://tavily.com → sign up → copy the key.
4. Make your local env file:
   ```bash
   cp .env.local.example .env.local
   ```
   Open `.env.local` and paste your keys next to `GROQ_API_KEY=` and `TAVILY_API_KEY=`.
5. Start it:
   ```bash
   npm run dev
   ```
   Open http://localhost:3000 and do a run (try a real automotive company, then a
   real chip company — the bundles differ).

> On Windows, use the same commands in PowerShell. If `npm` isn't found, reopen
> the terminal after installing Node.

---

## Part B — Put it on GitHub

1. Create a free account at https://github.com and a **new empty repository**
   (no README — this folder already has one). Name it `portfolio-pitch-agent`.
2. In your terminal, in this folder:
   ```bash
   git init
   git add .
   git commit -m "Portfolio Pitch Agent"
   git branch -M main
   git remote add origin https://github.com/<your-username>/portfolio-pitch-agent.git
   git push -u origin main
   ```
   (Replace `<your-username>`.) Your keys are safe — `.gitignore` keeps
   `.env.local` out of the repo. **Never commit your keys.**

---

## Part C — Deploy on Vercel

1. Go to https://vercel.com and **sign in with GitHub** (free Hobby plan).
2. Click **Add New… → Project**, pick your `portfolio-pitch-agent` repo, **Import**.
3. Before deploying, open **Environment Variables** and add the same keys:
   - `GROQ_API_KEY` = your Groq key
   - `TAVILY_API_KEY` = your Tavily key
   - (optional) `GROQ_MODEL` = `llama-3.3-70b-versatile`
4. Click **Deploy**. In ~1 minute you get a live URL like
   `https://portfolio-pitch-agent.vercel.app`. That's your demo link.

> If you add keys *after* deploying, go to **Deployments → ⋯ → Redeploy** so they
> take effect.

---

## Demo script (12 min)

1. **0:00–2:00** The problem: after an acquisition, sellers must pitch a catalogue
   they don't know; cross-sell is where merger value leaks.
2. **2:00–3:00** Architecture + the decision-rights idea (agents propose, human decides).
3. **3:00–6:30** Live run 1: a real automotive company, new-prospect. Show the cited
   brief → remove a low-confidence product at Gate 1 → the email + slides at Gate 2.
4. **6:30–8:30** Live run 2: a real chip company, expansion mode. The bundle shifts
   to products they don't already use. **High point.**
5. **8:30–10:30** Evaluation across ~10 companies + ROI.
6. **10:30–12:00** Limitations, governance (grounding gate, 2 gates, no auto-send),
   next steps (the scheduled follow-up agent is designed, future work).

---

## How it stays honest (for the integrity section)

- Every claim in the brief cites the sources it came from; a **code** check
  removes uncited claims. No source → the brief says "evidence thin".
- The Fit Agent only sees products it retrieved, and a **code** grounding gate
  allows only exact catalogue names. The model cannot invent a product.
- Each fit's evidence is the **brief claim it pointed to, copied by code**, with
  that claim's citations, not text the model wrote.
- Low-confidence fits start unticked; seller edits and approvals are logged.
- Nothing sends; the app only prepares a draft for the human.
- Demo-mode data is fictional and labelled SIMULATED everywhere.

## Retarget to another company

Edit `lib/config.ts` (name, product lines, industries) and replace the cards in
`lib/catalogue.ts`. (Demo mode also has its own fictional companies in `lib/demo/world.ts`.)

## Troubleshooting

- **"GROQ_API_KEY is not set"** → add it to `.env.local` (local) or Vercel env vars
  (and redeploy on Vercel).
- **Brief looks thin / no sources** → your Tavily key is missing or out of free
  quota; add it, or type notes in the input box.
- **Groq 429 / rate limit** → free tier limit hit; wait a minute and retry.
- **Build fails on Vercel** → make sure you pushed the whole folder (it should
  include `package.json`, `app/`, and `lib/`).

## Appendix (required by the brief)

All prompts are in `lib/prompts.ts` (version 2) — copy them into your appendix.
Save a few downloaded run JSONs as sample outputs (they include the full agent trace and audit log), include your eval sheet, and
the deployed URL. Show real runs, including failures. Don't fabricate outputs.
