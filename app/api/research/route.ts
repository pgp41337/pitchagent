import { NextRequest, NextResponse } from "next/server";
import { chat, extractJson } from "@/lib/llm";
import { search } from "@/lib/tavily";
import { researchSystem } from "@/lib/prompts";
import type { Brief } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { company, notes } = await req.json();
    if (!company) return NextResponse.json({ error: "company is required" }, { status: 400 });

    const queries = [
      `${company} company overview products engineering`,
      `${company} technology OR R&D OR news 2026`,
    ];
    const results = (await Promise.all(queries.map((q) => search(q, 5)))).flat();
    console.error("[research] tavily snippet count:", results.length);

    const sourceBlob =
      results.map((s) => `- ${s.title} (${s.url}): ${s.content}`).join("\n") ||
      "(no web results — base the brief on what you reliably know about this well-known company, and keep sources empty)";

    const user = `Company: ${company}\n\nAnalyst notes: ${(notes || "").toString().trim() || "(none)"}\n\nWeb search snippets:\n${sourceBlob}`;
    const raw = await chat(researchSystem(), user);
    console.error("[research] raw brief output:\n", raw.slice(0, 800));

    const brief = extractJson<Brief>(raw);
    brief.summary = brief.summary || "";
    brief.business_lines = brief.business_lines || [];
    brief.products_built = brief.products_built || [];
    brief.engineering_challenges = brief.engineering_challenges || [];
    brief.recent_signals = brief.recent_signals || [];
    brief.sources = brief.sources && brief.sources.length ? brief.sources : results.map((r) => r.url).filter(Boolean);

    return NextResponse.json({ brief });
  } catch (e: any) {
    console.error("[research] ERROR:", e?.message);
    return NextResponse.json({ error: e?.message || "research failed" }, { status: 500 });
  }
}