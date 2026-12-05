"use client";

import { useEffect, useRef, useState } from "react";
import { COMPANY, PROMPT_VERSION } from "@/lib/config";
import { DEMO_COMPANIES } from "@/lib/demo/world";
import type {
  AuditEvent, Blocked, Brief, Content, ContentResult, Fit, FitResult, Mode,
  ResearchResult, RunSource, StreamMsg, TraceStep,
} from "@/lib/types";
import { Timeline, ClaimList, ClaimEditor, Cites, cleanClaims } from "./components";

type Stage = "input" | "running" | "gate1" | "gate2" | "done";
type FitRow = Fit & { keep: boolean };

const STAGES: { id: Stage; label: string }[] = [
  { id: "input", label: "Inputs" },
  { id: "running", label: "Agents" },
  { id: "gate1", label: "Gate 1 · Fit" },
  { id: "gate2", label: "Gate 2 · Outreach" },
  { id: "done", label: "Package" },
];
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

  // run data
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [proposed, setProposed] = useState<Fit[]>([]);
  const [fits, setFits] = useState<FitRow[]>([]);
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  const [fitNote, setFitNote] = useState("");
  const [content, setContent] = useState<Content | null>(null);
  const [draft, setDraft] = useState<Content | null>(null);
  const [contentInfo, setContentInfo] = useState<{ warnings: string[]; driver: string }>({ warnings: [], driver: "" });
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [loadedFrom, setLoadedFrom] = useState<string | null>(null);
  const [fitsKeyAtContent, setFitsKeyAtContent] = useState<string | null>(null);

  // ui toggles
  const [editBrief, setEditBrief] = useState(false);
  const [editFits, setEditFits] = useState(false);
  const [editOutreach, setEditOutreach] = useState(false);
  const [showTrace, setShowTrace] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const demoCo = DEMO_COMPANIES.find((d) => d.id === demoId)!;
  const runCompany = source === "demo" ? demoCo.name : company.trim();
  const approved = fits.filter((f) => f.keep);
  const approvedKey = JSON.stringify(approved.map(fitKey));
  const fitsChanged = content !== null && fitsKeyAtContent !== approvedKey;
  const effectiveScripted = source === "demo" && (scriptedOnly || (status !== null && !status.llm));

  const log = (event: string, data?: unknown) => setAudit((a) => [...a, { at: now(), event, data }]);
  const addStep = (s: TraceStep) => setTrace((t) => [...t, s]);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => setStatus(null));
  }, []);

  // pick demo company -> set its suggested inputs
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
    if (push && typeof window !== "undefined") {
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
  useEffect(() => {
    if (busy) return;
    if ((stage === "gate1" && !brief) || ((stage === "gate2" || stage === "done") && !content) || (stage === "running" && !brief)) {
      setStageRaw(brief ? "gate1" : "input");
    }
  }, [stage, brief, content, busy]);

  // ---------------------------------------------------------- agent runs --
  const agentBody = () => ({ company: runCompany, demo: source === "demo", scriptedOnly: effectiveScripted });

  function fail(e: any) {
    setError({ msg: e?.message || String(e), rateLimited: !!e?.rateLimited });
    log("error", { message: e?.message });
  }

  async function runAgents() {
    if (!runCompany) return;
    setError(null);
    setTrace([]); setBrief(null); setFits([]); setProposed([]); setBlocked([]); setFitNote("");
    setContent(null); setDraft(null); setFitsKeyAtContent(null); setLoadedFrom(null);
    setEditBrief(false); setEditFits(false); setEditOutreach(false); setShowTrace(false);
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
    // approval-fatigue guard: low-confidence fits start UNticked
    setFits(f.fits.map((x) => ({ ...x, keep: x.confidence !== "low" })));
    setBlocked(f.blocked);
    setFitNote(f.note);
    setEditFits(false);
    log("fit.result", { proposed: f.fits.map((x) => [x.product, x.confidence]), blocked: f.blocked, note: f.note });
  }

  async function rerunFit() {
    if (!brief) return;
    setError(null);
    const b = { ...brief, engineering_challenges: cleanClaims(brief.engineering_challenges), recent_signals: cleanClaims(brief.recent_signals) };
    setBrief(b);
    log("fit.rerun", { briefEdited: true });
    setShowTrace(true);
    try { await matchProducts(b); } catch (e) { fail(e); } finally { setBusy(null); }
  }

  function gate1Decision() {
    const removed = proposed.filter((p) => !approved.some((a) => a.product === p.product)).map((p) => p.product);
    const edited = approved.filter((a) => {
      const orig = proposed.find((p) => p.product === a.product);
      return orig && fitKey(orig) !== fitKey(a);
    }).map((a) => a.product);
    return { approved: approved.map((a) => a.product), removed, edited };
  }

  async function approveFit() {
    if (approved.length === 0) { setError({ msg: "Keep at least one product.", rateLimited: false }); return; }
    log("gate1.approve", gate1Decision());
    if (content && !fitsChanged) { goTo("gate2"); return; }
    await draftContent();
  }

  async function draftContent() {
    setError(null);
    try {
      setBusy("Drafting the email and slide outline…");
      const c = await postJson<ContentResult>("/api/content", { company: runCompany, approvedFits: approved, scriptedOnly: effectiveScripted });
      setContent(c.content);
      setDraft(c.content);
      setContentInfo({ warnings: c.warnings, driver: c.driver });
      setFitsKeyAtContent(approvedKey);
      setEditOutreach(false);
      log("content.result", { driver: c.driver, warnings: c.warnings });
      setReached(3);
      goTo("gate2");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }

  function cleanContent(c: Content): Content {
    return {
      ...c,
      personas: c.personas.filter((p) => p.role.trim() || p.angle.trim()),
      slides: c.slides.map((s) => ({ ...s, bullets: clean(s.bullets) })),
    };
  }

  function outreachEdits(c: Content) {
    if (!draft) return {};
    return {
      emailEdited: c.email.subject !== draft.email.subject || c.email.body !== draft.email.body,
      slidesEdited: JSON.stringify(c.slides) !== JSON.stringify(cleanContent(draft).slides),
      personasEdited: JSON.stringify(c.personas) !== JSON.stringify(cleanContent(draft).personas),
    };
  }

  function approveOutreach() {
    if (!content) return;
    const c = cleanContent(content);
    setContent(c);
    setEditOutreach(false);
    log("gate2.approve", outreachEdits(c));
    setReached(4);
    goTo("done");
  }

  // ------------------------------------------------------ save / replay --
  const editStats = () => {
    const g1 = gate1Decision();
    const n = proposed.length || 1;
    return {
      fitsProposed: proposed.length,
      fitsRemoved: g1.removed.length,
      fitsEdited: g1.edited.length,
      sellerEditRate: Math.round(((g1.removed.length + g1.edited.length) / n) * 100),
      ...(content ? outreachEdits(content) : {}),
    };
  };

  function downloadRun() {
    const payload = {
      app: "portfolio-pitch-agent", version: 2, savedAt: now(), promptVersion: PROMPT_VERSION,
      source, scriptedOnly: effectiveScripted,
      inputs: { company: runCompany, mode, alreadyUsed, notes, demoId: source === "demo" ? demoId : undefined },
      trace, brief, proposedFits: proposed, fits, blocked, fitNote,
      draftContent: draft, content: content && cleanContent(content), contentInfo,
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
      if (d?.app !== "portfolio-pitch-agent" || d.version !== 2 || !d.brief) {
        throw new Error("This file isn't a saved run from this version of the app.");
      }
      setSource(d.source === "demo" ? "demo" : "live");
      if (d.inputs?.demoId) setDemoId(d.inputs.demoId);
      setCompany(d.inputs?.company || "");
      setMode(d.inputs?.mode || "new_prospect");
      setAlreadyUsed(d.inputs?.alreadyUsed || "");
      setNotes(d.inputs?.notes || "");
      setTrace(d.trace || []);
      setBrief({ industry: d.inputs?.industry || "unknown", ...d.brief });
      setProposed(d.proposedFits || []);
      setFits(d.fits || []);
      setBlocked(d.blocked || []);
      setFitNote(d.fitNote || "");
      setDraft(d.draftContent || null);
      setContent(d.content || null);
      setContentInfo(d.contentInfo || { warnings: [], driver: "" });
      setFitsKeyAtContent(d.content ? JSON.stringify((d.fits || []).filter((f: FitRow) => f.keep).map(fitKey)) : null);
      setAudit([...(d.audit || []), { at: now(), event: "run.loaded", data: { file: file.name } }]);
      setLoadedFrom(d.savedAt || file.name);
      setShowTrace(true);
      const r = Math.max(2, Math.min(4, d.reached ?? 2));
      setReached(r);
      goTo(r >= 4 && d.content ? "done" : r >= 3 && d.content ? "gate2" : "gate1");
    } catch (e: any) {
      setError({ msg: e?.message || "Could not read that file.", rateLimited: false });
    }
  }

  function reset() {
    setTrace([]); setBrief(null); setFits([]); setProposed([]); setBlocked([]); setFitNote("");
    setContent(null); setDraft(null); setFitsKeyAtContent(null); setAudit([]); setLoadedFrom(null);
    setEditBrief(false); setEditFits(false); setEditOutreach(false);
    setCompany(""); setNotes("");
    if (source === "live") setAlreadyUsed("");
    setReached(0);
    goTo("input");
  }

  async function copyEmail() {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(`Subject: ${content.email.subject}\n\n${content.email.body}`);
      setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { setError({ msg: "Couldn't copy — select the text and copy it manually.", rateLimited: false }); }
  }

  const updFit = (i: number, patch: Partial<FitRow>) => setFits(fits.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const isDemoRun = source === "demo";
  const stats = proposed.length ? editStats() : null;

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

      <nav className="stepper" style={{ ["--progress" as any]: `${(Math.min(reached, 4) / 4) * 100}%` }}>
        <div className="stepper-track"><div className="stepper-fill" /></div>
        {STAGES.map((s, i) => {
          const hasData = i === 0 || (i <= 2 ? !!brief : !!content);
          const can = i <= reached && !busy && hasData;
          return (
            <button key={s.id} type="button" disabled={!can} onClick={() => goTo(s.id)}
              className={`step ${stage === s.id ? "active" : ""} ${i < reached || (i === reached && stage !== s.id && hasData) ? "done" : ""}`}>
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
        <div className="notice slim">Replaying a saved run{isDemoRun ? " (simulated data)" : ""} — saved {new Date(loadedFrom).toLocaleString() || loadedFrom}. Nothing here was re-run.</div>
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
                  <button className={!scriptedOnly ? "on" : ""} onClick={() => setScriptedOnly(false)} disabled={status !== null && !status.llm}>
                    LLM decides (falls back to script)
                  </button>
                  <button className={scriptedOnly || (status !== null && !status.llm) ? "on" : ""} onClick={() => setScriptedOnly(true)}>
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
          <>
            {busy?.startsWith("Fit") ? (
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
                  <p className="muted">Tick what you'll pitch. <strong>Low-confidence matches start unticked</strong> — look before you include them.</p>
                  {fitNote && <p className="muted small">Agent note: {fitNote}</p>}
                  {blocked.length > 0 && (
                    <div className="notice slim">
                      Blocked by code checks: {blocked.map((b) => `${b.product} (${b.reason})`).join(" · ")}
                    </div>
                  )}
                  {fits.length === 0 ? (
                    <p className="muted">No supported products. Edit the brief and re-run matching, or run again with notes.</p>
                  ) : (
                    <div className="fit-list">
                      {fits.map((f, i) => (
                        <div key={f.product} className={`fit ${f.keep ? "" : "off"}`}>
                          <label className="fit-check">
                            <input type="checkbox" checked={f.keep} onChange={() => updFit(i, { keep: !f.keep })} />
                          </label>
                          <div className="fit-main">
                            <div className="fit-top">
                              <strong>{f.product}</strong>
                              {editFits ? (
                                <select className="cell" style={{ width: "auto" }} value={f.confidence}
                                  onChange={(e) => updFit(i, { confidence: e.target.value as Fit["confidence"] })}>
                                  <option value="high">high</option><option value="medium">medium</option><option value="low">low</option>
                                </select>
                              ) : <span className={`pill ${f.confidence}`}>{f.confidence}</span>}
                              {editFits && <button className="secondary sm icon" title="Remove" onClick={() => setFits(fits.filter((_, j) => j !== i))}>✕</button>}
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
                      ))}
                    </div>
                  )}
                  {editFits && <p className="muted small">Products can’t be renamed — only real catalogue products pass the grounding check.</p>}
                  {fitsChanged && (
                    <div className="notice slim">You changed the approved fit since the outreach was drafted — approving will redraft it.</div>
                  )}
                  <div className="btns">
                    <button onClick={approveFit} disabled={approved.length === 0 || !!busy}>
                      {content && !fitsChanged ? "Continue to outreach ▶" : content ? "Approve & redraft ▶" : `Approve ${approved.length} product${approved.length === 1 ? "" : "s"} ▶`}
                    </button>
                    {fitsChanged && <button className="secondary" onClick={() => goTo("gate2")}>Keep existing draft ▶</button>}
                    <button className="secondary" onClick={rerunFit}>↻ Re-run matching</button>
                    <button className="secondary" onClick={() => goTo("input")}>◀ Inputs</button>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* ============================== GATE 2 ============================= */}
        {stage === "gate2" && (busy ? (
          <div className="card"><span className="spinner" />{busy}</div>
        ) : content && (
          <>
            <div className="card">
              <div className="cardhdr">
                <h2>Outreach draft — {runCompany}</h2>
                <div className="row">
                  {contentInfo.driver && contentInfo.driver !== "llm" && <span className="pill medium">{contentInfo.driver} draft</span>}
                  <button className="secondary sm" onClick={() => { if (editOutreach) setContent(cleanContent(content)); setEditOutreach(!editOutreach); }}>
                    {editOutreach ? "✓ Done" : "✎ Edit personas & slides"}
                  </button>
                </div>
              </div>
              {contentInfo.warnings.map((w, i) => <div key={i} className="notice slim">{w}</div>)}
              <p className="muted small">Written only from: {approved.map((a) => a.product).join(", ")}</p>

              <h3>Who to approach</h3>
              {editOutreach ? (
                <div className="reveal">
                  {content.personas.map((p, i) => (
                    <div className="editrow" key={i}>
                      <input type="text" value={p.role} placeholder="Role"
                        onChange={(e) => setContent({ ...content, personas: content.personas.map((x, j) => j === i ? { ...x, role: e.target.value } : x) })} />
                      <input type="text" value={p.angle} placeholder="Angle"
                        onChange={(e) => setContent({ ...content, personas: content.personas.map((x, j) => j === i ? { ...x, angle: e.target.value } : x) })} />
                      <button className="secondary sm icon" onClick={() => setContent({ ...content, personas: content.personas.filter((_, j) => j !== i) })}>✕</button>
                    </div>
                  ))}
                  <button className="secondary sm" onClick={() => setContent({ ...content, personas: [...content.personas, { role: "", angle: "" }] })}>+ Add persona</button>
                </div>
              ) : (
                <ul>{content.personas.map((p, i) => <li key={i}><strong>{p.role}</strong> — {p.angle}</li>)}</ul>
              )}

              <h3>Email</h3>
              <label>Subject</label>
              <input type="text" value={content.email.subject} onChange={(e) => setContent({ ...content, email: { ...content.email, subject: e.target.value } })} />
              <label>Body</label>
              <textarea style={{ minHeight: 220 }} value={content.email.body} onChange={(e) => setContent({ ...content, email: { ...content.email, body: e.target.value } })} />

              <h3>{content.slides.length}-slide pitch outline</h3>
              <div className="slides">
                {content.slides.map((s, i) => editOutreach ? (
                  <div className="slidebox" key={i}>
                    <div className="editrow">
                      <span className="muted small nowrap">Slide {i + 1}</span>
                      <input type="text" value={s.title} onChange={(e) => setContent({ ...content, slides: content.slides.map((x, j) => j === i ? { ...x, title: e.target.value } : x) })} />
                      <button className="secondary sm icon" disabled={i === 0} onClick={() => { const sl = [...content.slides]; [sl[i - 1], sl[i]] = [sl[i], sl[i - 1]]; setContent({ ...content, slides: sl }); }}>↑</button>
                      <button className="secondary sm icon" disabled={i === content.slides.length - 1} onClick={() => { const sl = [...content.slides]; [sl[i + 1], sl[i]] = [sl[i], sl[i + 1]]; setContent({ ...content, slides: sl }); }}>↓</button>
                      <button className="secondary sm icon" onClick={() => setContent({ ...content, slides: content.slides.filter((_, j) => j !== i) })}>✕</button>
                    </div>
                    <textarea value={toLines(s.bullets)} placeholder="One bullet per line"
                      onChange={(e) => setContent({ ...content, slides: content.slides.map((x, j) => j === i ? { ...x, bullets: fromLines(e.target.value) } : x) })} />
                  </div>
                ) : (
                  <div className="slide" key={i}>
                    <div className="slide-n">{i + 1}</div>
                    <div><strong>{s.title}</strong><ul>{clean(s.bullets).map((b, j) => <li key={j}>{b}</li>)}</ul></div>
                  </div>
                ))}
              </div>
              {editOutreach && <button className="secondary sm" onClick={() => setContent({ ...content, slides: [...content.slides, { title: "New slide", bullets: [] }] })}>+ Add slide</button>}
            </div>

            <div className="card gate">
              <div className="gatehdr">Gate 2 · approve the outreach</div>
              <p className="muted">Nothing is sent. Approving saves the package as a draft for you to send yourself.</p>
              <div className="btns">
                <button onClick={approveOutreach}>Approve & finish ✓</button>
                <button className="secondary" onClick={draftContent}>↻ Redraft</button>
                <button className="secondary" onClick={() => goTo("gate1")}>◀ Back to fit</button>
              </div>
            </div>
          </>
        ))}

        {/* ============================== DONE =============================== */}
        {stage === "done" && content && (
          <>
            <div className="card">
              <div className="done-head">
                <span className="check">✓</span>
                <div>
                  <h2 style={{ margin: 0 }}>Package approved</h2>
                  <p className="muted small" style={{ margin: 0 }}>Copy the email into your mail client — nothing is sent automatically.</p>
                </div>
              </div>
              <pre>{`Subject: ${content.email.subject}\n\n${content.email.body}`}</pre>
              <div className="btns">
                <button onClick={copyEmail}>{copied ? "✓ Copied" : "Copy email"}</button>
                <button className="secondary" onClick={downloadRun}>⇩ Download run + audit log</button>
                <button className="secondary" onClick={() => goTo("gate2")}>◀ Edit outreach</button>
                <button className="secondary" onClick={reset}>New run</button>
              </div>
            </div>
            {stats && (
              <div className="card">
                <h2>Audit summary</h2>
                <div className="stats">
                  <div><b>{trace.filter((t) => t.agent === "research" && (t.action === "search" || t.action === "fetch")).length}</b><span>research steps</span></div>
                  <div><b>{brief?.sources.length ?? 0}</b><span>sources cited</span></div>
                  <div><b>{stats.fitsProposed}</b><span>fits proposed</span></div>
                  <div><b>{blocked.length}</b><span>blocked by code</span></div>
                  <div><b>{stats.sellerEditRate}%</b><span>seller edit rate</span></div>
                  <div><b>2/2</b><span>human gates</span></div>
                </div>
                <p className="muted small">
                  Removed at Gate 1: {stats.fitsRemoved} · edited: {stats.fitsEdited}
                  {"emailEdited" in stats && ` · email ${stats.emailEdited ? "edited" : "unchanged"} at Gate 2`}.
                  The download contains every agent step, input, edit and approval with timestamps ({audit.length} audit events).
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
