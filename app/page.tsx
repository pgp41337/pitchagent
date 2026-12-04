"use client";

import { useEffect, useState } from "react";
import { COMPANY } from "@/lib/config";
import type { Brief, Content, Fit, Mode } from "@/lib/types";

type Stage = "input" | "gate1" | "gate2" | "done";
type FitRow = Fit & { keep: boolean };

const STAGES: { id: Stage; label: string }[] = [
  { id: "input", label: "Inputs" },
  { id: "gate1", label: "Brief & fit" },
  { id: "gate2", label: "Outreach" },
  { id: "done", label: "Package" },
];
const idx = (s: Stage) => STAGES.findIndex((x) => x.id === s);

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

// one item per line <-> string[]
const toLines = (xs: string[]) => xs.join("\n");
const fromLines = (s: string) => s.split("\n");
const clean = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);

export default function Home() {
  const [stage, setStageRaw] = useState<Stage>("input");
  const [reached, setReached] = useState(0); // furthest step unlocked
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // form
  const [company, setCompany] = useState("");
  const [industry, setIndustry] = useState(COMPANY.industries[0]);
  const [mode, setMode] = useState<Mode>("new_prospect");
  const [alreadyUsed, setAlreadyUsed] = useState("");
  const [notes, setNotes] = useState("");

  // data
  const [brief, setBrief] = useState<Brief | null>(null);
  const [fits, setFits] = useState<FitRow[]>([]);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [content, setContent] = useState<Content | null>(null);

  // snapshots, to know when downstream results are out of date
  const [inputsKeyAtRun, setInputsKeyAtRun] = useState<string | null>(null);
  const [fitsKeyAtContent, setFitsKeyAtContent] = useState<string | null>(null);

  // edit toggles
  const [editBrief, setEditBrief] = useState(false);
  const [editFits, setEditFits] = useState(false);
  const [editOutreach, setEditOutreach] = useState(false);
  const [copied, setCopied] = useState(false);

  const inputsKey = JSON.stringify({ company: company.trim(), industry, mode, alreadyUsed, notes });
  const approved = fits.filter((f) => f.keep);
  const fitsKey = JSON.stringify(approved.map(({ product, challenge, why, evidence }) => ({ product, challenge, why, evidence })));
  const inputsChanged = brief !== null && inputsKeyAtRun !== inputsKey;
  const fitsChanged = content !== null && fitsKeyAtContent !== fitsKey;

  // ---- navigation (also wires up the browser Back/Forward buttons) ----
  function goTo(s: Stage, push = true) {
    setError(null);
    setStageRaw(s);
    setReached((r) => Math.max(r, idx(s)));
    if (push) {
      const cur = new URLSearchParams(window.location.search).get("step") || "input";
      if (cur !== s) window.history.pushState(null, "", s === "input" ? window.location.pathname : `?step=${s}`);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  useEffect(() => {
    const stepFromUrl = (): Stage => {
      const s = new URLSearchParams(window.location.search).get("step") as Stage | null;
      return s && idx(s) >= 0 ? s : "input";
    };
    // a fresh page load has no data, so always start at step 1
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
    const onPop = () => setStageRaw(stepFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // if browser Back/Forward lands on a step whose data no longer exists, fall back
  useEffect(() => {
    if ((stage === "gate1" && !brief) || ((stage === "gate2" || stage === "done") && !content)) {
      setStageRaw(brief ? "gate1" : "input");
    }
  }, [stage, brief, content]);

  // ---- agent calls ----
  async function runResearch() {
    setError(null);
    try {
      setLoading("Researching the company…");
      const r = await postJson<{ brief: Brief }>("/api/research", { company, notes });
      setBrief(r.brief);
      setInputsKeyAtRun(inputsKey);
      await runFit(r.brief);
      // new research makes old outreach stale
      setContent(null); setFitsKeyAtContent(null);
      setReached(1);
      goTo("gate1");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function runFit(b: Brief) {
    setLoading("Matching products to their challenges…");
    const f = await postJson<{ fits: Fit[]; blocked: string[] }>("/api/fit", {
      company, brief: b, mode, alreadyUsed, industry,
    });
    setFits(f.fits.map((x) => ({ ...x, keep: true })));
    setBlocked(f.blocked || []);
    setEditFits(false);
  }

  async function rerunFit() {
    if (!brief) return;
    setError(null);
    try { await runFit(cleanBrief(brief)); } catch (e: any) { setError(e.message); } finally { setLoading(null); }
  }

  async function generateContent() {
    setError(null);
    if (approved.length === 0) { setError("Keep at least one product."); return; }
    try {
      setLoading("Drafting the email and slide outline…");
      const c = await postJson<{ content: Content }>("/api/content", { company, approvedFits: approved });
      setContent(c.content);
      setFitsKeyAtContent(fitsKey);
      setEditOutreach(false);
      setReached(2);
      goTo("gate2");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  function approveFit() {
    // reuse the existing draft (and the seller's edits) if the approved fit hasn't changed
    if (content && !fitsChanged) goTo("gate2");
    else generateContent();
  }

  // ---- helpers ----
  function cleanBrief(b: Brief): Brief {
    return {
      ...b,
      business_lines: clean(b.business_lines),
      products_built: clean(b.products_built),
      engineering_challenges: clean(b.engineering_challenges),
      recent_signals: clean(b.recent_signals),
    };
  }
  function cleanContent(c: Content): Content {
    return {
      ...c,
      personas: c.personas.filter((p) => p.role.trim() || p.angle.trim()),
      slides: c.slides.map((s) => ({ ...s, bullets: clean(s.bullets) })),
    };
  }
  const updFit = (i: number, patch: Partial<FitRow>) =>
    setFits(fits.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function downloadRun() {
    const payload = {
      company, industry, mode, alreadyUsed,
      brief: brief && cleanBrief(brief),
      approvedFits: approved,
      content: content && cleanContent(content),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pitch-${company.replace(/[^a-z0-9]+/gi, "-")}.json`;
    a.click();
  }

  async function copyEmail() {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(`Subject: ${content.email.subject}\n\n${content.email.body}`);
      setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { setError("Couldn't copy — select the text and copy it manually."); }
  }

  function reset() {
    setBrief(null); setFits([]); setBlocked([]); setContent(null);
    setInputsKeyAtRun(null); setFitsKeyAtContent(null);
    setEditBrief(false); setEditFits(false); setEditOutreach(false);
    setCompany(""); setAlreadyUsed(""); setNotes("");
    setReached(0);
    goTo("input");
  }

  return (
    <div className="wrap">
      <h1>Portfolio Pitch Agent</h1>
      <p className="sub">
        {COMPANY.name} &nbsp;·&nbsp; agents research and propose; you decide what is
        pitched and sent
      </p>

      {/* ---------------- STEPPER ---------------- */}
      <nav className="stepper">
        {STAGES.map((s, i) => {
          const can = i <= reached && !loading && (i === 0 || brief) && (i < 2 || content);
          return (
            <button key={s.id} type="button"
              className={`step ${stage === s.id ? "active" : ""} ${i <= reached ? "done" : ""}`}
              disabled={!can} onClick={() => goTo(s.id)}>
              <span className="num">{i + 1}</span>{s.label}
            </button>
          );
        })}
      </nav>

      {error && <div className="error">⚠ {error}</div>}
      {loading && <div className="card"><span className="spinner" />{loading}</div>}

      {/* ---------------- INPUT ---------------- */}
      {stage === "input" && !loading && (
        <div className="card">
          <h2>1 · {brief ? "Edit inputs" : "New run"}</h2>
          <label>Target company name</label>
          <input type="text" value={company} placeholder="e.g. Tata Motors"
            onChange={(e) => setCompany(e.target.value)} />
          <label>Target industry</label>
          <select value={industry} onChange={(e) => setIndustry(e.target.value)}>
            {COMPANY.industries.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
          <label>Mode</label>
          <div className="row">
            <span className="radio">
              <input type="radio" checked={mode === "new_prospect"}
                onChange={() => setMode("new_prospect")} /> new prospect
            </span>
            <span className="radio">
              <input type="radio" checked={mode === "expansion"}
                onChange={() => setMode("expansion")} /> expansion
            </span>
          </div>
          {mode === "expansion" && (
            <>
              <label>Products they already use (comma-separated)</label>
              <input type="text" value={alreadyUsed}
                placeholder="e.g. Synopsys VCS, Synopsys PrimeTime"
                onChange={(e) => setAlreadyUsed(e.target.value)} />
            </>
          )}
          <label>Optional notes (anything you already know)</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />

          {inputsChanged && (
            <div className="notice" style={{ marginTop: 16 }}>
              Inputs changed since the last run — re-run research to refresh the brief and fit.
              {content && " This will also clear the current outreach draft."}
            </div>
          )}
          <div className="btns">
            <button onClick={runResearch} disabled={!company.trim()}>
              {brief ? "↻ Re-run research ▶" : "Run research ▶"}
            </button>
            {brief && (
              <button className="secondary" onClick={() => goTo("gate1")}>
                {inputsChanged ? "Keep previous results ▶" : "Continue to fit ▶"}
              </button>
            )}
            {brief && <button className="secondary" onClick={reset}>Start fresh</button>}
          </div>
        </div>
      )}

      {/* ---------------- GATE 1 ---------------- */}
      {stage === "gate1" && brief && !loading && (
        <>
          <div className="card">
            <div className="cardhdr">
              <h2>2 · Account brief — {company}</h2>
              <button className="secondary sm" onClick={() => {
                if (editBrief) setBrief(cleanBrief(brief));
                setEditBrief(!editBrief);
              }}>{editBrief ? "✓ Done editing" : "✎ Edit brief"}</button>
            </div>

            {editBrief ? (
              <>
                <label>Summary</label>
                <textarea style={{ minHeight: 110 }} value={brief.summary}
                  onChange={(e) => setBrief({ ...brief, summary: e.target.value })} />
                <label>Likely engineering challenges (one per line)</label>
                <textarea style={{ minHeight: 120 }} value={toLines(brief.engineering_challenges)}
                  onChange={(e) => setBrief({ ...brief, engineering_challenges: fromLines(e.target.value) })} />
                <label>Signals (one per line)</label>
                <textarea style={{ minHeight: 100 }} value={toLines(brief.recent_signals)}
                  onChange={(e) => setBrief({ ...brief, recent_signals: fromLines(e.target.value) })} />
                <p className="muted small">Edited the challenges? Use “Re-run matching” below so the product fit uses your version.</p>
              </>
            ) : (
              <>
                <p>{brief.summary}</p>
                <h3>Likely engineering challenges</h3>
                <ul>{clean(brief.engineering_challenges).map((x, i) => <li key={i}>{x}</li>)}</ul>
                <h3>Signals</h3>
                <ul>{clean(brief.recent_signals).map((x, i) => <li key={i}>{x}</li>)}</ul>
              </>
            )}
            <h3>Sources</h3>
            <ul className="sources">
              {brief.sources.map((s, i) => (
                <li key={i}><a href={s} target="_blank" rel="noreferrer">{s}</a></li>
              ))}
            </ul>
          </div>

          <div className="card gate">
            <div className="cardhdr">
              <div className="gatehdr">Gate 1 · approve the product fit</div>
              <button className="secondary sm" onClick={() => setEditFits(!editFits)}>
                {editFits ? "✓ Done editing" : "✎ Edit rows"}
              </button>
            </div>
            <p className="muted">Untick any product you don’t want to pitch. Low confidence = look twice.</p>
            {blocked.length > 0 && (
              <div className="notice">Grounding gate blocked (not in catalogue): {blocked.join(", ")}</div>
            )}
            <table>
              <thead><tr><th>Keep</th><th>Product</th><th>Challenge</th><th>Conf.</th><th>Why / evidence</th>{editFits && <th></th>}</tr></thead>
              <tbody>
                {fits.map((f, i) => (
                  <tr key={i} className={f.keep ? "" : "dim"}>
                    <td><input type="checkbox" checked={f.keep} onChange={() => updFit(i, { keep: !f.keep })} /></td>
                    <td><strong>{f.product}</strong></td>
                    {editFits ? (
                      <>
                        <td><textarea className="cell" value={f.challenge}
                          onChange={(e) => updFit(i, { challenge: e.target.value })} /></td>
                        <td>
                          <select className="cell" value={f.confidence}
                            onChange={(e) => updFit(i, { confidence: e.target.value as Fit["confidence"] })}>
                            <option value="high">high</option>
                            <option value="medium">medium</option>
                            <option value="low">low</option>
                          </select>
                        </td>
                        <td><textarea className="cell" value={f.why}
                          onChange={(e) => updFit(i, { why: e.target.value })} />
                          <span className="muted small">“{f.evidence}”</span></td>
                        <td><button className="secondary sm icon" title="Remove row"
                          onClick={() => setFits(fits.filter((_, j) => j !== i))}>✕</button></td>
                      </>
                    ) : (
                      <>
                        <td>{f.challenge}</td>
                        <td><span className={`pill ${f.confidence}`}>{f.confidence}</span></td>
                        <td>{f.why}<br /><span className="muted">“{f.evidence}”</span></td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {editFits && <p className="muted small">Products can’t be renamed — the grounding gate only allows real catalogue products. Untick or remove instead.</p>}

            {fitsChanged && (
              <div className="notice" style={{ marginTop: 16 }}>
                You changed the approved fit since the outreach was drafted. Approving will
                redraft the email and slides (your earlier edits there will be replaced) — or
                go to the existing draft without changes.
              </div>
            )}
            <div className="btns">
              <button onClick={approveFit} disabled={approved.length === 0}>
                {content && !fitsChanged ? "Continue to outreach ▶" : content ? "Approve & redraft outreach ▶" : "Approve fit ▶"}
              </button>
              {fitsChanged && (
                <button className="secondary" onClick={() => goTo("gate2")}>Keep existing draft ▶</button>
              )}
              <button className="secondary" onClick={rerunFit}>↻ Re-run matching</button>
              <button className="secondary" onClick={() => goTo("input")}>◀ Edit inputs</button>
            </div>
          </div>
        </>
      )}

      {/* ---------------- GATE 2 ---------------- */}
      {stage === "gate2" && content && !loading && (
        <>
          <div className="card">
            <div className="cardhdr">
              <h2>3 · Outreach — {company}</h2>
              <button className="secondary sm" onClick={() => {
                if (editOutreach) setContent(cleanContent(content));
                setEditOutreach(!editOutreach);
              }}>{editOutreach ? "✓ Done editing" : "✎ Edit personas & slides"}</button>
            </div>

            <h3>Who to approach</h3>
            {editOutreach ? (
              <>
                {content.personas.map((p, i) => (
                  <div className="editrow" key={i}>
                    <input type="text" value={p.role} placeholder="Role"
                      onChange={(e) => setContent({ ...content, personas: content.personas.map((x, j) => j === i ? { ...x, role: e.target.value } : x) })} />
                    <input type="text" value={p.angle} placeholder="Angle"
                      onChange={(e) => setContent({ ...content, personas: content.personas.map((x, j) => j === i ? { ...x, angle: e.target.value } : x) })} />
                    <button className="secondary sm icon" title="Remove"
                      onClick={() => setContent({ ...content, personas: content.personas.filter((_, j) => j !== i) })}>✕</button>
                  </div>
                ))}
                <button className="secondary sm" onClick={() => setContent({ ...content, personas: [...content.personas, { role: "", angle: "" }] })}>+ Add persona</button>
              </>
            ) : (
              <ul>{content.personas.map((p, i) => <li key={i}><strong>{p.role}</strong> — {p.angle}</li>)}</ul>
            )}

            <h3>Email</h3>
            <label>Subject</label>
            <input type="text" value={content.email.subject}
              onChange={(e) => setContent({ ...content, email: { ...content.email, subject: e.target.value } })} />
            <label>Body</label>
            <textarea style={{ minHeight: 200 }} value={content.email.body}
              onChange={(e) => setContent({ ...content, email: { ...content.email, body: e.target.value } })} />

            <h3>{content.slides.length}-slide pitch outline</h3>
            {content.slides.map((s, i) => (
              editOutreach ? (
                <div className="slidebox" key={i}>
                  <div className="editrow">
                    <span className="muted small nowrap">Slide {i + 1}</span>
                    <input type="text" value={s.title}
                      onChange={(e) => setContent({ ...content, slides: content.slides.map((x, j) => j === i ? { ...x, title: e.target.value } : x) })} />
                    <button className="secondary sm icon" title="Move up" disabled={i === 0}
                      onClick={() => { const sl = [...content.slides]; [sl[i - 1], sl[i]] = [sl[i], sl[i - 1]]; setContent({ ...content, slides: sl }); }}>↑</button>
                    <button className="secondary sm icon" title="Move down" disabled={i === content.slides.length - 1}
                      onClick={() => { const sl = [...content.slides]; [sl[i + 1], sl[i]] = [sl[i], sl[i + 1]]; setContent({ ...content, slides: sl }); }}>↓</button>
                    <button className="secondary sm icon" title="Remove slide"
                      onClick={() => setContent({ ...content, slides: content.slides.filter((_, j) => j !== i) })}>✕</button>
                  </div>
                  <textarea value={toLines(s.bullets)} placeholder="One bullet per line"
                    onChange={(e) => setContent({ ...content, slides: content.slides.map((x, j) => j === i ? { ...x, bullets: fromLines(e.target.value) } : x) })} />
                </div>
              ) : (
                <div key={i}>
                  <strong>Slide {i + 1}: {s.title}</strong>
                  <ul>{clean(s.bullets).map((b, j) => <li key={j}>{b}</li>)}</ul>
                </div>
              )
            ))}
            {editOutreach && (
              <button className="secondary sm" onClick={() => setContent({ ...content, slides: [...content.slides, { title: "New slide", bullets: [] }] })}>+ Add slide</button>
            )}
          </div>
          <div className="card gate">
            <div className="gatehdr">Gate 2 · approve the outreach</div>
            <p className="muted">Nothing is sent — approving saves the package as a draft for you to send.</p>
            <div className="btns">
              <button onClick={() => { setContent(cleanContent(content)); setEditOutreach(false); setReached(3); goTo("done"); }}>Approve & finish ✓</button>
              <button className="secondary" onClick={generateContent}>↻ Redraft with AI</button>
              <button className="secondary" onClick={() => goTo("gate1")}>◀ Back to fit</button>
            </div>
          </div>
        </>
      )}

      {/* ---------------- DONE ---------------- */}
      {stage === "done" && content && (
        <div className="card">
          <h2>✓ Package approved</h2>
          <p className="muted">Copy the email into Gmail as a draft — nothing is sent automatically.</p>
          <pre>{`Subject: ${content.email.subject}\n\n${content.email.body}`}</pre>
          <div className="btns">
            <button onClick={copyEmail}>{copied ? "✓ Copied" : "Copy email"}</button>
            <button className="secondary" onClick={downloadRun}>Download run (JSON)</button>
            <button className="secondary" onClick={() => goTo("gate2")}>◀ Back to edit outreach</button>
            <button className="secondary" onClick={reset}>New run</button>
          </div>
        </div>
      )}
    </div>
  );
}
