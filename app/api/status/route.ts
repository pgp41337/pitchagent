// GET /api/status — which API keys are configured (never returns the keys).

import { hasLLM, modelChain } from "@/lib/llm";
import { hasSearch } from "@/lib/tavily";

export const dynamic = "force-dynamic";

export async function GET() {
  const chain = await modelChain();
  // `models` = the models this key will actually try, in order (retired ones are filtered out)
  return Response.json({ llm: hasLLM(), search: hasSearch(), model: chain[0], models: chain });
}
