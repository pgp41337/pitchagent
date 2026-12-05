// POST /api/research — the Research Agent. Streams each decision as NDJSON.

import { NextRequest } from "next/server";
import { runResearch } from "@/lib/agents/research";
import { streamRun } from "@/lib/stream";
import type { ResearchResult } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { company, notes, demo, scriptedOnly } = await req.json();
  if (!company || !String(company).trim()) {
    return Response.json({ error: "company is required" }, { status: 400 });
  }
  return streamRun<ResearchResult>(async (emit) => ({
    brief: await runResearch({ company: String(company), notes, demo: !!demo, scriptedOnly: !!scriptedOnly }, emit),
  }));
}
