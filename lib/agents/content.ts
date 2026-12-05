// CONTENT STEPS — fixed steps, not agents: one generation each, from the
// products the seller approved at Gate 1.
//   personas -> the seller picks ONE -> email for that persona -> slides
// If the LLM is unavailable (or in scripted demo mode), deterministic templates
// build each part from the same inputs. Code checks every draft never mentions
// an unapproved product.

import { chat, extractJson, hasLLM, LLMUnavailable } from "../llm";
import { personasSystem, emailSystem, slidesSystem } from "../prompts";
import { cardByName, canonicalProduct, productsMentioned } from "../catalogue";
import { COMPANY } from "../config";
import type { Driver, Email, EmailResult, Fit, Persona, PersonasResult, Slide, SlidesResult } from "../types";

type Opts = { scriptedOnly?: boolean };

// Run the LLM, or the template when it isn't available.
async function generate<T>(
  system: string, user: string, parse: (raw: any) => T, template: () => T, opts: Opts
): Promise<{ value: T; driver: Driver; warnings: string[] }> {
  if (opts.scriptedOnly) return { value: template(), driver: "scripted", warnings: [] };
  if (!hasLLM()) return { value: template(), driver: "template", warnings: [] };
  try {
    const { text } = await chat(system, user, { maxTokens: 2000 });
    return { value: parse(extractJson(text)), driver: "llm", warnings: [] };
  } catch (e) {
    if (!(e instanceof LLMUnavailable)) throw e;
    return {
      value: template(), driver: "template",
      warnings: [`LLM unavailable (${e.message}) — drafted from a template instead. Edit before sending.`],
    };
  }
}

// Code check: drafts may only mention approved products.
function productCheck(text: string, fits: Fit[]): string[] {
  const approved = new Set(fits.map((f) => f.product));
  const extra = productsMentioned(text).filter((p) => !approved.has(p));
  return extra.length ? [`The draft mentions product(s) you did not approve: ${extra.join(", ")}. Remove them before approving.`] : [];
}

const possessive = (c: string) => `${c}${c.endsWith("s") ? "'" : "'s"}`;
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const forPersona = (fits: Fit[], p: Persona) => {
  const mine = fits.filter((f) => p.products.includes(f.product));
  return (mine.length ? mine : fits).slice().sort((a, b) => Number(b.lead) - Number(a.lead));
};
const personaText = (p: Persona) => `${p.role} — ${p.angle}\nTheir products: ${p.products.join(", ")}`;

// ------------------------------------------------------------- personas --
export async function runPersonas(company: string, fits: Fit[], opts: Opts = {}): Promise<PersonasResult> {
  const approved = fits.map((f) => f.product);
  const { value, driver, warnings } = await generate<Persona[]>(
    personasSystem(JSON.stringify(fits, null, 2)), `Company: ${company}`,
    (raw) => (Array.isArray(raw?.personas) ? raw.personas : []).map((p: any) => {
      const products = (Array.isArray(p?.products) ? p.products : [])
        .map((n: string) => canonicalProduct(n))
        .filter((n: string | null): n is string => !!n && approved.includes(n));
      return {
        role: String(p?.role || "").trim(),
        angle: String(p?.angle || "").trim(),
        products: products.length ? [...new Set<string>(products)] : approved,
      };
    }).filter((p: Persona) => p.role).slice(0, 3),
    () => templatePersonas(fits), opts
  );
  const personas = value.length ? value : templatePersonas(fits);
  return { personas, driver, warnings: [...warnings, ...productCheck(personas.map((p) => p.angle).join("\n"), fits)] };
}

export function templatePersonas(fits: Fit[]): Persona[] {
  const byRole = new Map<string, Persona>();
  for (const f of fits.slice().sort((a, b) => Number(b.lead) - Number(a.lead))) {
    const raw = (cardByName(f.product)?.roles || "Engineering manager").split(",")[0].trim();
    const role = raw.charAt(0).toUpperCase() + raw.slice(1);
    const p = byRole.get(role.toLowerCase());
    if (p) p.products.push(f.product);
    else byRole.set(role.toLowerCase(), { role, angle: f.challenge, products: [f.product] });
  }
  return [...byRole.values()].slice(0, 3);
}

// ---------------------------------------------------------------- email --
export async function runEmail(company: string, fits: Fit[], persona: Persona, opts: Opts = {}): Promise<EmailResult> {
  const { value, driver, warnings } = await generate<Email>(
    emailSystem(JSON.stringify(fits, null, 2), personaText(persona)), `Company: ${company}`,
    (raw) => ({ subject: String(raw?.subject || ""), body: String(raw?.body || "") }),
    () => templateEmail(company, fits, persona), opts
  );
  const email = value.body ? value : templateEmail(company, fits, persona);
  return { email, driver, warnings: [...warnings, ...productCheck(`${email.subject}\n${email.body}`, fits)] };
}

export function templateEmail(company: string, fits: Fit[], persona: Persona): Email {
  const mine = forPersona(fits, persona);
  const lead = mine[0];
  const list = mine.map((f) => `• ${f.product} — ${lc(f.challenge)}`).join("\n");
  return {
    subject: `${lead.challenge} at ${company}`,
    body:
      `Hi [name],\n\n` +
      `Given your work at ${company} (${persona.role}), you're likely close to this: ${lead.evidence}\n\n` +
      `Teams working on the same problem use these tools from ${COMPANY.name}:\n${list}\n\n` +
      `Would a 30-minute technical conversation with one of our specialists be useful? ` +
      `Happy to work around your schedule.\n\nBest,\n[you]`,
  };
}

// --------------------------------------------------------------- slides --
export async function runSlides(company: string, fits: Fit[], persona: Persona, opts: Opts = {}): Promise<SlidesResult> {
  const { value, driver, warnings } = await generate<Slide[]>(
    slidesSystem(JSON.stringify(fits, null, 2), personaText(persona)), `Company: ${company}`,
    (raw) => (Array.isArray(raw?.slides) ? raw.slides : []).map((s: any) => ({
      title: String(s?.title || ""),
      bullets: (Array.isArray(s?.bullets) ? s.bullets : []).map(String),
    })).filter((s: Slide) => s.title),
    () => templateSlides(company, fits, persona), opts
  );
  const slides = value.length ? value : templateSlides(company, fits, persona);
  return { slides, driver, warnings: [...warnings, ...productCheck(slides.flatMap((s) => [s.title, ...s.bullets]).join("\n"), fits)] };
}

export function templateSlides(company: string, fits: Fit[], persona: Persona): Slide[] {
  const mine = forPersona(fits, persona);
  const others = fits.filter((f) => !mine.includes(f));
  const lead = mine[0];
  return [
    { title: `${possessive(company)} priorities: ${persona.role}`, bullets: mine.slice(0, 3).map((f) => f.challenge) },
    { title: "What your public signals tell us", bullets: mine.slice(0, 3).map((f) => f.evidence) },
    { title: "Where we can help", bullets: mine.map((f) => `${f.product}: ${f.why || f.challenge}`) },
    { title: "How we would start", bullets: [`Scoping session on ${lc(lead.challenge)}`, "A focused pilot on one problem", "Joint review of results with your engineers"] },
    {
      title: "Next steps",
      bullets: ["Agree the pilot scope and success measures", ...(others.length ? [`Also relevant later: ${others.map((f) => f.product).join(", ")}`] : [])],
    },
  ];
}
