// The product catalogue (the "knowledge base"). These are REAL products.
// The fit agent may ONLY recommend products whose `name` appears here, and a
// code check (grounding gate) enforces that. To retarget to another company,
// replace this list. Verify each `url` before a graded demo.

export type ProductCard = {
  name: string;
  portfolio: "Synopsys EDA" | "Ansys simulation";
  domain: string;
  industries: string[];
  solves: string;
  roles: string;
  url: string;
};

export const CATALOGUE: ProductCard[] = [
  {
    name: "Ansys Fluent",
    portfolio: "Ansys simulation",
    domain: "fluids / CFD, thermal-fluids",
    industries: ["automotive", "EV", "aerospace", "energy", "electronics"],
    solves: "airflow, aerodynamics, cooling, combustion, battery thermal management",
    roles: "CFD engineer, thermal/fluids CAE lead",
    url: "https://www.ansys.com/products/fluids/ansys-fluent",
  },
  {
    name: "Ansys Mechanical",
    portfolio: "Ansys simulation",
    domain: "structural mechanics",
    industries: ["automotive", "EV", "aerospace", "industrial", "consumer"],
    solves: "stress, fatigue, durability, vibration, structural integrity",
    roles: "structural CAE engineer, mechanical engineering manager",
    url: "https://www.ansys.com/products/structures/ansys-mechanical",
  },
  {
    name: "Ansys LS-DYNA",
    portfolio: "Ansys simulation",
    domain: "explicit dynamics, crash & impact",
    industries: ["automotive", "EV", "aerospace", "defense"],
    solves: "crash safety, occupant safety, drop test, impact, airbag deployment",
    roles: "crash/safety CAE engineer, vehicle safety lead",
    url: "https://www.ansys.com/products/structures/ansys-ls-dyna",
  },
  {
    name: "Ansys Icepak",
    portfolio: "Ansys simulation",
    domain: "thermal, electronics cooling",
    industries: ["automotive electronics", "semiconductors", "consumer devices"],
    solves: "overheating of boards, chips and enclosures; electronics cooling",
    roles: "thermal engineer, hardware engineering manager",
    url: "https://www.ansys.com/products/electronics/ansys-icepak",
  },
  {
    name: "Ansys HFSS",
    portfolio: "Ansys simulation",
    domain: "high-frequency electromagnetics / RF",
    industries: ["automotive radar", "semiconductors", "telecom", "aerospace"],
    solves: "antenna design, radar, signal integrity, EMI/EMC, RF components",
    roles: "RF/EMC engineer, antenna design lead",
    url: "https://www.ansys.com/products/electronics/ansys-hfss",
  },
  {
    name: "Ansys Twin Builder",
    portfolio: "Ansys simulation",
    domain: "systems / digital twin",
    industries: ["automotive", "EV", "industrial", "energy"],
    solves: "system-level simulation, predictive maintenance, digital twins",
    roles: "systems engineer, digital twin / model-based design lead",
    url: "https://www.ansys.com/products/digital-twin/ansys-twin-builder",
  },
  {
    name: "Synopsys Fusion Compiler",
    portfolio: "Synopsys EDA",
    domain: "RTL-to-GDSII, synthesis + place & route",
    industries: ["semiconductor", "chip design", "SoC"],
    solves: "digital implementation; area/timing/power optimization for chips",
    roles: "physical design lead, digital implementation manager",
    url: "https://www.synopsys.com/implementation-and-signoff/physical-implementation/fusion-compiler.html",
  },
  {
    name: "Synopsys VCS",
    portfolio: "Synopsys EDA",
    domain: "functional verification / simulation",
    industries: ["semiconductor", "chip design", "SoC"],
    solves: "RTL/gate simulation; verifying chip behaviour before fabrication",
    roles: "verification lead, DV engineer",
    url: "https://www.synopsys.com/verification/simulation/vcs.html",
  },
  {
    name: "Synopsys PrimeTime",
    portfolio: "Synopsys EDA",
    domain: "static timing analysis / signoff",
    industries: ["semiconductor", "chip design", "SoC"],
    solves: "timing closure and signoff before tape-out",
    roles: "timing signoff lead, STA engineer",
    url: "https://www.synopsys.com/implementation-and-signoff/signoff/primetime.html",
  },
  {
    name: "Synopsys RedHawk-SC",
    portfolio: "Synopsys EDA",
    domain: "power integrity / multiphysics signoff",
    industries: ["semiconductor", "chip design", "advanced nodes"],
    solves: "power delivery, IR drop, electromigration, thermal-aware signoff",
    roles: "power integrity lead, physical signoff engineer",
    url: "https://www.synopsys.com/implementation-and-signoff/signoff/redhawk-sc.html",
  },
  {
    name: "Synopsys 3DIC Compiler",
    portfolio: "Synopsys EDA",
    domain: "multi-die / 3D IC design",
    industries: ["semiconductor", "advanced packaging", "HPC", "AI chips"],
    solves: "design and integration of multi-die / 3D stacked chips",
    roles: "advanced packaging lead, 3D IC architect",
    url: "https://www.synopsys.com/manufacturing/3dic-design/3dic-compiler.html",
  },
  {
    name: "Synopsys TestMAX",
    portfolio: "Synopsys EDA",
    domain: "design-for-test (DFT) / test",
    industries: ["semiconductor", "chip design", "automotive chips"],
    solves: "manufacturing test, fault coverage, test of safety-critical chips",
    roles: "DFT lead, test engineer",
    url: "https://www.synopsys.com/implementation-and-signoff/test-automation/testmax.html",
  },
];

export const PRODUCT_NAMES = CATALOGUE.map((c) => c.name);
export const cardByName = (n: string) => CATALOGUE.find((c) => c.name === n);

const shortName = (n: string) => n.replace(/^(ansys|synopsys)\s+/i, "");
const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// ---------------------------------------------------------------------------
// RETRIEVAL (the "R" in RAG). Lexical BM25 over the product cards. The Fit
// Agent calls this as a tool with its own queries; it only ever sees the
// cards that come back, never the whole catalogue.
// ---------------------------------------------------------------------------
const STOP = new Set(
  "a an and or the of for to in on with by from is are be at as their its they this that how simulation design".split(" ")
);
const stem = (t: string) => t.replace(/(ing|ies|es|s)$/, "");
const tokens = (s: string) =>
  norm(s).split(" ").filter((t) => t.length > 1 && !STOP.has(t)).map(stem);
const cardText = (c: ProductCard) =>
  [c.name, c.domain, c.industries.join(" "), c.solves, c.solves, c.roles].join(" ");
const DOCS = CATALOGUE.map((c) => tokens(cardText(c)));
const AVG_LEN = DOCS.reduce((a, d) => a + d.length, 0) / DOCS.length;
const DF = new Map<string, number>();
for (const d of DOCS) for (const t of new Set(d)) DF.set(t, (DF.get(t) || 0) + 1);

export function retrieve(query: string, k = 3): ProductCard[] {
  const q = [...new Set(tokens(query))];
  const N = DOCS.length, k1 = 1.4, b = 0.75;
  return DOCS.map((d, i) => {
    let score = 0;
    for (const t of q) {
      const tf = d.filter((x) => x === t).length;
      if (!tf) continue;
      const df = DF.get(t) || 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.length) / AVG_LEN)));
    }
    return { i, score };
  })
    .filter((s) => s.score > 0.5)
    .sort((a, b) => b.score - a.score)
    .filter((s, _, arr) => s.score >= arr[0].score * 0.45) // drop weak tail matches
    .slice(0, k)
    .map((s) => CATALOGUE[s.i]);
}

export function cardLine(c: ProductCard): string {
  return `- ${c.name} [${c.portfolio}] — domain: ${c.domain}; industries: ${c.industries.join(
    ", "
  )}; solves: ${c.solves}; buyer roles: ${c.roles}`;
}

// ---------------------------------------------------------------------------
// GROUNDING GATE — deterministic code, not the model. A product survives only
// if its name is EXACTLY a catalogue name (vendor prefix optional, case and
// punctuation ignored). No fuzzy or substring matching.
// ---------------------------------------------------------------------------
export function canonicalProduct(name: string): string | null {
  const n = norm(name);
  if (!n) return null;
  for (const p of PRODUCT_NAMES) if (norm(p) === n || norm(shortName(p)) === n) return p;
  return null;
}

// Catalogue products mentioned in a piece of text (used to check that the
// drafted email/slides only mention approved products).
const GENERIC_SHORT = new Set(["fluent", "mechanical"]); // ordinary English words
export function productsMentioned(text: string): string[] {
  const t = ` ${norm(text)} `;
  return PRODUCT_NAMES.filter((p) => {
    if (t.includes(` ${norm(p)} `)) return true;
    const s = norm(shortName(p));
    return !GENERIC_SHORT.has(s) && t.includes(` ${s} `);
  });
}
