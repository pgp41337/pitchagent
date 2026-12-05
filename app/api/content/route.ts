// POST /api/content — the content steps, from ONLY the seller-approved products.
//   { part: "personas" }                 -> who to approach
//   { part: "email",  persona }          -> first-touch email for the chosen persona
//   { part: "slides", persona }          -> meeting slide outline for that persona
// Every draft is checked in code for unapproved products.

import { NextRequest } from "next/server";
import { runPersonas, runEmail, runSlides } from "@/lib/agents/content";
import type { Fit, Persona } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { part, company, approvedFits, persona, scriptedOnly } = await req.json();
    const fits: Fit[] = Array.isArray(approvedFits) ? approvedFits : [];
    if (fits.length === 0) {
      return Response.json({ error: "at least one approved product is required" }, { status: 400 });
    }
    const co = String(company || "");
    const opts = { scriptedOnly: !!scriptedOnly };
    if (part === "personas") return Response.json(await runPersonas(co, fits, opts));
    const p = persona as Persona | undefined;
    if (!p?.role) return Response.json({ error: "choose a persona first" }, { status: 400 });
    const pp: Persona = { role: p.role, angle: p.angle || "", products: Array.isArray(p.products) ? p.products : [] };
    if (part === "email") return Response.json(await runEmail(co, fits, pp, opts));
    if (part === "slides") return Response.json(await runSlides(co, fits, pp, opts));
    return Response.json({ error: "unknown part" }, { status: 400 });
  } catch (e: any) {
    return Response.json({ error: e?.message || "content failed" }, { status: 500 });
  }
}
