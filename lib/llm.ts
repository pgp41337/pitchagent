import { jsonrepair } from "jsonrepair";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export async function chat(system: string, user: string): Promise<string> {
  const key = process.env.GROQ_API_KEY;
  if (!key) {
    throw new Error("GROQ_API_KEY is not set. Add it in .env.local or Vercel env vars.");
  }
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 4000,
        reasoning_effort: "low",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      throw new Error(`Groq error ${res.status}: ${detail.slice(0, 300)}`);
    }
    const data = await res.json();
    const msg = data.choices?.[0]?.message;
    const content = (msg?.content || msg?.reasoning || "").trim();
    if (content) return content;
  }
  throw new Error("empty LLM response after retry — try GROQ_MODEL=openai/gpt-oss-120b");
}

export function extractJson<T = any>(text: string): T {
  if (!text) throw new Error("empty LLM response");
  let t = text.trim().replace(/^```(json)?/i, "").replace(/```$/i, "").trim();
  const s = t.indexOf("{");
  if (s !== -1) {
    let depth = 0, end = -1;
    for (let i = s; i < t.length; i++) {
      if (t[i] === "{") depth++;
      else if (t[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end !== -1) t = t.slice(s, end + 1);
  }
  try { return JSON.parse(t) as T; }
  catch { return JSON.parse(jsonrepair(t)) as T; }
}