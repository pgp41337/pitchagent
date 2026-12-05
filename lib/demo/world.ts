// DEMO MODE — a small simulated "internet" for two FICTIONAL companies.
// The agents use exactly the same loop code as live mode; only the tools point
// here instead of Tavily. Every URL uses the reserved `.example` domain so it
// can never be mistaken for a real page, and the UI labels these runs SIMULATED.
//
// Each company has a planted lead (a job post) that only shows up once the
// agent digs past the overview — the "leads emerge mid-task" moment from the deck.

import type { SearchResult } from "../tavily";

export type DemoPage = SearchResult & { key: string; full: string };

export type DemoCompany = {
  id: string;
  name: string;
  industry: string; // must match one of COMPANY.industries
  suggestedMode: "new_prospect" | "expansion";
  suggestedAlreadyUsed: string;
  blurb: string;
  pages: DemoPage[];
  script: {
    // What the scripted driver does when no LLM is available.
    research: { action: "search" | "fetch" | "finish"; input?: string; reason: string }[];
    brief: {
      summary: [string, string[]];
      business_lines: [string, string[]][];
      products_built: [string, string[]][];
      engineering_challenges: [string, string[]][];
      recent_signals: [string, string[]][];
      evidence_note: string;
    };
    fit: {
      retrievals: { query: string; reason: string }[];
      fits: {
        challenge: string; product: string; why: string; claim: number; confidence: "high" | "medium" | "low";
        recommend: "pitch" | "hold"; recommend_reason: string; lead?: boolean;
      }[];
      note: string;
    };
  };
};

const page = (key: string, url: string, title: string, full: string): DemoPage => ({
  key, url, title, full, content: full.slice(0, 420),
});

// ----------------------------------------------------------------------------
// 1. Voltara Motors — fictional EV maker (automotive, new prospect)
// ----------------------------------------------------------------------------
const VOLTARA: DemoCompany = {
  id: "voltara",
  name: "Voltara Motors",
  industry: "automotive / EV",
  suggestedMode: "new_prospect",
  suggestedAlreadyUsed: "",
  blurb: "Fictional EV maker · new prospect · planted lead: a battery thermal-runaway job post",
  pages: [
    page("about", "https://voltara-motors.example/about", "About Voltara Motors — electric SUVs and vans",
      "Voltara Motors designs and builds electric SUVs and light commercial vans. The company develops its battery packs in-house, using a cell-to-pack design, and assembles vehicles at its plant in Pune. Its line-up includes the Voltara Terra SUV and the Voltara Haul delivery van. Voltara also develops its own driver-assistance (ADAS) stack."),
    page("ridge", "https://news.example/autos/voltara-ridge-800v", "Voltara unveils Ridge SUV on new 800-volt platform",
      "Voltara Motors announced the Ridge, a mid-size electric SUV built on a new 800-volt architecture that supports ultra-fast charging. The company said the Ridge would enter production in 2027 and use a larger cell-to-pack battery with a target of 10-80% charge in 18 minutes. Executives said fast-charging heat management was the hardest engineering problem on the programme."),
    page("job-thermal", "https://careers.voltara-motors.example/jobs/cae-battery-thermal", "Job: Senior CAE Engineer — Battery Thermal Runaway",
      "Voltara Motors is hiring a Senior CAE Engineer, Battery Thermal Runaway. You will simulate thermal propagation between cells in our cell-to-pack battery, design cold-plate cooling for 800 V fast charging, and correlate CFD models with abuse-test data. Experience with CFD and conjugate heat transfer required. You will work with the pack structures team on venting and enclosure design."),
    page("job-radar", "https://careers.voltara-motors.example/jobs/radar-integration", "Job: Radar Integration Engineer — ADAS",
      "Voltara is hiring a Radar Integration Engineer for its in-house ADAS programme. The role covers packaging 77 GHz corner radars behind painted bumper fascias, managing radome attenuation, and resolving EMI/EMC issues in the vehicle harness. Experience with electromagnetic simulation preferred."),
    page("recall", "https://news.example/autos/voltara-haul-recall", "Voltara recalls 3,200 Haul vans over battery enclosure cracks",
      "Voltara Motors is recalling 3,200 Haul delivery vans after reports of cracks in the battery enclosure mounting brackets, which the company traced to vibration fatigue on rough roads. Voltara said it would redesign the brackets and extend durability validation for the Ridge programme."),
    page("safety", "https://voltara-motors.example/news/safety-centre", "Voltara opens crash and safety centre, targets 5-star ratings",
      "Voltara Motors opened a crash and safety test centre and said it is targeting five-star ratings for the Ridge. The company said it wants to cut the number of physical crash prototypes by moving more side-impact and battery-intrusion testing into simulation."),
  ],
  script: {
    research: [
      { action: "search", input: "Voltara Motors company products", reason: "Start with what the company builds." },
      { action: "search", input: "Voltara Motors engineering jobs hiring", reason: "Job posts reveal the engineering problems they are staffing for." },
      { action: "fetch", input: "https://careers.voltara-motors.example/jobs/cae-battery-thermal", reason: "The thermal-runaway job post is a strong lead — read it in full." },
      { action: "search", input: "Voltara recall durability crash safety", reason: "Check whether structural durability and crash safety are also live problems." },
      { action: "finish", reason: "Evidence now covers products, thermal, structural and ADAS challenges." },
    ],
    brief: {
      summary: ["Voltara Motors builds electric SUVs and commercial vans with in-house cell-to-pack batteries and its own ADAS stack. Its next programme, the Ridge SUV, moves to an 800-volt fast-charging platform in 2027.", ["about", "ridge"]],
      business_lines: [["Electric SUVs (Terra, upcoming Ridge)", ["about", "ridge"]], ["Electric light commercial vans (Haul)", ["about"]]],
      products_built: [["In-house cell-to-pack battery packs", ["about", "job-thermal"]], ["In-house ADAS stack with 77 GHz corner radars", ["about", "job-radar"]]],
      engineering_challenges: [
        ["Thermal propagation and cold-plate cooling in the cell-to-pack battery under 800 V fast charging", ["ridge", "job-thermal"]],
        ["Vibration fatigue in battery enclosure brackets (led to a 3,200-van recall)", ["recall"]],
        ["Packaging 77 GHz radars behind bumper fascias; radome attenuation and EMI/EMC", ["job-radar"]],
        ["Cutting physical crash prototypes for side-impact and battery-intrusion tests", ["safety"]],
      ],
      recent_signals: [
        ["Hiring a Senior CAE Engineer for battery thermal runaway — thermal simulation is a staffed priority", ["job-thermal"]],
        ["Recall of 3,200 Haul vans; durability validation being extended for Ridge", ["recall"]],
        ["New crash and safety centre targeting five-star ratings", ["safety"]],
      ],
      evidence_note: "Strong: company pages, two job posts and two news items.",
    },
    fit: {
      retrievals: [
        { query: "battery thermal runaway cooling CFD", reason: "C1 is the most explicit, staffed problem." },
        { query: "vibration fatigue durability structural", reason: "C2 — the recall points to structural durability." },
        { query: "radar antenna EMI EMC", reason: "C3 — radar packaging and EMC." },
        { query: "crash safety impact simulation", reason: "C4 — fewer physical crash prototypes." },
      ],
      fits: [
        { challenge: "Battery thermal propagation and fast-charge cooling", product: "Ansys Fluent", why: "CFD and conjugate heat transfer for cold-plate cooling and thermal propagation.", claim: 0, confidence: "high", recommend: "pitch", recommend_reason: "Directly named in the Ridge launch and backed by a staffed thermal-runaway role.", lead: true },
        { challenge: "Battery enclosure vibration fatigue", product: "Ansys Mechanical", why: "Fatigue and vibration analysis of the brackets that failed in the field.", claim: 1, confidence: "high", recommend: "pitch", recommend_reason: "A 3,200-van recall makes durability validation urgent." },
        { challenge: "77 GHz radar behind bumper fascia", product: "Ansys HFSS", why: "Simulates radar antenna performance, radome attenuation and EMI/EMC.", claim: 2, confidence: "medium", recommend: "pitch", recommend_reason: "A live hiring need, though only one job post supports it." },
        { challenge: "Fewer physical crash prototypes", product: "Ansys LS-DYNA", why: "Explicit crash simulation for side-impact and battery-intrusion cases.", claim: 3, confidence: "medium", recommend: "hold", recommend_reason: "They just opened their own crash centre — lower urgency than thermal and durability; raise it in a later meeting." },
      ],
      note: "Four supported fits; holding back crash simulation for now.",
    },
  },
};

// ----------------------------------------------------------------------------
// 2. Nexacore Semiconductor — fictional AI-chip company (expansion mode)
// ----------------------------------------------------------------------------
const NEXACORE: DemoCompany = {
  id: "nexacore",
  name: "Nexacore Semiconductor",
  industry: "semiconductor / chip design",
  suggestedMode: "expansion",
  suggestedAlreadyUsed: "Synopsys VCS, Synopsys PrimeTime",
  blurb: "Fictional AI-chip company · expansion (already uses VCS + PrimeTime) · planted lead: a 3D-stack thermal job post",
  pages: [
    page("about", "https://nexacore.example/company", "Nexacore Semiconductor — AI inference accelerators",
      "Nexacore Semiconductor is a fabless chip company that designs AI inference accelerators for data centres. Its first product, the Nexa-1, shipped in 2025. The company is moving its roadmap to chiplets and advanced packaging."),
    page("x2", "https://news.example/chips/nexacore-x2-tapeout", "Nexacore tapes out Nexa-X2, a 3 nm multi-die accelerator",
      "Nexacore said it has taped out the Nexa-X2, a 3 nm accelerator made of four compute chiplets and stacked HBM on a silicon interposer. The company said power density on the compute dies roughly doubled compared with the Nexa-1."),
    page("job-thermal", "https://nexacore.example/careers/package-thermal", "Job: Package Thermal Engineer — 3D stacked die",
      "Nexacore is hiring a Package Thermal Engineer to model hotspots in 3D-stacked compute and HBM dies, evaluate heat spreaders and lids, and work with the board team on server airflow. Experience with electronics cooling simulation required."),
    page("job-pi", "https://nexacore.example/careers/power-integrity-lead", "Job: Power Integrity Lead — 3 nm",
      "Nexacore is looking for a Power Integrity Lead to own IR drop and electromigration signoff on 3 nm chiplets, including thermal-aware power analysis across the multi-die stack."),
    page("auto", "https://news.example/chips/nexacore-automotive", "Nexacore enters automotive with ADAS inference chip",
      "Nexacore announced an automotive variant of its accelerator for ADAS, targeting ISO 26262 functional safety. The company said in-field test and high fault coverage would be required for the safety-critical chip."),
    page("serdes", "https://nexacore.example/blog/112g-links", "Engineering blog: signal integrity on our 112G die-to-die links",
      "Our engineering blog describes challenges with signal integrity and crosstalk on 112G SerDes and die-to-die links across the interposer, and the electromagnetic modelling needed to close them."),
  ],
  script: {
    research: [
      { action: "search", input: "Nexacore Semiconductor company products", reason: "Start with what the company builds." },
      { action: "search", input: "Nexacore Nexa-X2 chiplet tape-out", reason: "The roadmap mentions chiplets — find the details." },
      { action: "search", input: "Nexacore careers thermal power integrity", reason: "Multi-die + higher power density suggests thermal and power problems; check hiring." },
      { action: "fetch", input: "https://nexacore.example/careers/package-thermal", reason: "The 3D-stack thermal job post is a strong lead — read it in full." },
      { action: "finish", reason: "Evidence covers products, multi-die, thermal, power integrity and the automotive move." },
    ],
    brief: {
      summary: ["Nexacore Semiconductor is a fabless designer of AI inference accelerators for data centres. Its new Nexa-X2 is a 3 nm multi-die design with stacked HBM, and it is entering automotive ADAS.", ["about", "x2", "auto"]],
      business_lines: [["Data-centre AI inference accelerators", ["about"]], ["Automotive ADAS inference chips (new)", ["auto"]]],
      products_built: [["Nexa-1 accelerator (shipped 2025)", ["about"]], ["Nexa-X2: 3 nm, four chiplets + stacked HBM on an interposer", ["x2"]]],
      engineering_challenges: [
        ["Multi-die integration of four compute chiplets and HBM on a silicon interposer", ["x2"]],
        ["Hotspots in 3D-stacked dies as power density roughly doubled", ["x2", "job-thermal"]],
        ["IR drop, electromigration and thermal-aware power signoff at 3 nm", ["job-pi"]],
        ["ISO 26262 test and fault coverage for the automotive chip", ["auto"]],
      ],
      recent_signals: [
        ["Hiring a Package Thermal Engineer for 3D-stacked dies", ["job-thermal"]],
        ["Hiring a Power Integrity Lead for 3 nm signoff", ["job-pi"]],
        ["Entering automotive with an ISO 26262 ADAS chip", ["auto"]],
      ],
      evidence_note: "Strong: company pages, two job posts and two news items.",
    },
    fit: {
      retrievals: [
        { query: "multi-die 3D IC chiplet packaging", reason: "C1 — the X2 is a multi-die design." },
        { query: "chip thermal hotspot electronics cooling", reason: "C2 — 3D-stack hotspots, now being staffed." },
        { query: "power integrity IR drop electromigration", reason: "C3 — 3 nm power signoff." },
        { query: "test fault coverage safety-critical chips", reason: "C4 — ISO 26262 automotive chip." },
      ],
      fits: [
        { challenge: "Integrating four chiplets + HBM", product: "Synopsys 3DIC Compiler", why: "Designs and integrates multi-die / 3D-stacked systems.", claim: 0, confidence: "high", recommend: "pitch", recommend_reason: "The X2 tape-out is a four-chiplet design — multi-die integration is central to their roadmap." },
        { challenge: "3D-stack thermal hotspots", product: "Ansys Icepak", why: "Electronics cooling for stacked dies, lids and server airflow.", claim: 1, confidence: "high", recommend: "pitch", recommend_reason: "Power density doubled and they are hiring for exactly this problem.", lead: true },
        { challenge: "3 nm IR drop / EM signoff", product: "Synopsys RedHawk-SC", why: "Power integrity and thermal-aware signoff at advanced nodes.", claim: 2, confidence: "high", recommend: "pitch", recommend_reason: "A Power Integrity Lead role for 3 nm signoff is open now." },
        { challenge: "ISO 26262 test coverage", product: "Synopsys TestMAX", why: "DFT and fault coverage for safety-critical automotive chips.", claim: 3, confidence: "medium", recommend: "hold", recommend_reason: "The automotive chip is a new programme backed by one announcement — revisit once it ramps." },
      ],
      note: "Expansion mode: none overlap with VCS or PrimeTime; holding back test until the automotive programme ramps.",
    },
  },
};

export const DEMO_COMPANIES: DemoCompany[] = [VOLTARA, NEXACORE];
export const demoCompany = (idOrName: string) =>
  DEMO_COMPANIES.find((c) => c.id === idOrName || c.name.toLowerCase() === (idOrName || "").toLowerCase().trim());

// ---- simulated tools ----
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const stem = (t: string) => t.replace(/(ing|es|s)$/, "");
export function demoSearch(co: DemoCompany, query: string, k = 3): SearchResult[] {
  // the company's own name matches every page, so it carries no signal
  const nameTokens = new Set(norm(co.name).split(" "));
  const q = norm(query).split(" ").filter((t) => t.length > 2 && !nameTokens.has(t)).map(stem);
  const scored = co.pages.map((p) => {
    const hay = ` ${norm(p.title + " " + p.full)} `;
    const title = ` ${norm(p.title)} `;
    let s = 0;
    for (const t of q) {
      if (hay.includes(` ${t}`)) s += 1;
      if (title.includes(` ${t}`)) s += 1.5;
    }
    return { p, s };
  });
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map(({ p }) => ({ title: p.title, url: p.url, content: p.content }));
}

export function demoFetch(co: DemoCompany, url: string): SearchResult | null {
  const p = co.pages.find((x) => x.url === url.trim());
  return p ? { title: p.title, url: p.url, content: p.full } : null;
}
