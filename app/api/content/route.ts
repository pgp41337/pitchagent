// POST /api/content — the Content step. Drafts personas + email + slides from
// ONLY the seller-approved products, then checks the draft in code.

import { NextRequest } from "next/server";
import { runContent } from "@/lib/agents/content";
import type { Fit } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { company, approvedFits, scriptedOnly } = await req.json();
    const fits: Fit[] = Array.isArray(approvedFits) ? approvedFits : [];
    if (fits.length === 0) {
      return Response.json({ error: "at least one approved product is required" }, { status: 400 });
    }
    return Response.json(await runContent(String(company || ""), fits, { scriptedOnly: !!scriptedOnly }));
  } catch (e: any) {
    return Response.json({ error: e?.message || "content failed" }, { status: 500 });
  }
}
