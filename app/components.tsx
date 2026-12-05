"use client";

import { useEffect, useRef } from "react";
import type { Claim, Source, TraceStep } from "@/lib/types";

// ---------------------------------------------------------------- timeline --
const AGENT_LABEL: Record<TraceStep["agent"], string> = {
  research: "Research Agent",
  fit: "Fit Agent",
  grounding: "Grounding check",
  content: "Content step",
  system: "System",
};
const ACTION_ICON: Record<string, string> = {
  search: "⌕", fetch: "⇣", finish: "■", "write-brief": "✎", retrieve: "◫",
  propose: "➜", check: "✓", fallback: "↯", retry: "↻", info: "i",
};

export function Timeline({ steps: all, running, label }: { steps: TraceStep[]; running?: boolean; label?: string }) {
  // System notes (fallbacks, retries, mode info) stay in the audit log but aren't shown on screen.
  const steps = all.filter((s) => s.agent !== "system");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (running) end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [steps.length, running]);
  return (
    <ol className="timeline">
      {steps.map((s, i) => (
        <li key={i} className={`tl-item ${s.agent} ${s.level === "warn" ? "warn" : ""}`}>
          <span className="tl-dot">{ACTION_ICON[s.action] || "•"}</span>
          <div className="tl-body">
            <div className="tl-head">
              <span className="tl-agent">{AGENT_LABEL[s.agent]}</span>
              <span className="tl-action">{s.action}</span>
              {s.driver && <span className={`tl-driver ${s.driver}`}>{s.driver === "llm" ? "LLM decided" : s.driver === "code" ? "code" : "scripted"}</span>}
            </div>
            {s.input && <div className="tl-input">{s.action === "fetch" ? s.input : `“${s.input}”`}</div>}
            {s.reason && <div className="tl-reason">{s.reason}</div>}
            {s.result && <div className="tl-result">{s.result}</div>}
          </div>
        </li>
      ))}
      {running && (
        <li className="tl-item pending">
          <span className="tl-dot"><span className="spinner tiny" /></span>
          <div className="tl-body"><div className="tl-reason">{label || "Thinking…"}</div></div>
        </li>
      )}
      <div ref={end} />
    </ol>
  );
}

// --------------------------------------------------------------- citations --
export function Cites({ src, sources }: { src: number[]; sources: Source[] }) {
  if (!src.length) return <span className="cite seller" title="Added or edited by the seller">seller</span>;
  return (
    <>
      {src.map((id) => {
        const s = sources.find((x) => x.id === id);
        if (!s) return null;
        return s.url ? (
          <a key={id} className="cite" href={s.url} target="_blank" rel="noreferrer" title={s.title}>{id}</a>
        ) : (
          <span key={id} className="cite" title={s.title}>notes</span>
        );
      })}
    </>
  );
}

export function ClaimList({ claims, sources }: { claims: Claim[]; sources: Source[] }) {
  const xs = claims.filter((c) => c.text.trim());
  if (!xs.length) return <p className="muted small">Nothing with a citation.</p>;
  return (
    <ul className="claims">
      {xs.map((c, i) => (
        <li key={i}>{c.text} <Cites src={c.src} sources={sources} /></li>
      ))}
    </ul>
  );
}

// Edit claims one-per-line; existing lines keep their citations, new lines are "seller".
export function ClaimEditor({ label, claims, onChange }: { label: string; claims: Claim[]; onChange: (c: Claim[]) => void }) {
  return (
    <>
      <label>{label} (one per line)</label>
      <textarea
        style={{ minHeight: 110 }}
        value={claims.map((c) => c.text).join("\n")}
        onChange={(e) => onChange(e.target.value.split("\n").map((text, i) => ({ text, src: claims[i]?.src ?? [] })))}
      />
    </>
  );
}

export const cleanClaims = (cs: Claim[]) => cs.map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text);
