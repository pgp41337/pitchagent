// CONTENT STEP — a fixed step, not an agent: one generation from the products
// the seller approved at Gate 1. If the LLM is unavailable (or in scripted demo
// mode), a deterministic template builds the package from the same inputs.
// Either way, code checks the draft never mentions an unapproved product.

import { chat, extractJson, hasLLM, LLMUnavailable } from "../llm";
import { contentSystem } from "../prompts";
import { cardByName, productsMentioned } from "../catalogue";
import { COMPANY } from "../config";
import type { Content, ContentResult, Fit } from "../types";

export async function runContent(
  company: string,
  fits: Fit[],
  opts: { scriptedOnly?: boolean } = {}
): Promise<ContentResult> {
  let content: Content;
  let driver: ContentResult["driver"] = "llm";
  const warnings: string[] = [];

  if (opts.scriptedOnly || !hasLLM()) {
    content = templateContent(company, fits);
    driver = opts.scriptedOnly ? "scripted" : "template";
  } else {
    try {
      const { text } = await chat(contentSystem(JSON.stringify(fits, null, 2)), `Company: ${company}`, { maxTokens: 2500 });
      const c = extractJson<Content>(text);
      content = {
        personas: Array.isArray(c.personas) ? c.personas : [],
        email: c.email || { subject: "", body: "" },
        slides: Array.isArray(c.slides) ? c.slides : [],
      };
    } catch (e) {
      if (!(e instanceof LLMUnavailable)) throw e;
      content = templateContent(company, fits);
      driver = "template";
      warnings.push(`LLM unavailable (${e.message}) — drafted from a template instead. Edit before sending.`);
    }
  }

  // Code check: the draft may only mention approved products.
  const approved = new Set(fits.map((f) => f.product));
  const text = [
    content.email.subject, content.email.body,
    ...content.slides.flatMap((s) => [s.title, ...s.bullets]),
    ...content.personas.flatMap((p) => [p.role, p.angle]),
  ].join("\n");
  const extra = productsMentioned(text).filter((p) => !approved.has(p));
  if (extra.length) warnings.push(`The draft mentions product(s) you did not approve: ${extra.join(", ")}. Remove them before approving.`);

  return { content, warnings, driver };
}

export function templateContent(company: string, fits: Fit[]): Content {
  const roles: { role: string; angle: string }[] = [];
  for (const f of fits) {
    const role = (cardByName(f.product)?.roles || "Engineering manager").split(",")[0].trim();
    if (!roles.some((r) => r.role.toLowerCase() === role.toLowerCase())) {
      roles.push({ role: role.charAt(0).toUpperCase() + role.slice(1), angle: f.challenge });
    }
  }
  const lead = fits[0];
  const list = fits.map((f) => `• ${f.product} — ${f.challenge.charAt(0).toLowerCase() + f.challenge.slice(1)}`).join("\n");
  return {
    personas: roles.slice(0, 3),
    email: {
      subject: `${company}: ${lead.challenge}`,
      body:
        `Hi [name],\n\n` +
        `I've been following ${company}${company.endsWith("s") ? "'" : "'s"} work, in particular: ${lead.evidence}\n\n` +
        `Teams working on similar problems use these tools from ${COMPANY.name}:\n${list}\n\n` +
        `Would a 30-minute technical conversation with one of our specialists be useful? ` +
        `Happy to work around your schedule.\n\nBest,\n[you]`,
    },
    slides: [
      { title: `${company}: engineering priorities`, bullets: fits.slice(0, 3).map((f) => f.challenge) },
      { title: "What we heard in your public signals", bullets: fits.slice(0, 3).map((f) => f.evidence) },
      { title: "Where we can help", bullets: fits.map((f) => `${f.product}: ${f.why || f.challenge}`) },
      { title: "How we would start", bullets: [`Scoping call on ${lead.challenge.toLowerCase()}`, "A focused pilot on one problem", "Joint review of results with your engineers"] },
      { title: "Next steps", bullets: ["Agree the pilot scope", "Nominate technical owners on both sides"] },
    ],
  };
}
