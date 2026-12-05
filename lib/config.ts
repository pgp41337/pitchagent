// The ONLY company-specific settings. Swap these to point the agent at a
// different multi-product company. Nothing else hardcodes a company.

export const COMPANY = {
  name: "Synopsys + Ansys",
  productLines:
    "Synopsys EDA (chip design, verification, timing/power signoff) and " +
    "Ansys multiphysics simulation (structural, fluids, thermal, " +
    "electromagnetics, crash/safety, battery)",
  industries: ["automotive / EV", "semiconductor / chip design"],
};

export const MIN_FITS = 2;
export const MAX_FITS = 4;

// Agent budgets — the "hard cap on iterations" from the governance slide.
export const MAX_RESEARCH_STEPS = 5; // searches + page fetches the Research Agent may make
export const MAX_FIT_RETRIEVALS = 4; // catalogue retrievals the Fit Agent may make
export const MIN_SOURCES_FOR_SUFFICIENT = 3; // fewer cited sources than this => "evidence is thin"
export const AGENT_TIME_BUDGET_MS = 35_000; // stop looping early to stay inside Vercel's 60 s limit

export const PROMPT_VERSION = "2";
