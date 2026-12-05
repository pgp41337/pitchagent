// FIT AGENT — a tool-using loop over the product catalogue.
// The agent never sees the whole catalogue: it RETRIEVES cards one engineering
// problem at a time, then proposes fits that each point at a numbered brief
// claim. Code then enforces, deterministically:
//   1. grounding  — the product name must exactly match a catalogue product
//   2. retrieval  — the product must have been retrieved in this run
//   3. evidence   — the cited brief claim must exist (its text becomes the evidence)
//   4. expansion  — products the customer already uses are removed
//
// Degradation:
//   demo + LLM fails / no key -> scripted fits for the fictional company
//   live + LLM fails          -> code-only matching (top retrieved card per
//                                challenge, confidence "low", clearly labelled)

import { chat, extractJson, hasLLM, LLMUnavailable } from "../llm";
import { fitStepSystem } from "../prompts";
import { retrieve, cardLine, canonicalProduct, PRODUCT_NAMES } from "../catalogue";
import { AGENT_TIME_BUDGET_MS, MAX_FIT_RETRIEVALS, MAX_FITS, MIN_FITS } from "../config";
import { demoCompany } from "../demo/world";
import { sleep, type Emit } from "../stream";
import type { Blocked, Brief, Claim, Fit, FitResult, Mode } from "../types";

type Proposed = {
  challenge?: string; product?: string; why?: string; evidence_ids?: string[]; confidence?: string;
  recommend?: string; recommend_reason?: string; lead?: boolean;
};
type Action = { action: "retrieve" | "propose"; query?: string; reason?: string; fits?: Proposed[]; note?: string };

export type FitInput = {
  company: string;
  brief: Brief;
  mode: Mode;
  alreadyUsed: string;
  industry?: string; // defaults to the industry the Research Agent inferred
  demo?: boolean;
  scriptedOnly?: boolean;
};

export async function runFit(input: FitInput, emit: Emit): Promise<FitResult> {
  const t0 = Date.now();
  const demo = input.demo ? demoCompany(input.company) : undefined;
  const { brief } = input;

  // Number the brief's claims so the agent can cite them: C1, C2, ...
  const claims: Claim[] = [
    ...brief.engineering_challenges,
    ...brief.recent_signals,
    ...brief.products_built,
    ...brief.business_lines,
    brief.summary,
  ].filter((c) => c && c.text.trim());
  const claimsText = claims.map((c, i) => `C${i + 1}: ${c.text}`).join("\n");

  const retrieved = new Set<string>();
  const retrievedText: string[] = [];
  const queries = new Set<string>();
  const history: string[] = [];

  function doRetrieve(query: string, reason: string | undefined, driver: "llm" | "scripted" | "code") {
    queries.add(query.toLowerCase().trim());
    const cards = retrieve(query, 3);
    cards.forEach((c) => {
      if (!retrieved.has(c.name)) retrievedText.push(cardLine(c));
      retrieved.add(c.name);
    });
    emit({
      agent: "fit", action: "retrieve", input: query, reason, driver,
      result: cards.length ? cards.map((c) => c.name).join(", ") : "No matching products.",
    });
    history.push(`retrieve "${query}" -> ${cards.map((c) => c.name).join(", ") || "nothing"}`);
  }

  let proposed: Proposed[] = [];
  let note = "";
  let driver: "llm" | "scripted" | "code" = !input.scriptedOnly && hasLLM() ? "llm" : demo ? "scripted" : "code";
  if (!claims.length) {
    emit({ agent: "fit", action: "propose", driver: "code", level: "warn", result: "The brief has no cited claims, so nothing can be matched." });
    return { fits: [], blocked: [], note: "Evidence is too thin to propose any product." };
  }

  // ---- the loop ----
  let retrievals = 0;
  while (driver === "llm") {
    const budgetLeft = retrievals < MAX_FIT_RETRIEVALS && Date.now() - t0 < AGENT_TIME_BUDGET_MS;
    try {
      const user =
        `Company: ${input.company}\n\nBRIEF CLAIMS:\n${claimsText}\n\n` +
        `Retrievals used: ${retrievals} of ${MAX_FIT_RETRIEVALS}` +
        (budgetLeft ? "" : " — budget used up, you MUST propose now") +
        `\nActions so far:\n${history.join("\n") || "(none)"}\n\n` +
        `RETRIEVED CARDS (the only products you may propose):\n${retrievedText.join("\n") || "(none yet)"}`;
      const { text } = await chat(fitStepSystem(input.mode, input.alreadyUsed, input.industry || brief.industry || "unknown", MAX_FIT_RETRIEVALS), user, {
        maxTokens: 1500,
        onRetry: (m) => emit({ agent: "system", action: "retry", level: "warn", result: m }),
      });
      const a = extractJson<Action>(text);
      if (a?.action === "retrieve" && a.query && budgetLeft) {
        if (queries.has(a.query.toLowerCase().trim())) {
          history.push(`retrieve "${a.query}" -> skipped (duplicate)`);
          emit({ agent: "fit", action: "retrieve", input: a.query, reason: a.reason, driver, level: "warn", result: "Skipped — already ran this query." });
        } else {
          doRetrieve(a.query, a.reason, "llm");
        }
        retrievals++;
        continue;
      }
      if (a?.action === "propose" || !budgetLeft) {
        proposed = Array.isArray(a?.fits) ? a.fits : [];
        note = String(a?.note || "");
        emit({ agent: "fit", action: "propose", driver, reason: note || undefined, result: `${proposed.length} fit(s) proposed` });
        break;
      }
      retrievals++; // malformed action still consumes budget
    } catch (e) {
      if (!(e instanceof LLMUnavailable)) throw e;
      driver = demo ? "scripted" : "code";
      emit({
        agent: "system", action: "fallback", level: "warn", driver,
        result: demo
          ? `LLM unavailable (${e.message}). Continuing with the scripted demo driver.`
          : `LLM unavailable (${e.message}). Falling back to code-only matching — every fit is marked low confidence.`,
      });
    }
  }

  if (driver === "scripted" && demo) {
    for (const r of demo.script.fit.retrievals) {
      if (queries.has(r.query.toLowerCase())) continue;
      await sleep(550);
      doRetrieve(r.query, r.reason, "scripted");
    }
    await sleep(450);
    // scripted fits cite engineering_challenges by index; they are C1.. in our numbering
    proposed = demo.script.fit.fits.map((f) => ({
      challenge: f.challenge, product: f.product, why: f.why,
      evidence_ids: [`C${f.claim + 1}`], confidence: f.confidence,
      recommend: f.recommend, recommend_reason: f.recommend_reason, lead: !!f.lead,
    }));
    note = demo.script.fit.note;
    emit({ agent: "fit", action: "propose", driver: "scripted", reason: note, result: `${proposed.length} fit(s) proposed` });
  } else if (driver === "code") {
    brief.engineering_challenges.slice(0, MAX_FITS).forEach((c, i) => {
      if (!queries.has(c.text.toLowerCase())) doRetrieve(c.text, "Code-only fallback: retrieve by the challenge text.", "code");
      const top = retrieve(c.text, 1)[0];
      if (top) proposed.push({
        challenge: c.text, product: top.name,
        why: "Matched by catalogue retrieval only (LLM unavailable) — check carefully.",
        evidence_ids: [`C${i + 1}`], confidence: "low",
        recommend: "hold", recommend_reason: "No LLM judgement was applied — review the evidence before pitching.",
      });
    });
    note = "Code-only fallback: no LLM judgement was applied to these matches.";
    emit({ agent: "fit", action: "propose", driver: "code", level: "warn", reason: note, result: `${proposed.length} fit(s) proposed` });
  }

  // ---- deterministic checks (code, not the model) ----
  const used = new Set(
    (input.mode === "expansion" ? input.alreadyUsed : "").split(",").map((s) => canonicalProduct(s)).filter(Boolean) as string[]
  );
  const fits: Fit[] = [];
  const blocked: Blocked[] = [];
  for (const p of proposed) {
    const name = canonicalProduct(p.product || "");
    const label = p.product || "(blank)";
    if (!name) { blocked.push({ product: label, reason: "not in the catalogue (grounding gate)" }); continue; }
    if (!retrieved.has(name)) { blocked.push({ product: name, reason: "never retrieved in this run" }); continue; }
    if (used.has(name)) { blocked.push({ product: name, reason: "customer already uses it (expansion mode)" }); continue; }
    if (fits.some((f) => f.product === name)) continue; // duplicate
    const ev = (Array.isArray(p.evidence_ids) ? p.evidence_ids : [])
      .map((id) => claims[Number(String(id).replace(/\D/g, "")) - 1])
      .filter(Boolean);
    if (!ev.length) { blocked.push({ product: name, reason: "no supporting claim in the brief" }); continue; }
    const conf = (["high", "medium", "low"].includes(String(p.confidence)) ? p.confidence : "low") as Fit["confidence"];
    // Code rule: a low-confidence fit is always "hold", whatever the model said.
    const hold = conf === "low" || p.recommend === "hold";
    const reason = String(p.recommend_reason || "").trim() ||
      (hold ? "Low confidence — the evidence is indirect." : "Supported by a cited claim in the brief.");
    fits.push({
      challenge: String(p.challenge || ev[0].text),
      product: name,
      why: String(p.why || ""),
      evidence: ev.map((c) => c.text).join(" · "),
      evidence_src: [...new Set(ev.flatMap((c) => c.src))],
      confidence: conf,
      recommend: hold ? "hold" : "pitch",
      recommend_reason: conf === "low" && p.recommend !== "hold" ? `Low confidence — ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : reason,
      lead: !hold && !!p.lead,
    });
  }
  const finalFits = fits.slice(0, MAX_FITS);
  // exactly one lead among the pitched fits (code enforces what the prompt asks)
  const pitched = finalFits.filter((f) => f.recommend === "pitch");
  const firstLead = pitched.find((f) => f.lead) || pitched.find((f) => f.confidence === "high") || pitched[0];
  finalFits.forEach((f) => { f.lead = f === firstLead; });
  if (finalFits.length < MIN_FITS) note = (note ? note + " " : "") + `Evidence is thin — only ${finalFits.length} supported fit(s).`;

  emit({
    agent: "grounding", action: "check", driver: "code",
    level: blocked.length ? "warn" : "info",
    result:
      `${finalFits.length} kept (${pitched.length} pitch · ${finalFits.length - pitched.length} hold) · ${blocked.length} blocked` +
      (blocked.length ? `\n${blocked.map((b) => `✕ ${b.product}: ${b.reason}`).join("\n")}` : "") +
      `\nChecked against ${PRODUCT_NAMES.length} catalogue products.`,
  });
  return { fits: finalFits, blocked, note };
}
