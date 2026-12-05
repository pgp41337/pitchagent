// GET /api/status — which API keys are configured (never returns the keys).

import { hasLLM, models } from "@/lib/llm";
import { hasSearch } from "@/lib/tavily";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ llm: hasLLM(), search: hasSearch(), model: models()[0] });
}
