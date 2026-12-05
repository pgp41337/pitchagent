// Shared types used by the API routes and the UI.

export type Mode = "new_prospect" | "expansion";
export type RunSource = "live" | "demo";

// A source the Research Agent actually read. id 0 is reserved for the seller's notes.
export type Source = { id: number; title: string; url: string };

// Every factual statement in the brief carries the ids of the sources behind it.
// A claim with an empty `src` was typed in by the seller at Gate 1.
export type Claim = { text: string; src: number[] };

// One thing an agent (or a code check) did — streamed to the UI and kept in the audit log.
export type TraceStep = {
  agent: "research" | "fit" | "grounding" | "content" | "system";
  action: string; // search | fetch | finish | write-brief | retrieve | propose | check | fallback | retry
  input?: string;
  reason?: string;
  result?: string;
  driver?: "llm" | "code" | "scripted"; // who made this decision
  level?: "info" | "warn";
};

export type Brief = {
  industry: string; // inferred by the Research Agent from the evidence; seller can edit at Gate 1
  summary: Claim;
  business_lines: Claim[];
  products_built: Claim[];
  engineering_challenges: Claim[];
  recent_signals: Claim[];
  sources: Source[];
  evidence: "sufficient" | "thin";
  evidence_note: string;
  dropped_uncited: number; // claims removed by the citation check
};

export type Fit = {
  challenge: string;
  product: string;
  why: string;
  evidence: string; // the brief claim (verbatim) that justifies the match
  evidence_src: number[]; // the sources behind that claim
  confidence: "high" | "medium" | "low";
};

export type Blocked = { product: string; reason: string };

export type Persona = { role: string; angle: string };
export type Slide = { title: string; bullets: string[] };
export type Content = {
  personas: Persona[];
  email: { subject: string; body: string };
  slides: Slide[];
};

// What the streaming endpoints send, one JSON object per line.
export type StreamMsg<T> =
  | { type: "step"; step: TraceStep }
  | { type: "result"; data: T }
  | { type: "error"; message: string; rateLimited?: boolean };

export type ResearchResult = { brief: Brief };
export type FitResult = { fits: Fit[]; blocked: Blocked[]; note: string };
export type ContentResult = { content: Content; warnings: string[]; driver: "llm" | "template" | "scripted" };

// Client-side audit log entry (inputs, agent outputs, edits, approvals).
export type AuditEvent = { at: string; event: string; data?: unknown };
