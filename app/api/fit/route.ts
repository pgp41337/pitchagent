// POST /api/fit — the Fit Agent + deterministic checks. Streams each decision as NDJSON.

import { NextRequest } from "next/server";
import { runFit } from "@/lib/agents/fit";
import { streamRun } from "@/lib/stream";
import type { FitResult, Mode } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { company, brief, mode, alreadyUsed, industry, demo, scriptedOnly } = await req.json();
  if (!brief) return Response.json({ error: "brief is required" }, { status: 400 });
  return streamRun<FitResult>((emit) =>
    runFit(
      {
        company: String(company || ""),
        brief,
        mode: (mode as Mode) || "new_prospect",
        alreadyUsed: String(alreadyUsed || ""),
        industry: String(industry || ""),
        demo: !!demo,
        scriptedOnly: !!scriptedOnly,
      },
      emit
    )
  );
}
