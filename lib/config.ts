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
