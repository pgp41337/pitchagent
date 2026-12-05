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

const DEFAULT_FALLBACKS = "openai/gpt-oss-120b,llama-3.3-70b-versatile";

export function models(): string[] {
  const primary = process.env.GROQ_MODEL || "openai/gpt-oss-20b";
  const fallbacks = (process.env.GROQ_FALLBACK_MODELS || DEFAULT_FALLBACKS)
    .split(",").map((m) => m.trim()).filter(Boolean);
  return [primary, ...fallbacks.filter((m) => m !== primary)];
}

// Ask Groq which models this key can use, so fallbacks never hit a retired model.
// Cached per server instance; if the lookup fails we just try the configured list.
let available: Promise<Set<string> | null> | null = null;
function availableModels(key: string): Promise<Set<string> | null> {
  if (!available) {
    available = fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(5000),
    })
      .then(async (r) => (r.ok ? new Set<string>(((await r.json()).data || []).map((m: any) => m.id)) : null))
      .catch(() => null);
    available.then((s) => { if (!s) available = null; }); // retry the lookup next time
  }
  return available;
}

export async function modelChain(): Promise<string[]> {
  const key = process.env.GROQ_API_KEY;
  const all = models();
  if (!key) return all;
  const ok = await availableModels(key);
  if (!ok) return all;
  const usable = all.filter((m) => ok.has(m));
  return usable.length ? usable : all;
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
  const errors: string[] = []; // one entry per model, so the message shows every failure
  for (const model of await modelChain()) {
    const reasoning = model.startsWith("openai/gpt-oss");
    // reasoning models spend tokens thinking before they answer — give them room
    const maxTokens = Math.max(opts.maxTokens ?? 2500, reasoning ? 3000 : 1000);
    let err = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(GROQ_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: maxTokens,
            ...(reasoning ? { reasoning_effort: "low" } : {}),
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          }),
          signal: AbortSignal.timeout(25_000),
        });
      } catch (e: any) {
        err = `network/timeout (${e?.message || e})`;
        retries++;
        continue;
      }

      if (res.status === 429) {
        sawRateLimit = true;
        const wait = Math.min(Number(res.headers.get("retry-after")) || 2, 6);
        err = "rate limited";
        if (attempt === 0) {
          opts.onRetry?.(`Rate limited on ${model} — waiting ${wait}s and retrying`);
          retries++;
          await sleep(wait * 1000);
          continue;
        }
        opts.onRetry?.(`Still rate limited on ${model} — switching model`);
        break;
      }
      if (res.status >= 500) {
        err = `Groq ${res.status}`;
        retries++;
        continue;
      }
      if (!res.ok) {
        const detail = await res.text();
        let msg = detail.slice(0, 160);
        try { msg = JSON.parse(detail)?.error?.message || msg; } catch {}
        err = `${res.status} ${msg}`;
        break; // e.g. model not available — try the next model
      }
      const data = await res.json();
      const m = data.choices?.[0]?.message;
      // If a reasoning model ran out of tokens mid-answer, its reasoning often still holds the JSON.
      const text = (m?.content || "").trim() || (m?.reasoning || "").trim();
      if (text) return { text, info: { model, retries } };
      err = `empty response (finish_reason: ${data.choices?.[0]?.finish_reason || "?"})`;
      retries++;
    }
    errors.push(`${model}: ${err}`);
  }
  throw new LLMUnavailable(
    (sawRateLimit ? "Groq rate limit reached. " : "LLM failed. ") + errors.join(" · "),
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
