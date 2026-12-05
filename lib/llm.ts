import { jsonrepair } from "jsonrepair";

// Groq client with the resilience layer:
//  - on 429 (rate limit) wait the suggested time and retry,
//  - then fall back to the next model (Groq limits are per model),
//  - throw LLMUnavailable if every model is exhausted, so callers can degrade.

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export class LLMUnavailable extends Error {
  rateLimited: boolean;
  constructor(msg: string, rateLimited: boolean) {
    super(msg);
    this.rateLimited = rateLimited;
  }
}

export function models(): string[] {
  const primary = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  const fallbacks = (process.env.GROQ_FALLBACK_MODELS || "llama-3.3-70b-versatile,llama-3.1-8b-instant")
    .split(",").map((m) => m.trim()).filter(Boolean);
  return [primary, ...fallbacks.filter((m) => m !== primary)];
}

export const hasLLM = () => !!process.env.GROQ_API_KEY;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ChatInfo = { model: string; retries: number };

export async function chat(
  system: string,
  user: string,
  opts: { onRetry?: (msg: string) => void; maxTokens?: number } = {}
): Promise<{ text: string; info: ChatInfo }> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new LLMUnavailable("GROQ_API_KEY is not set", false);

  let retries = 0;
  let sawRateLimit = false;
  let lastErr = "";
  for (const model of models()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(GROQ_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: opts.maxTokens ?? 2500,
            ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          }),
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e: any) {
        lastErr = `network/timeout: ${e?.message || e}`;
        retries++;
        continue;
      }

      if (res.status === 429) {
        sawRateLimit = true;
        const wait = Math.min(Number(res.headers.get("retry-after")) || 2, 6);
        lastErr = `rate limited on ${model}`;
        if (attempt === 0) {
          opts.onRetry?.(`Rate limited on ${model} — waiting ${wait}s and retrying`);
          retries++;
          await sleep(wait * 1000);
          continue;
        }
        opts.onRetry?.(`Still rate limited on ${model} — switching model`);
        break; // next model
      }
      if (res.status >= 500) {
        lastErr = `Groq ${res.status} on ${model}`;
        retries++;
        continue;
      }
      if (!res.ok) {
        const detail = await res.text();
        lastErr = `Groq ${res.status} on ${model}: ${detail.slice(0, 200)}`;
        break; // e.g. model not available — try next model
      }
      const data = await res.json();
      const msg = data.choices?.[0]?.message;
      const text = (msg?.content || "").trim();
      if (text) return { text, info: { model, retries } };
      lastErr = `empty response from ${model}`;
      retries++;
    }
  }
  throw new LLMUnavailable(
    sawRateLimit ? `Groq rate limit reached on every model (${lastErr})` : `LLM failed: ${lastErr}`,
    sawRateLimit
  );
}

export function extractJson<T = any>(text: string): T {
  if (!text) throw new Error("empty LLM response");
  let t = text.trim().replace(/^```(json)?/i, "").replace(/```$/i, "").trim();
  const s = t.indexOf("{");
  if (s !== -1) {
    let depth = 0, end = -1, inStr = false, esc = false;
    for (let i = s; i < t.length; i++) {
      const ch = t[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    t = end !== -1 ? t.slice(s, end + 1) : t.slice(s);
  }
  try { return JSON.parse(t) as T; }
  catch { return JSON.parse(jsonrepair(t)) as T; }
}
