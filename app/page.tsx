"use client";

import { useEffect, useRef, useState } from "react";
import { COMPANY, PROMPT_VERSION } from "@/lib/config";
import { DEMO_COMPANIES } from "@/lib/demo/world";
import type {
  AuditEvent, Blocked, Brief, Email, EmailResult, Fit, FitResult, Mode, Persona,
  PersonasResult, ResearchResult, RunSource, Slide, SlidesResult, StreamMsg, TraceStep,
} from "@/lib/types";
import { Timeline, ClaimList, ClaimEditor, Cites, cleanClaims } from "./components";

type Stage = "input" | "running" | "gate1" | "gate2" | "slides" | "done";
type FitRow = Fit & { keep: boolean };
type Info = { warnings: string[]; driver: string };
const NO_INFO: Info = { warnings: [], driver: "" };

const STAGES: { id: Stage; label: string }[] = [
  { id: "input", label: "Inputs" },
  { id: "running", label: "Agents" },
  { id: "gate1", label: "Gate 1 · Fit" },
  { id: "gate2", label: "Gate 2 · Email" },
  { id: "slides", label: "Slides" },
  { id: "done", label: "Package" },
];
const LAST = STAGES.length - 1;
const idx = (s: Stage) => STAGES.findIndex((x) => x.id === s);
const now = () => new Date().toISOString();

class AgentError extends Error {
  rateLimited: boolean;
  constructor(m: string, rl = false) { super(m); this.rateLimited = rl; }
}

// Read an NDJSON agent stream: steps as they happen, then the result.
async function streamPost<T>(url: string, body: unknown, onStep: (s: TraceStep) => void): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).error || msg; } catch {}
    throw new AgentError(msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const m = JSON.parse(line) as StreamMsg<T>;
      if (m.type === "step") onStep(m.step);
      else if (m.type === "result") return m.data;
      else throw new AgentError(m.message, !!m.rateLimited);
    }
    if (done) break;
  }
  throw new AgentError("The agent stopped without a result (request time limit?). Try again or use demo mode.");
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new AgentError(data?.error || `Request failed (${res.status})`);
  return data as T;
}

const toLines = (xs: string[]) => xs.join("\n");
const fromLines = (s: string) => s.split("\n");
const clean = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);
const cleanSlides = (ss: Slide[]) => ss.map((s) => ({ ...s, bullets: clean(s.bullets) }));
const fitKey = (f: Fit) => JSON.stringify([f.product, f.challenge, f.why, f.confidence]);

export default function Home() {
  // navigation
  const [stage, setStageRaw] = useState<Stage>("input");
  const [dir, setDir] = useState<"fwd" | "back">("fwd");
  const [reached, setReached] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ msg: string; rateLimited: boolean } | null>(null);
  const [status, setStatus] = useState<{ llm: boolean; search: boolean; model: string } | null>(null);

  // inputs
  const [source, setSource] = useState<RunSource>("live");
  const [scriptedOnly, setScriptedOnly] = useState(false);
  const [demoId, setDemoId] = useState(DEMO_COMPANIES[0].id);
  const [company, setCompany] = useState("");
  const [mode, setMode] = useState<Mode>("new_prospect");
  const [alreadyUsed, setAlreadyUsed] = useState("");
  const [notes, setNotes] = useState("");

  // agent outputs
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [proposed, setProposed] = useState<Fit[]>([]);
  const [fits, setFits] = useState<FitRow[]>([]);
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  const [fitNote, setFitNote] = useState("");

  // outreach
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  const [personaInfo, setPersonaInfo] = useState<Info>(NO_INFO);
  const [personasForKey, setPersonasForKey] = useState<string | null>(null);
  const [personaIdx, setPersonaIdx] = useState<number | null>(null);
  const [email, setEmail] = useState<Email | null>(null);
  const [emailDraft, setEmailDraft] = useState<Email | null>(null);
  const [emailInfo, setEmailInfo] = useState<Info>(NO_INFO);
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [slidesDraft, setSlidesDraft] = useState<Slide[] | null>(null);
  const [slidesInfo, setSlidesInfo] = useState<Info>(NO_INFO);
  const [slidesForKey, setSlidesForKey] = useState<string | null>(null);

  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);

  // ui toggles
  const [editBrief, setEditBrief] = useState(false);
  const [editFits, setEditFits] = useState(false);
  const [editSlides, setEditSlides] = useState(false);
  const [showTrace, setShowTrace] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const demoCo = DEMO_COMPANIES.find((d) => d.id === demoId)!;
  const runCompany = source === "demo" ? demoCo.name : company.trim();
  const approved = fits.filter((f) => f.keep);
  const approvedKey = JSON.stringify(approved.map(fitKey));
  const persona = personas && personaIdx !== null ? personas[personaIdx] : null;
  const personaKey = `${approvedKey}|${personaIdx}`;
  const personasStale = personas !== null && personasForKey !== approvedKey;
  const effectiveScripted = source === "demo" && (scriptedOnly || (status !== null && !status.llm));
  const isDemoRun = source === "demo";

  const log = (event: string, data?: unknown) => setAudit((a) => [...a, { at: now(), event, data }]);
  const addStep = (s: TraceStep) => setTrace((t) => [...t, s]);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    if (source !== "demo") return;
    setMode(demoCo.suggestedMode);
    setAlreadyUsed(demoCo.suggestedAlreadyUsed);
  }, [source, demoId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------- navigation --
  function goTo(s: Stage, push = true) {
    setError(null);
    setDir(idx(s) >= idx(stage) ? "fwd" : "back");
    setStageRaw(s);
    setReached((r) => Math.max(r, idx(s)));
    if (push) {
      const cur = new URLSearchParams(window.location.search).get("step") || "input";
      if (cur !== s) window.history.pushState(null, "", s === "input" ? window.location.pathname : `?step=${s}`);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
    const onPop = () => {
      const s = new URLSearchParams(window.location.search).get("step") as Stage | null;
      setDir("back");
      setStageRaw(s && idx(s) >= 0 ? s : "input");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const hasDataFor = (s: Stage) =>
    s === "input" ? true : s === "running" || s === "gate1" ? !!brief : s === "gate2" ? !!personas : s === "slides" ? !!slides : !!slides && reached >= LAST;
  useEffect(() => {
    if (busy) return;
    if (!hasDataFor(stage)) setStageRaw(brief ? "gate1" : "input");
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------- agent runs --
  const agentBody = () => ({ company: runCompany, demo: source === "demo", scriptedOnly: effectiveScripted });
  const contentBody = (extra: object) => ({ company: runCompany, approvedFits: approved, scriptedOnly: effectiveScripted, ...extra });

  function fail(e: any) {
    setError({ msg: e?.message || String(e), rateLimited: !!e?.rateLimited });
    log("error", { message: e?.message });
  }

  function clearOutreach() {
    setPersonas(null); setPersonaIdx(null); setPersonasForKey(null); setPersonaInfo(NO_INFO);
    setEmail(null); setEmailDraft(null); setEmailInfo(NO_INFO);
    setSlides(null); setSlidesDraft(null); setSlidesInfo(NO_INFO); setSlidesForKey(null);
    setEditSlides(false);
  }

  async function runAgents() {
    if (!runCompany) return;
    setError(null);
    setTrace([]); setBrief(null); setFits([]); setProposed([]); setBlocked([]); setFitNote("");
    clearOutreach(); setLoadedFrom(null);
    setEditBrief(false); setEditFits(false); setShowTrace(false);
    const inputs = { company: runCompany, mode, alreadyUsed, notes, source, scriptedOnly: effectiveScripted };
    setAudit([{ at: now(), event: "run.start", data: { ...inputs, promptVersion: PROMPT_VERSION, model: status?.model } }]);
    setReached(1);
    goTo("running");
    try {
      setBusy("Research Agent is investigating…");
      const r = await streamPost<ResearchResult>("/api/research", { ...agentBody(), notes }, addStep);
      setBrief(r.brief);
      log("research.result", { industry: r.brief.industry, evidence: r.brief.evidence, sources: r.brief.sources.length, droppedUncited: r.brief.dropped_uncited });
      await matchProducts(r.brief);
      setReached(2);
      setTimeout(() => goTo("gate1"), 700);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  async function matchProducts(b: Brief) {
    setBusy("Fit Agent is matching products…");
    const f = await streamPost<FitResult>("/api/fit", { ...agentBody(), brief: b, mode, alreadyUsed }, addStep);
    setProposed(f.fits);
    // The agent's advice decides the default: "hold" starts unticked.
    setFits(f.fits.map((x) => ({ ...x, keep: x.recommend === "pitch" })));
    setBlocked(f.blocked);
    setFitNote(f.note);
    setEditFits(false);
    log("fit.result", {
      proposed: f.fits.map((x) => ({ product: x.product, confidence: x.confidence, recommend: x.recommend, reason: x.recommend_reason, lead: x.lead })),
      blocked: f.blocked, note: f.note,
    });
  }

  async function rerunFit() {
    if (!brief) return;
    setError(null);
    const b = { ...brief, engineering_challenges: cleanClaims(brief.engineering_challenges), recent_signals: cleanClaims(brief.recent_signals) };
    setBrief(b);
    log("fit.rerun", { industry: b.industry });
    setShowTrace(true);
    try { await matchProducts(b); } catch (e) { fail(e); } finally { setBusy(null); }
  }

  function gate1Decision() {
    const removed = proposed.filter((p) => !approved.some((a) => a.product === p.product)).map((p) => p.product);
    const edited = approved.filter((a) => {
      const orig = proposed.find((p) => p.product === a.product);
      return orig && fitKey(orig) !== fitKey(a);
    }).map((a) => a.product);
    const overrides = fits
      .filter((f) => f.keep !== (f.recommend === "pitch"))
      .map((f) => ({ product: f.product, agent: f.recommend, seller: f.keep ? "pitch" : "hold" }));
    return { approved: approved.map((a) => a.product), removed, edited, overrides };
  }

  async function approveFit() {
    if (approved.length === 0) { setError({ msg: "Keep at least one product.", rateLimited: false }); return; }
    log("gate1.approve", gate1Decision());
    if (personas && !personasStale) { goTo("gate2"); return; }
    await suggestPersonas();
  }

  async function suggestPersonas() {
    setError(null);
    try {
      setBusy("Working out who to approach…");
      const r = await postJson<PersonasResult>("/api/content", contentBody({ part: "personas" }));
      clearOutreach();
      setPersonas(r.personas);
      setPersonaInfo({ warnings: r.warnings, driver: r.driver });
      setPersonasForKey(approvedKey);
      log("personas.result", { driver: r.driver, personas: r.personas.map((p) => p.role) });
      setReached((x) => Math.max(x, 3));
      goTo("gate2");
    } catch (e) { fail(e); } finally { setBusy(null); }
  }

  async function pickPersona(i: number) {
    if (!personas || busy) return;
    if (i === personaIdx && email) return;
    setPersonaIdx(i);
    log("persona.select", { role: personas[i].role });
    await draftEmail(i);
  }

  async function draftEmail(i = personaIdx) {
    if (!personas || i === null) return;
    setError(null);
    try {
      setBusy(`Drafting the email for: ${personas[i].role}…`);
      const r = await postJson<EmailResult>("/api/content", contentBody({ part: "email", persona: personas[i] }));
      setEmail(r.email); setEmailDraft(r.email);
      setEmailInfo({ warnings: r.warnings, driver: r.driver });
      log("email.result", { persona: personas[i].role, driver: r.driver, warnings: r.warnings });
    } catch (e) { fail(e); } finally { setBusy(null); }
  }

  const emailEdited = () => !!email && !!emailDraft && (email.subject !== emailDraft.subject || email.body !== emailDraft.body);
  const slidesEdited = () => !!slides && !!slidesDraft && JSON.stringify(cleanSlides(slides)) !== JSON.stringify(cleanSlides(slidesDraft));

  async function approveEmail() {
    if (!email || !persona) return;
    log("gate2.approve", { persona: persona.role, emailEdited: emailEdited() });
    if (slides && slidesForKey === personaKey) { goTo("slides"); return; }
    await draftSlides();
  }

  async function draftSlides() {
    if (!persona) return;
    setError(null);
    try {
      setBusy("Building the meeting slide outline…");
      const r = await postJson<SlidesResult>("/api/content", contentBody({ part: "slides", persona }));
      setSlides(r.slides); setSlidesDraft(r.slides);
      setSlidesInfo({ warnings: r.warnings, driver: r.driver });
      setSlidesForKey(personaKey);
      setEditSlides(false);
      log("slides.result", { driver: r.driver, warnings: r.warnings });
      setReached((x) => Math.max(x, 4));
      goTo("slides");
    } catch (e) { fail(e); } finally { setBusy(null); }
  }

  function finish() {
    if (!slides) return;
    setSlides(cleanSlides(slides));
    setEditSlides(false);
    log("slides.done", { slidesEdited: slidesEdited() });
    setReached(LAST);
    goTo("done");
  }

  // ------------------------------------------------------ save / replay --
  const editStats = () => {
    const g1 = gate1Decision();
    const n = proposed.length || 1;
    return {
      fitsProposed: proposed.length,
      agentHeld: proposed.filter((p) => p.recommend === "hold").length,
      fitsRemoved: g1.removed.length,
      fitsEdited: g1.edited.length,
      sellerOverrides: g1.overrides.length,
      sellerEditRate: Math.round(((g1.removed.length + g1.edited.length) / n) * 100),
      emailEdited: emailEdited(),
      slidesEdited: slidesEdited(),
    };
  };

  function downloadRun() {
    const payload = {
      app: "portfolio-pitch-agent", version: 3, savedAt: now(), promptVersion: PROMPT_VERSION,
      source, scriptedOnly: effectiveScripted,
      inputs: { company: runCompany, mode, alreadyUsed, notes, demoId: source === "demo" ? demoId : undefined },
      trace, brief, proposedFits: proposed, fits, blocked, fitNote,
      personas, personaInfo, personaIdx,
      emailDraft, email, emailInfo,
      slidesDraft, slides: slides && cleanSlides(slides), slidesInfo,
      stats: editStats(),
      audit: [...audit, { at: now(), event: "run.download" }],
      reached,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pitch-${runCompany.replace(/[^a-z0-9]+/gi, "-")}${source === "demo" ? "-SIMULATED" : ""}.json`;
    a.click();
    log("run.download");
  }

  async function loadRun(file: File) {
    try {
      const d = JSON.parse(await file.text());
      if (d?.app !== "portfolio-pitch-agent" || d.version !== 3 || !d.brief) {
        throw new Error("This file isn't a saved run from this version of the app.");
      }
      setSource(d.source === "demo" ? "demo" : "live");
      if (d.inputs?.demoId) setDemoId(d.inputs.demoId);
      setCompany(d.inputs?.company || "");
      setMode(d.inputs?.mode || "new_prospect");
      setAlreadyUsed(d.inputs?.alreadyUsed || "");
      setNotes(d.inputs?.notes || "");
      setTrace(d.trace || []);
      setBrief(d.brief);
      setProposed(d.proposedFits || []);
      setFits(d.fits || []);
      setBlocked(d.blocked || []);
      setFitNote(d.fitNote || "");
      const key = JSON.stringify((d.fits || []).filter((f: FitRow) => f.keep).map(fitKey));
      setPersonas(d.personas || null); setPersonaInfo(d.personaInfo || NO_INFO);
      setPersonasForKey(d.personas ? key : null); setPersonaIdx(d.personaIdx ?? null);
      setEmail(d.email || null); setEmailDraft(d.emailDraft || null); setEmailInfo(d.emailInfo || NO_INFO);
      setSlides(d.slides || null); setSlidesDraft(d.slidesDraft || null); setSlidesInfo(d.slidesInfo || NO_INFO);
      setSlidesForKey(d.slides ? `${key}|${d.personaIdx ?? null}` : null);
      setAudit([...(d.audit || []), { at: now(), event: "run.loaded", data: { file: file.name } }]);
      setLoadedFrom(d.savedAt || file.name);
      setShowTrace(true);
      const r = Math.max(2, Math.min(LAST, d.reached ?? 2));
      setReached(r);
      const target: Stage = r >= LAST && d.slides ? "done" : d.slides ? "slides" : d.personas ? "gate2" : "gate1";
      goTo(target);
    } catch (e: any) {
      setError({ msg: e?.message || "Could not read that file.", rateLimited: false });
    }
  }

  function reset() {
    setTrace([]); setBrief(null); setFits([]); setProposed([]); setBlocked([]); setFitNote("");
    clearOutreach(); setAudit([]); setLoadedFrom(null);
    setEditBrief(false); setEditFits(false);
    setCompany(""); setNotes("");
    if (source === "live") setAlreadyUsed("");
    setReached(0);
    goTo("input");
  }

  async function copyEmail() {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`);
      setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { setError({ msg: "Couldn't copy — select the text and copy it manually.", rateLimited: false }); }
  }

  const updFit = (i: number, patch: Partial<FitRow>) => setFits(fits.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const stats = proposed.length ? editStats() : null;
  const pitchCount = proposed.filter((p) => p.recommend === "pitch").length;

  // ================================================================ render ==
  return (
    <div className="wrap">
      <header className="top">
        <div>
          <h1>Portfolio Pitch Agent</h1>
          <p className="sub">{COMPANY.name} · agents research and propose — you decide what is pitched and sent</p>
        </div>
        <div className="badges">
          {isDemoRun && reached > 0 && <span className="badge sim">SIMULATED DATA</span>}
          {loadedFrom && <span className="badge replay">REPLAY</span>}
        </div>
      </header>

      <nav className="stepper" style={{ ["--progress" as any]: `${(Math.min(reached, LAST) / LAST) * 100}%` }}>
        <div className="stepper-track"><div className="stepper-fill" /></div>
        {STAGES.map((s, i) => {
          const can = i <= reached && !busy && hasDataFor(s.id);
          return (
            <button key={s.id} type="button" disabled={!can} onClick={() => goTo(s.id)}
              className={`step ${stage === s.id ? "active" : ""} ${i <= reached && stage !== s.id && hasDataFor(s.id) ? "done" : ""}`}>
              <span className="num">{i + 1}</span><span className="lbl">{s.label}</span>
            </button>
          );
        })}
      </nav>

      {error && (
        <div className="error pop">
          <div>⚠ {error.msg}</div>
          {(error.rateLimited || /rate limit|GROQ_API_KEY|LLM/i.test(error.msg)) && (
            <div className="btns" style={{ marginTop: 12 }}>
              <button className="sm" onClick={() => { setSource("demo"); setScriptedOnly(true); goTo("input"); }}>Switch to demo mode (no API)</button>
              <button className="secondary sm" onClick={() => fileRef.current?.click()}>Load a saved run</button>
              <button className="secondary sm" onClick={() => setError(null)}>Dismiss</button>
            </div>
          )}
        </div>
      )}
      {loadedFrom && stage !== "input" && (
        <div className="notice slim">Replaying a saved run{isDemoRun ? " (simulated data)" : ""} — saved {new Date(loadedFrom).toLocaleString()}. Nothing here was re-run.</div>
      )}
      <input ref={fileRef} type="file" accept="application/json,.json" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) loadRun(f); e.target.value = ""; }} />

      <div key={stage} className={`stage stage-${dir}`}>
        {/* ============================== INPUT ============================== */}
        {stage === "input" && (
          <div className="card">
            <div className="cardhdr">
              <h2>{brief ? "Edit inputs" : "New run"}</h2>
              <button className="secondary sm" onClick={() => fileRef.current?.click()}>⇪ Load saved run</button>
            </div>

            <div className="seg">
              <button className={source === "live" ? "on" : ""} onClick={() => setSource("live")}>Live web</button>
              <button className={source === "demo" ? "on" : ""} onClick={() => setSource("demo")}>Demo · simulated</button>
            </div>

            {source === "live" ? (
              <>
                {status && (!status.llm || !status.search) && (
                  <div className="notice slim">
                    {!status.llm && "GROQ_API_KEY is not set — live runs can't reason. "}
                    {!status.search && "TAVILY_API_KEY is not set — no web evidence. "}
                    Use demo mode, or add the keys.
                  </div>
                )}
                <label>Target company name</label>
                <input type="text" value={company} placeholder="e.g. Tata Motors" onChange={(e) => setCompany(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && company.trim()) runAgents(); }} />
                <p className="muted small" style={{ marginTop: 8 }}>The Research Agent works out the industry from what it finds — you can correct it at Gate 1.</p>
              </>
            ) : (
              <>
                <p className="muted small" style={{ marginTop: 14 }}>
                  Fictional companies with a small simulated web (pages on <code>.example</code> domains). The agents run the
                  same loop as live mode — only their search tool points here. Use this as a reliable demo or when API limits hit.
                </p>
                <div className="demo-grid">
                  {DEMO_COMPANIES.map((d) => (
                    <button key={d.id} type="button" className={`demo-card ${demoId === d.id ? "on" : ""}`} onClick={() => setDemoId(d.id)}>
                      <strong>{d.name}</strong>
                      <span>{d.blurb}</span>
                    </button>
                  ))}
                </div>
                <label>Agent driver</label>
                <div className="seg small">
                  <button className={!effectiveScripted ? "on" : ""} onClick={() => setScriptedOnly(false)} disabled={status !== null && !status.llm}>
                    LLM decides (falls back to script)
                  </button>
                  <button className={effectiveScripted ? "on" : ""} onClick={() => setScriptedOnly(true)}>
                    Scripted · no API calls
                  </button>
                </div>
              </>
            )}

            <label>Mode</label>
            <div className="seg small">
              <button className={mode === "new_prospect" ? "on" : ""} onClick={() => setMode("new_prospect")}>New prospect</button>
              <button className={mode === "expansion" ? "on" : ""} onClick={() => setMode("expansion")}>Expansion</button>
            </div>
            {mode === "expansion" && (
              <div className="reveal">
                <label>Products they already use (comma-separated)</label>
                <input type="text" value={alreadyUsed} placeholder="e.g. Synopsys VCS, Synopsys PrimeTime" onChange={(e) => setAlreadyUsed(e.target.value)} />
              </div>
            )}
            <label>Optional notes (cited as “seller notes”)</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything you already know about the account" />

            <div className="btns">
              <button onClick={runAgents} disabled={!runCompany || !!busy}>
                {brief ? "↻ Run agents again" : "Run agents"} ▶
              </button>
              {brief && <button className="secondary" onClick={() => goTo("gate1")}>Back to results ▶</button>}
              {brief && <button className="secondary" onClick={reset}>Start fresh</button>}
            </div>
          </div>
        )}

        {/* ============================== RUNNING ============================ */}
        {stage === "running" && (
          <div className="card">
            <div className="cardhdr">
              <h2>Agents at work — {runCompany}</h2>
              {isDemoRun && <span className="badge sim">SIMULATED</span>}
            </div>
            <p className="muted small">Each step below was chosen by the agent from what the previous step returned. Code checks run at the end.</p>
            <Timeline steps={trace} running={!!busy} label={busy || undefined} />
            {!busy && error && (
              <div className="btns">
                <button onClick={runAgents}>↻ Try again</button>
                <button className="secondary" onClick={() => goTo("input")}>◀ Edit inputs</button>
              </div>
            )}
            {!busy && !error && brief && <div className="muted small fade-in">✓ Done — opening Gate 1…</div>}
          </div>
        )}

        {/* ============================== GATE 1 ============================= */}
        {stage === "gate1" && brief && (
          busy?.startsWith("Fit") ? (
            <div className="card">
              <h2>Re-running the Fit Agent…</h2>
              <Timeline steps={trace} running label={busy} />
            </div>
          ) : (
            <>
              {busy && <div className="card pop"><span className="spinner" />{busy}</div>}
              <div className="card">
                <div className="cardhdr">
                  <h2>Account brief — {runCompany}</h2>
                  <div className="row">
                    <span className="pill" title="Inferred by the Research Agent">{brief.industry}</span>
                    <span className={`pill ${brief.evidence === "sufficient" ? "high" : "low"}`}>evidence {brief.evidence}</span>
                    <button className="secondary sm" onClick={() => {
                      if (editBrief) setBrief({ ...brief, engineering_challenges: cleanClaims(brief.engineering_challenges), recent_signals: cleanClaims(brief.recent_signals) });
                      setEditBrief(!editBrief);
                    }}>{editBrief ? "✓ Done" : "✎ Edit brief"}</button>
                  </div>
                </div>
                {brief.evidence === "thin" && <div className="notice slim">Evidence is thin: {brief.evidence_note}</div>}

                {editBrief ? (
                  <div className="reveal">
                    <label>Industry (inferred — correct it if wrong)</label>
                    <input type="text" list="industries" value={brief.industry}
                      onChange={(e) => setBrief({ ...brief, industry: e.target.value })} />
                    <datalist id="industries">{COMPANY.industries.map((i) => <option key={i} value={i} />)}</datalist>
                    <label>Summary</label>
                    <textarea style={{ minHeight: 90 }} value={brief.summary.text}
                      onChange={(e) => setBrief({ ...brief, summary: { ...brief.summary, text: e.target.value } })} />
                    <ClaimEditor label="Engineering challenges" claims={brief.engineering_challenges}
                      onChange={(c) => setBrief({ ...brief, engineering_challenges: c })} />
                    <ClaimEditor label="Signals" claims={brief.recent_signals}
                      onChange={(c) => setBrief({ ...brief, recent_signals: c })} />
                    <p className="muted small">New lines show as “seller” instead of a citation. Changed the industry or challenges? Re-run matching below.</p>
                  </div>
                ) : (
                  <>
                    <p>{brief.summary.text} <Cites src={brief.summary.src} sources={brief.sources} /></p>
                    <h3>Engineering challenges</h3>
                    <ClaimList claims={brief.engineering_challenges} sources={brief.sources} />
                    <h3>Signals</h3>
                    <ClaimList claims={brief.recent_signals} sources={brief.sources} />
                  </>
                )}

                <details className="sources-box">
                  <summary>{brief.sources.length} sources{brief.dropped_uncited ? ` · ${brief.dropped_uncited} uncited claim(s) removed by the citation check` : ""}</summary>
                  <ol className="sources">
                    {brief.sources.map((s) => (
                      <li key={s.id} value={s.id || undefined}>
                        {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : <span>{s.title}</span>}
                        {s.url && <span className="muted small"> — {s.url.replace(/^https?:\/\//, "").slice(0, 60)}</span>}
                      </li>
                    ))}
                  </ol>
                </details>
              </div>

              <div className="card">
                <button className="disclosure" onClick={() => setShowTrace(!showTrace)}>
                  <span>{showTrace ? "▾" : "▸"} What the agents did</span>
                  <span className="muted small">{trace.filter((t) => t.action === "search" || t.action === "fetch").length} research steps · {trace.filter((t) => t.action === "retrieve").length} retrievals</span>
                </button>
                {showTrace && <div className="reveal"><Timeline steps={trace} /></div>}
              </div>

              <div className="card gate">
                <div className="cardhdr">
                  <div className="gatehdr">Gate 1 · approve the product fit</div>
                  <button className="secondary sm" onClick={() => setEditFits(!editFits)}>{editFits ? "✓ Done" : "✎ Edit rows"}</button>
                </div>
                <p className="muted">
                  The agent recommends pitching <strong>{pitchCount}</strong> and holding back <strong>{proposed.length - pitchCount}</strong>.
                  Held-back products start unticked — tick any you want to include anyway. You decide.
                </p>
                {fitNote && <p className="muted small">Agent note: {fitNote}</p>}
                {blocked.length > 0 && (
                  <div className="notice slim">Blocked by code checks: {blocked.map((b) => `${b.product} (${b.reason})`).join(" · ")}</div>
                )}
                {fits.length === 0 ? (
                  <p className="muted">No supported products. Edit the brief and re-run matching, or run again with notes.</p>
                ) : (
                  <div className="fit-list">
                    {fits.map((f, i) => {
                      const override = f.keep !== (f.recommend === "pitch");
                      return (
                        <div key={f.product} className={`fit ${f.keep ? "" : "off"} ${f.recommend === "hold" ? "held" : ""}`}>
                          <label className="fit-check">
                            <input type="checkbox" checked={f.keep} onChange={() => updFit(i, { keep: !f.keep })} />
                          </label>
                          <div className="fit-main">
                            <div className="fit-top">
                              <strong>{f.product}</strong>
                              {f.lead && <span className="pill lead">★ lead with this</span>}
                              {editFits ? (
                                <select className="cell" style={{ width: "auto" }} value={f.confidence}
                                  onChange={(e) => updFit(i, { confidence: e.target.value as Fit["confidence"] })}>
                                  <option value="high">high</option><option value="medium">medium</option><option value="low">low</option>
                                </select>
                              ) : <span className={`pill ${f.confidence}`}>{f.confidence} confidence</span>}
                              {editFits && <button className="secondary sm icon" title="Remove" onClick={() => setFits(fits.filter((_, j) => j !== i))}>✕</button>}
                            </div>
                            <div className={`advice ${f.recommend}`}>
                              <b>{f.recommend === "hold" ? "Agent suggests holding back" : "Agent recommends pitching"}</b> — {f.recommend_reason}
                              {override && <span className="override">you overrode this</span>}
                            </div>
                            {editFits ? (
                              <>
                                <input type="text" className="cell" value={f.challenge} onChange={(e) => updFit(i, { challenge: e.target.value })} />
                                <textarea className="cell" value={f.why} onChange={(e) => updFit(i, { why: e.target.value })} />
                              </>
                            ) : (
                              <>
                                <div className="fit-challenge">{f.challenge}</div>
                                <div className="fit-why">{f.why}</div>
                              </>
                            )}
                            <div className="fit-evidence">Evidence: “{f.evidence}” <Cites src={f.evidence_src} sources={brief.sources} /></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {editFits && <p className="muted small">Products can’t be renamed — only real catalogue products pass the grounding check.</p>}
                {personasStale && (
                  <div className="notice slim">You changed the approved products since the outreach was drafted — approving will start the outreach again.</div>
                )}
                <div className="btns">
                  <button onClick={approveFit} disabled={approved.length === 0 || !!busy}>
                    {personas && !personasStale ? "Continue to outreach ▶" : `Approve ${approved.length} product${approved.length === 1 ? "" : "s"} ▶`}
                  </button>
                  <button className="secondary" onClick={rerunFit} disabled={!!busy}>↻ Re-run matching</button>
                  <button className="secondary" onClick={() => goTo("input")}>◀ Inputs</button>
                </div>
              </div>
            </>
          )
        )}

        {/* ============================== GATE 2 · EMAIL ===================== */}
        {stage === "gate2" && personas && (
          <>
            <div className="card">
              <div className="cardhdr">
                <h2>1 · Who should get the email?</h2>
                <div className="row">
                  {personaInfo.driver && personaInfo.driver !== "llm" && <span className="pill medium">{personaInfo.driver}</span>}
                  <button className="secondary sm" onClick={suggestPersonas} disabled={!!busy}>↻ Re-suggest</button>
                </div>
              </div>
              <p className="muted small">Pick one person. The email is written for them — their problems, their products.</p>
              {personaInfo.warnings.map((w, i) => <div key={i} className="notice slim">{w}</div>)}
              <div className="persona-grid">
                {personas.map((p, i) => (
                  <button key={i} type="button" disabled={!!busy}
                    className={`persona ${personaIdx === i ? "on" : ""}`} onClick={() => pickPersona(i)}>
                    <span className="persona-radio" />
                    <strong>{p.role}</strong>
                    <span className="persona-angle">{p.angle}</span>
                    <span className="chips">{p.products.map((n) => <span key={n} className="chip">{n}</span>)}</span>
                  </button>
                ))}
              </div>
            </div>

            {busy ? (
              <div className="card pop"><span className="spinner" />{busy}</div>
            ) : email && persona ? (
              <>
                <div className="card">
                  <div className="cardhdr">
                    <h2>2 · Email to: {persona.role}</h2>
                    {emailInfo.driver && emailInfo.driver !== "llm" && <span className="pill medium">{emailInfo.driver} draft</span>}
                  </div>
                  {emailInfo.warnings.map((w, i) => <div key={i} className="notice slim">{w}</div>)}
                  <label>Subject</label>
                  <input type="text" value={email.subject} onChange={(e) => setEmail({ ...email, subject: e.target.value })} />
                  <label>Body</label>
                  <textarea style={{ minHeight: 240 }} value={email.body} onChange={(e) => setEmail({ ...email, body: e.target.value })} />
                  <p className="muted small">Written only from: {persona.products.join(", ")}{emailEdited() ? " · edited by you" : ""}</p>
                </div>
                <div className="card gate">
                  <div className="gatehdr">Gate 2 · approve the email</div>
                  <p className="muted">Nothing is sent. Approving saves it as a draft for you to send yourself — next, the meeting slides.</p>
                  <div className="btns">
                    <button onClick={approveEmail}>{slides && slidesForKey === personaKey ? "Continue to slides ▶" : "Approve email ▶"}</button>
                    <button className="secondary" onClick={() => draftEmail()}>↻ Redraft</button>
                    <button className="secondary" onClick={() => goTo("gate1")}>◀ Back to fit</button>
                  </div>
                </div>
              </>
            ) : (
              <div className="card muted">Pick a persona above to draft the email.</div>
            )}
          </>
        )}

        {/* ============================== SLIDES ============================= */}
        {stage === "slides" && slides && (
          busy ? <div className="card pop"><span className="spinner" />{busy}</div> : (
            <>
              <div className="card">
                <div className="cardhdr">
                  <h2>Meeting slides{persona ? ` — for: ${persona.role}` : ""}</h2>
                  <div className="row">
                    {slidesInfo.driver && slidesInfo.driver !== "llm" && <span className="pill medium">{slidesInfo.driver} draft</span>}
                    <button className="secondary sm" onClick={() => { if (editSlides) setSlides(cleanSlides(slides)); setEditSlides(!editSlides); }}>
                      {editSlides ? "✓ Done" : "✎ Edit slides"}
                    </button>
                  </div>
                </div>
                <p className="muted small">For the first meeting, if they reply. Built from the same approved products.</p>
                {slidesInfo.warnings.map((w, i) => <div key={i} className="notice slim">{w}</div>)}
                <div className="slides">
                  {slides.map((s, i) => editSlides ? (
                    <div className="slidebox" key={i}>
                      <div className="editrow">
                        <span className="muted small nowrap">Slide {i + 1}</span>
                        <input type="text" value={s.title} onChange={(e) => setSlides(slides.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} />
                        <button className="secondary sm icon" disabled={i === 0} onClick={() => { const sl = [...slides]; [sl[i - 1], sl[i]] = [sl[i], sl[i - 1]]; setSlides(sl); }}>↑</button>
                        <button className="secondary sm icon" disabled={i === slides.length - 1} onClick={() => { const sl = [...slides]; [sl[i + 1], sl[i]] = [sl[i], sl[i + 1]]; setSlides(sl); }}>↓</button>
                        <button className="secondary sm icon" onClick={() => setSlides(slides.filter((_, j) => j !== i))}>✕</button>
                      </div>
                      <textarea value={toLines(s.bullets)} placeholder="One bullet per line"
                        onChange={(e) => setSlides(slides.map((x, j) => j === i ? { ...x, bullets: fromLines(e.target.value) } : x))} />
                    </div>
                  ) : (
                    <div className="slide" key={i}>
                      <div className="slide-n">{i + 1}</div>
                      <div><strong>{s.title}</strong><ul>{clean(s.bullets).map((b, j) => <li key={j}>{b}</li>)}</ul></div>
                    </div>
                  ))}
                </div>
                {editSlides && <button className="secondary sm" onClick={() => setSlides([...slides, { title: "New slide", bullets: [] }])}>+ Add slide</button>}
              </div>
              <div className="card">
                <div className="btns" style={{ marginTop: 0 }}>
                  <button onClick={finish}>Finish package ✓</button>
                  <button className="secondary" onClick={draftSlides}>↻ Redraft slides</button>
                  <button className="secondary" onClick={() => goTo("gate2")}>◀ Back to email</button>
                </div>
              </div>
            </>
          )
        )}

        {/* ============================== DONE =============================== */}
        {stage === "done" && email && slides && (
          <>
            <div className="card">
              <div className="done-head">
                <span className="check">✓</span>
                <div>
                  <h2 style={{ margin: 0 }}>Package ready{persona ? ` — for: ${persona.role}` : ""}</h2>
                  <p className="muted small" style={{ margin: 0 }}>Copy the email into your mail client — nothing is sent automatically.</p>
                </div>
              </div>
              <pre>{`Subject: ${email.subject}\n\n${email.body}`}</pre>
              <details className="sources-box">
                <summary>{slides.length}-slide meeting outline</summary>
                <div className="slides" style={{ marginTop: 10 }}>
                  {slides.map((s, i) => (
                    <div className="slide" key={i}>
                      <div className="slide-n">{i + 1}</div>
                      <div><strong>{s.title}</strong><ul>{clean(s.bullets).map((b, j) => <li key={j}>{b}</li>)}</ul></div>
                    </div>
                  ))}
                </div>
              </details>
              <div className="btns">
                <button onClick={copyEmail}>{copied ? "✓ Copied" : "Copy email"}</button>
                <button className="secondary" onClick={downloadRun}>⇩ Download run + audit log</button>
                <button className="secondary" onClick={() => goTo("slides")}>◀ Edit slides</button>
                <button className="secondary" onClick={reset}>New run</button>
              </div>
            </div>
            {stats && (
              <div className="card">
                <h2>Audit summary</h2>
                <div className="stats">
                  <div><b>{trace.filter((t) => t.agent === "research" && (t.action === "search" || t.action === "fetch")).length}</b><span>research steps</span></div>
                  <div><b>{brief?.sources.length ?? 0}</b><span>sources cited</span></div>
                  <div><b>{stats.fitsProposed}</b><span>fits proposed · {stats.agentHeld} held back</span></div>
                  <div><b>{blocked.length}</b><span>blocked by code</span></div>
                  <div><b>{stats.sellerOverrides}</b><span>agent advice overridden</span></div>
                  <div><b>{stats.sellerEditRate}%</b><span>seller edit rate</span></div>
                </div>
                <p className="muted small">
                  Removed at Gate 1: {stats.fitsRemoved} · edited: {stats.fitsEdited} · email {stats.emailEdited ? "edited" : "unchanged"} at Gate 2 ·
                  slides {stats.slidesEdited ? "edited" : "unchanged"}. Both human gates passed. The download holds every agent step,
                  input, edit and approval with timestamps ({audit.length} audit events).
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
