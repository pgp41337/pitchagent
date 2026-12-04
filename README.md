# Portfolio Pitch Agent (web app)

A real, working multi-agent web app. A seller types a **company name**, and the app:

1. **researches the real company** on the live web (Account Research agent),
2. **matches real products** from a catalogue, with cited evidence (Technical Fit agent),
3. **blocks any product that isn't real** (grounding gate — code, not the model),
4. lets the seller **approve the fit (Gate 1)**,
5. **drafts an email + 5-slide outline** from only the approved products,
6. lets the seller **approve the outreach (Gate 2)** and download the package.

No mock data. Built with **Next.js** and deploys to **Vercel**. The AI is **Groq
(free)** and web search is **Tavily (free)**.

> **The thesis (say this in your demo):** agents research and propose; the human
> decides what is pitched and what is sent. That shift in decision rights, plus
> the grounding gate, is the "ontological reversal" the course is about.

---

## What's inside

```
app/
  page.tsx              the seller's screen (input -> Gate 1 -> Gate 2 -> done)
  layout.tsx, globals.css
  api/
    research/route.ts   Account Research agent (Tavily + Groq)
    fit/route.ts        Technical Fit agent + grounding gate
    content/route.ts    Content step (email + slides)
lib/
  catalogue.ts          REAL product cards + the grounding check
  llm.ts                Groq client (free LLM)
  tavily.ts             web search (free)
  prompts.ts            the agent prompts (log these in your appendix)
  config.ts             the ONLY company-specific file — swap to retarget
  types.ts
```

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

- The brief is built only from **real web results**, and every source URL is shown.
- The fit agent may only name products from `lib/catalogue.ts`; the **code**
  grounding gate drops anything else — the model cannot invent a product.
- Evidence for each fit is a **fact quoted from the brief**, not an invented case study.
- Nothing sends; the app only prepares a draft for the human.

## Retarget to another company

Edit `lib/config.ts` (name, product lines, industries) and replace the cards in
`lib/catalogue.ts`. Nothing else changes.

## Troubleshooting

- **"GROQ_API_KEY is not set"** → add it to `.env.local` (local) or Vercel env vars
  (and redeploy on Vercel).
- **Brief looks thin / no sources** → your Tavily key is missing or out of free
  quota; add it, or type notes in the input box.
- **Groq 429 / rate limit** → free tier limit hit; wait a minute and retry.
- **Build fails on Vercel** → make sure you pushed the whole folder (it should
  include `package.json`, `app/`, and `lib/`).

## Appendix (required by the brief)

All prompts are in `lib/prompts.ts` (version 1) — copy them into your appendix.
Save a few downloaded run JSONs as sample outputs, include your eval sheet, and
the deployed URL. Show real runs, including failures. Don't fabricate outputs.
