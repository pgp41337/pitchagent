import { NextRequest, NextResponse } from "next/server";
import { chat } from "@/lib/llm";
import { fitSystem } from "@/lib/prompts";
import { catalogueText, PRODUCT_NAMES } from "@/lib/catalogue";
import type { Fit, Mode } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

function canonical(name: string): string | null {
  const n = (name || "").toLowerCase().trim();
  for (const p of PRODUCT_NAMES) if (p.toLowerCase() === n) return p;
  for (const p of PRODUCT_NAMES) {
    const pl = p.toLowerCase();
    const short = pl.replace(/^ansys /, "").replace(/^synopsys /, "");
    if (n.includes(pl) || pl.includes(n) || n.includes(short)) return p;
  }
  return null;
}

function parseFits(raw: string): any[] {
  try {
    let t = raw.trim().replace(/^```(json)?/i, "").replace(/```$/i, "").trim();
    const o = JSON.parse(t);
    if (Array.isArray(o)) return o;
    if (o && Array.isArray(o.fits)) return o.fits;
  } catch {}
  const idx = raw.indexOf('"fits"');
  const start = idx !== -1 ? raw.lastIndexOf("{", idx) : raw.indexOf("{");
  if (start !== -1) {
    let depth = 0;
    for (let i = start; i < raw.length; i++) {
      if (raw[i] === "{") depth++;
      else if (raw[i] === "}") {
        depth--;
        if (depth === 0) {
          try {
            const o = JSON.parse(raw.slice(start, i + 1));
            if (Array.isArray(o.fits)) return o.fits;
          } catch {}
          break;
        }
      }
    }
  }
  return [];
}

export async function POST(req: NextRequest) {
  try {
    const { company, brief, mode, alreadyUsed, industry } = await req.json();
    if (!brief) return NextResponse.json({ error: "brief is required" }, { status: 400 });

    const system = fitSystem(catalogueText(), (mode as Mode) || "new_prospect", alreadyUsed || "", industry || "");
    const user = `Company: ${company}\n\nACCOUNT BRIEF:\n${JSON.stringify(brief, null, 2)}`;
    const raw = await chat(system, user);
    console.error("[fit] raw model output:\n", raw.slice(0, 1200));

    const rawFits = parseFits(raw) as Fit[];
    console.error("[fit] parsed fit count:", rawFits.length);

    const kept: Fit[] = [];
    const blocked: string[] = [];
    for (const f of rawFits) {
      const c = canonical(f.product);
      if (c) kept.push({ ...f, product: c });
      else blocked.push(f.product);
    }
    console.error("[fit] kept:", kept.length, "blocked:", blocked);

    return NextResponse.json({ fits: kept, blocked });
  } catch (e: any) {
    console.error("[fit] ERROR:", e?.message);
    return NextResponse.json({ error: e?.message || "fit failed" }, { status: 500 });
  }
}