// POST /api/content  —  the Content step. Drafts personas + email + slides
// from ONLY the seller-approved products.

import { NextRequest, NextResponse } from "next/server";
import { chat, extractJson } from "@/lib/llm";
import { contentSystem } from "@/lib/prompts";
import type { Content, Fit } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { company, approvedFits } = await req.json();
    const fits: Fit[] = Array.isArray(approvedFits) ? approvedFits : [];
    if (fits.length === 0) {
      return NextResponse.json(
        { error: "at least one approved product is required" },
        { status: 400 }
      );
    }

    const system = contentSystem(JSON.stringify(fits, null, 2));
    const user = `Company: ${company}`;
    const content = extractJson<Content>(await chat(system, user));

    content.personas = content.personas || [];
    content.email = content.email || { subject: "", body: "" };
    content.slides = content.slides || [];

    return NextResponse.json({ content });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "content failed" },
      { status: 500 }
    );
  }
}
