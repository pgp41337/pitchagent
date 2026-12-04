"use client";

import { useState } from "react";
import { COMPANY } from "@/lib/config";
import type { Brief, Content, Fit, Mode } from "@/lib/types";

type Stage = "input" | "gate1" | "gate2" | "done";
type FitRow = Fit & { keep: boolean };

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

export default function Home() {
  const [stage, setStage] = useState<Stage>("input");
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

  async function runResearch() {
    setError(null);
    try {
      setLoading("Researching the company…");
      const r = await postJson<{ brief: Brief }>("/api/research", { company, notes });
      setBrief(r.brief);
      setLoading("Matching products to their challenges…");
      const f = await postJson<{ fits: Fit[]; blocked: string[] }>("/api/fit", {
        company, brief: r.brief, mode, alreadyUsed, industry,
      });
      setFits(f.fits.map((x) => ({ ...x, keep: true })));
      setBlocked(f.blocked || []);
      setStage("gate1");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  async function approveFit() {
    setError(null);
    const approved = fits.filter((f) => f.keep);
    if (approved.length === 0) { setError("Keep at least one product."); return; }
    try {
      setLoading("Drafting the email and slide outline…");
      const c = await postJson<{ content: Content }>("/api/content", {
        company, approvedFits: approved,
      });
      setContent(c.content);
      setStage("gate2");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(null);
    }
  }

  function downloadRun() {
    const payload = { company, industry, mode, alreadyUsed, brief,
      approvedFits: fits.filter((f) => f.keep), content };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pitch-${company.replace(/[^a-z0-9]+/gi, "-")}.json`;
    a.click();
  }

  function reset() {
    setStage("input"); setBrief(null); setFits([]); setBlocked([]);
    setContent(null); setError(null);
  }

  return (
    <div className="wrap">
      <h1>Portfolio Pitch Agent</h1>
      <p className="sub">
        {COMPANY.name} &nbsp;·&nbsp; agents research and propose; you decide what is
        pitched and sent
      </p>

      {error && <div className="error">⚠ {error}</div>}
      {loading && <div className="card"><span className="spinner" />{loading}</div>}

      {/* ---------------- INPUT ---------------- */}
      {stage === "input" && !loading && (
        <div className="card">
          <h2>1 · New run</h2>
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
          <div className="btns">
            <button onClick={runResearch} disabled={!company.trim()}>Run research ▶</button>
          </div>
        </div>
      )}

      {/* ---------------- GATE 1 ---------------- */}
      {stage === "gate1" && brief && !loading && (
        <>
          <div className="card">
            <h2>2 · Account brief — {company}</h2>
            <p>{brief.summary}</p>
            <h3>Likely engineering challenges</h3>
            <ul>{brief.engineering_challenges.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <h3>Signals</h3>
            <ul>{brief.recent_signals.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <h3>Sources</h3>
            <ul className="sources">
              {brief.sources.map((s, i) => (
                <li key={i}><a href={s} target="_blank" rel="noreferrer">{s}</a></li>
              ))}
            </ul>
          </div>

          <div className="card gate">
            <div className="gatehdr">Gate 1 · approve the product fit</div>
            <p className="muted">Untick any product you don’t want to pitch. Low confidence = look twice.</p>
            {blocked.length > 0 && (
              <div className="notice">Grounding gate blocked (not in catalogue): {blocked.join(", ")}</div>
            )}
            <table>
              <thead><tr><th>Keep</th><th>Product</th><th>Challenge</th><th>Conf.</th><th>Why / evidence</th></tr></thead>
              <tbody>
                {fits.map((f, i) => (
                  <tr key={i}>
                    <td><input type="checkbox" checked={f.keep}
                      onChange={() => setFits(fits.map((x, j) => j === i ? { ...x, keep: !x.keep } : x))} /></td>
                    <td><strong>{f.product}</strong></td>
                    <td>{f.challenge}</td>
                    <td><span className={`pill ${f.confidence}`}>{f.confidence}</span></td>
                    <td>{f.why}<br /><span className="muted">“{f.evidence}”</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="btns">
              <button onClick={approveFit}>Approve fit ▶</button>
              <button className="secondary" onClick={reset}>◀ Start over</button>
            </div>
          </div>
        </>
      )}

      {/* ---------------- GATE 2 ---------------- */}
      {stage === "gate2" && content && !loading && (
        <>
          <div className="card">
            <h2>3 · Outreach — {company}</h2>
            <h3>Who to approach</h3>
            <ul>{content.personas.map((p, i) => <li key={i}><strong>{p.role}</strong> — {p.angle}</li>)}</ul>
            <h3>Email (edit before you approve)</h3>
            <label>Subject</label>
            <input type="text" value={content.email.subject}
              onChange={(e) => setContent({ ...content, email: { ...content.email, subject: e.target.value } })} />
            <label>Body</label>
            <textarea style={{ minHeight: 200 }} value={content.email.body}
              onChange={(e) => setContent({ ...content, email: { ...content.email, body: e.target.value } })} />
            <h3>5-slide pitch outline</h3>
            {content.slides.map((s, i) => (
              <div key={i}>
                <strong>Slide {i + 1}: {s.title}</strong>
                <ul>{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
              </div>
            ))}
          </div>
          <div className="card gate">
            <div className="gatehdr">Gate 2 · approve the outreach</div>
            <p className="muted">Nothing is sent — approving saves the package as a draft for you to send.</p>
            <div className="btns">
              <button onClick={() => setStage("done")}>Approve & finish ✓</button>
              <button className="secondary" onClick={() => setStage("gate1")}>◀ Back to fit</button>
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
            <button onClick={downloadRun}>Download run (JSON)</button>
            <button className="secondary" onClick={reset}>New run</button>
          </div>
        </div>
      )}
    </div>
  );
}
