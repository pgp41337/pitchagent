// RESEARCH AGENT — a tool-using loop.
// Each turn the LLM sees the evidence gathered so far and chooses ONE action:
// search the web, fetch a page in full, or finish. Hard cap on tool calls and
// on wall-clock time. Then it writes a brief in which every claim cites the
// sources it read, and a code check drops any claim without a valid citation.
//
// Degradation (never crash the run if it can be avoided):
//   live + LLM fails mid-loop  -> fixed 2-query pipeline (labelled "fallback")
//   demo + LLM fails / no key  -> scripted driver for the fictional company
//   no search key (live)       -> no web evidence; brief is labelled "thin"

import { chat, extractJson, hasLLM, LLMUnavailable } from "../llm";
import { search, fetchPage, hasSearch, type SearchResult } from "../tavily";
import { researchStepSystem, researchBriefSystem } from "../prompts";
import { AGENT_TIME_BUDGET_MS, MAX_RESEARCH_STEPS, MIN_SOURCES_FOR_SUFFICIENT } from "../config";
import { demoCompany, demoSearch, demoFetch, type DemoCompany } from "../demo/world";
import { sleep, type Emit } from "../stream";
import type { Brief, Claim, Source } from "../types";

type Action = { action: "search" | "fetch" | "finish"; query?: string; url?: string; reason?: string };

export type ResearchInput = {
  company: string;
  notes?: string;
  demo?: boolean;
  scriptedOnly?: boolean;
};

export async function runResearch(input: ResearchInput, emit: Emit): Promise<Brief> {
  const t0 = Date.now();
  const demo: DemoCompany | undefined = input.demo ? demoCompany(input.company) : undefined;
  if (input.demo && !demo) throw new Error("Unknown demo company.");
  const company = demo ? demo.name : input.company.trim();
  if (!demo && !hasLLM()) {
    throw new LLMUnavailable("GROQ_API_KEY is not set — live mode needs it. Use demo mode, or add the key.", false);
  }

  // ---- tools ----
  const doSearch = async (q: string) => (demo ? demoSearch(demo, q) : search(q, 5));
  const doFetch = async (u: string) => (demo ? demoFetch(demo, u) : fetchPage(u));

  // ---- evidence store (numbered sources) ----
  const sources: Source[] = [];
  const content = new Map<number, string>();
  const notes = (input.notes || "").trim();
  if (notes) {
    sources.push({ id: 0, title: "Seller notes", url: "" });
    content.set(0, notes);
  }
  const addSource = (r: SearchResult): number => {
    const existing = sources.find((s) => s.url && s.url === r.url);
    if (existing) {
      if (r.content.length > (content.get(existing.id) || "").length) content.set(existing.id, r.content);
      return existing.id;
    }
    const id = sources.filter((s) => s.id > 0).length + 1;
    sources.push({ id, title: r.title || r.url, url: r.url });
    content.set(id, r.content);
    return id;
  };
  const evidenceText = () =>
    sources.map((s) => `[${s.id}] ${s.title}${s.url ? ` (${s.url})` : ""}: ${content.get(s.id)}`).join("\n") ||
    "(no evidence yet)";

  const queries = new Set<string>();
  const fetched = new Set<string>();
  const history: string[] = [];

  async function execute(a: Action, driver: "llm" | "scripted" | "code") {
    if (a.action === "search" && a.query) {
      const key = a.query.toLowerCase().trim();
      if (queries.has(key)) {
        emit({ agent: "research", action: "search", input: a.query, reason: a.reason, driver, level: "warn", result: "Skipped — already ran this query." });
        history.push(`search "${a.query}" -> skipped (duplicate)`);
        return;
      }
      queries.add(key);
      const rs = await doSearch(a.query);
      const ids = rs.map(addSource);
      emit({
        agent: "research", action: "search", input: a.query, reason: a.reason, driver,
        result: rs.length ? rs.map((r, i) => `[${ids[i]}] ${r.title}`).join("\n") : "No results.",
      });
      history.push(`search "${a.query}" -> ${rs.length} results`);
    } else if (a.action === "fetch" && a.url) {
      if (fetched.has(a.url)) {
        emit({ agent: "research", action: "fetch", input: a.url, reason: a.reason, driver, level: "warn", result: "Skipped — already read this page." });
        return;
      }
      fetched.add(a.url);
      const r = await doFetch(a.url);
      if (r) {
        const id = addSource(r);
        emit({ agent: "research", action: "fetch", input: a.url, reason: a.reason, driver, result: `[${id}] Read in full: ${r.title}` });
        history.push(`fetch ${a.url} -> ok`);
      } else {
        emit({ agent: "research", action: "fetch", input: a.url, reason: a.reason, driver, level: "warn", result: "Could not read this page." });
        history.push(`fetch ${a.url} -> failed`);
      }
    }
  }

  // ---- choose the driver ----
  const liveNoSearch = !demo && !hasSearch();
  let driver: "llm" | "scripted" | "code" = !input.scriptedOnly && hasLLM() ? "llm" : demo ? "scripted" : "llm";
  if (demo && driver === "scripted") {
    emit({ agent: "system", action: "info", driver: "scripted", result: input.scriptedOnly
      ? "Demo mode, scripted driver — no API calls. Simulated pages."
      : "Demo mode: no LLM key available, using the scripted driver. Simulated pages." });
  } else if (demo) {
    emit({ agent: "system", action: "info", driver: "llm", result: "Demo mode: the LLM drives the agent over SIMULATED web pages." });
  }
  if (liveNoSearch) {
    emit({ agent: "system", action: "info", level: "warn", result: "TAVILY_API_KEY is not set — no web evidence. The brief will be marked thin." });
  }

  // ---- the loop ----
  let steps = 0;
  let scriptIdx = 0;
  while (!liveNoSearch && steps < MAX_RESEARCH_STEPS) {
    if (Date.now() - t0 > AGENT_TIME_BUDGET_MS) {
      emit({ agent: "research", action: "finish", driver: "code", level: "warn", reason: "Time budget reached — stopping to stay inside the request limit." });
      break;
    }

    let next: Action | null = null;
    if (driver === "llm") {
      try {
        const user =
          `Company: ${company}\nTool calls used: ${steps} of ${MAX_RESEARCH_STEPS}\n\n` +
          `Actions so far:\n${history.join("\n") || "(none)"}\n\nEVIDENCE:\n${evidenceText()}`;
        const { text } = await chat(researchStepSystem(MAX_RESEARCH_STEPS), user, {
          maxTokens: 1500,
          onRetry: (m) => emit({ agent: "system", action: "retry", level: "warn", result: m }),
        });
        const a = extractJson<Action>(text);
        next = a && ["search", "fetch", "finish"].includes(a.action) ? a : { action: "finish", reason: "Unrecognised action — stopping." };
      } catch (e) {
        if (!(e instanceof LLMUnavailable)) throw e;
        if (demo) {
          driver = "scripted";
          emit({ agent: "system", action: "fallback", level: "warn", driver: "scripted", result: `LLM unavailable (${e.message}). Continuing with the scripted demo driver.` });
        } else {
          driver = "code";
          emit({ agent: "system", action: "fallback", level: "warn", driver: "code", result: `LLM unavailable (${e.message}). Falling back to the fixed 2-search pipeline.` });
        }
        continue;
      }
    } else if (driver === "scripted" && demo) {
      // follow the script, skipping anything the LLM already did
      while (scriptIdx < demo.script.research.length) {
        const s = demo.script.research[scriptIdx++];
        const dup = (s.action === "search" && queries.has((s.input || "").toLowerCase())) || (s.action === "fetch" && fetched.has(s.input || ""));
        if (!dup) { next = { action: s.action, query: s.action === "search" ? s.input : undefined, url: s.action === "fetch" ? s.input : undefined, reason: s.reason }; break; }
      }
      if (!next) next = { action: "finish", reason: "Script complete." };
      await sleep(650); // pacing so the audience can follow the steps
    } else {
      // live fallback: the old fixed pipeline
      const fixed = [`${company} company overview products engineering`, `${company} technology R&D engineering news`];
      const q = fixed.find((x) => !queries.has(x.toLowerCase()));
      next = q ? { action: "search", query: q, reason: "Fixed fallback query (agent unavailable)." } : { action: "finish", reason: "Fallback queries done." };
    }

    if (next.action === "finish") {
      emit({ agent: "research", action: "finish", reason: next.reason || "Enough evidence.", driver });
      break;
    }
    await execute(next, driver);
    steps++;
    if (steps >= MAX_RESEARCH_STEPS) {
      emit({ agent: "research", action: "finish", driver: "code", reason: `Hard cap of ${MAX_RESEARCH_STEPS} tool calls reached.` });
    }
  }

  // ---- write the brief ----
  const validIds = new Set(sources.map((s) => s.id));
  let raw: any;
  let briefDriver: "llm" | "scripted" = "llm";
  if (driver === "scripted" && demo) {
    raw = scriptedBrief(demo, sources);
    briefDriver = "scripted";
  } else if (sources.length === 0) {
    raw = { summary: { text: "", src: [] }, evidence_note: "No evidence was found." };
  } else {
    try {
      const { text } = await chat(researchBriefSystem(), `Company: ${company}\n\nEVIDENCE:\n${evidenceText()}`, {
        maxTokens: 2500,
        onRetry: (m) => emit({ agent: "system", action: "retry", level: "warn", result: m }),
      });
      raw = extractJson(text);
    } catch (e) {
      if (!(e instanceof LLMUnavailable) || !demo) throw e;
      emit({ agent: "system", action: "fallback", level: "warn", driver: "scripted", result: "LLM unavailable for the brief — using the scripted demo brief." });
      raw = scriptedBrief(demo, sources);
      briefDriver = "scripted";
    }
  }

  // ---- citation check (code): drop claims with no valid source ----
  let dropped = 0;
  const fixClaim = (c: any): Claim | null => {
    const text = typeof c === "string" ? c : String(c?.text || "").trim();
    const src = (Array.isArray(c?.src) ? c.src : []).map(Number).filter((n: number) => validIds.has(n));
    if (!text) return null;
    if (!src.length) { dropped++; return null; }
    return { text, src: [...new Set<number>(src)].sort((a, b) => a - b) };
  };
  const list = (xs: any) => (Array.isArray(xs) ? xs.map(fixClaim).filter(Boolean) as Claim[] : []);
  const summary = fixClaim(raw?.summary) || { text: "Not enough cited evidence to summarise this company.", src: [] };
  const brief: Brief = {
    industry: String(raw?.industry || "").trim() || "unknown",
    summary,
    business_lines: list(raw?.business_lines),
    products_built: list(raw?.products_built),
    engineering_challenges: list(raw?.engineering_challenges),
    recent_signals: list(raw?.recent_signals),
    sources,
    evidence: "thin",
    evidence_note: String(raw?.evidence_note || ""),
    dropped_uncited: dropped,
  };
  const all = [brief.summary, ...brief.business_lines, ...brief.products_built, ...brief.engineering_challenges, ...brief.recent_signals];
  const cited = new Set(all.flatMap((c) => c.src).filter((n) => n > 0));
  brief.evidence = cited.size >= MIN_SOURCES_FOR_SUFFICIENT && brief.engineering_challenges.length > 0 ? "sufficient" : "thin";
  if (brief.evidence === "thin" && !brief.evidence_note) brief.evidence_note = "Few cited sources — treat the fit with caution.";

  emit({
    agent: "research", action: "write-brief", driver: briefDriver,
    result: `Industry: ${brief.industry} · ${all.length} cited claims from ${cited.size} sources` + (dropped ? ` · citation check dropped ${dropped} uncited claim(s)` : "") + ` · evidence ${brief.evidence}`,
    level: brief.evidence === "thin" || dropped ? "warn" : "info",
  });
  return brief;
}

function scriptedBrief(demo: DemoCompany, sources: Source[]) {
  const idOf = (key: string) => {
    const p = demo.pages.find((x) => x.key === key);
    return sources.find((s) => s.url === p?.url)?.id;
  };
  const c = ([text, keys]: [string, string[]]) => ({ text, src: keys.map(idOf).filter((x) => x !== undefined) });
  const b = demo.script.brief;
  return {
    industry: demo.industry,
    summary: c(b.summary),
    business_lines: b.business_lines.map(c),
    products_built: b.products_built.map(c),
    engineering_challenges: b.engineering_challenges.map(c),
    recent_signals: b.recent_signals.map(c),
    evidence_note: b.evidence_note,
  };
}
