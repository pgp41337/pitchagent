// Shared types used by the API routes and the UI.

export type Brief = {
  summary: string;
  business_lines: string[];
  products_built: string[];
  engineering_challenges: string[];
  recent_signals: string[];
  sources: string[];
};

export type Fit = {
  challenge: string;
  product: string;
  why: string;
  evidence: string; // a specific fact from the brief that justifies the match
  confidence: "high" | "medium" | "low";
};

export type Persona = { role: string; angle: string };
export type Slide = { title: string; bullets: string[] };
export type Content = {
  personas: Persona[];
  email: { subject: string; body: string };
  slides: Slide[];
};

export type Mode = "new_prospect" | "expansion";
