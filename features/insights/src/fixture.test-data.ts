import type { Observation } from "@steve/shared";

const march25 = "2025-03-10T08:30:00+01:00";
const sept25 = "2025-09-15T08:15:00+02:00";
const march26 = "2026-03-10T08:30:00+01:00";
const ldlText = "Valeur cible du laboratoire : moins de 130 mg/dL";

function obs(
  id: string,
  code: string,
  effectiveAt: string,
  value: number,
  unit: string,
  referenceRange: Observation["referenceRange"],
  flag: Observation["flag"],
): Observation {
  return { id, code, value, unit, referenceRange, flag, effectiveAt };
}

/** Synthetic. Values copied from features/profile/src/demo-user.ts. Profile is not imported. */
export const peterParkerObservations: readonly Observation[] = [
  obs("hb-2025-03", "718-7", march25, 14.8, "g/dL", { low: 13, high: 17 }, "N"),
  obs("fer-2025-03", "2276-4", march25, 28, "ng/mL", { low: 30, high: 400 }, "L"),
  obs("glu-2025-03", "1558-6", march25, 92, "mg/dL", { low: 70, high: 100 }, "N"),
  obs("ldl-2025-03", "13457-7", march25, 138, "mg/dL", { high: 130, text: ldlText }, "H"),
  obs("tsh-2025-03", "3016-3", march25, 2.1, "m[IU]/L", { low: 0.4, high: 4 }, "N"),
  obs("hb-2025-09", "718-7", sept25, 14.6, "g/dL", { low: 13, high: 17 }, "N"),
  obs("fer-2025-09", "2276-4", sept25, 41, "ng/mL", { low: 30, high: 400 }, "N"),
  obs("ldl-2025-09", "13457-7", sept25, 126, "mg/dL", { high: 130, text: ldlText }, "H"),
  obs("tsh-2025-09", "3016-3", sept25, 2.4, "m[IU]/L", { low: 0.4, high: 4 }, "N"),
  obs("vitd-2025-09", "1989-3", sept25, 18, "ng/mL", { low: 30, high: 100 }, "L"),
  obs("hb-2026-03", "718-7", march26, 15, "g/dL", { low: 13, high: 17 }, "N"),
  obs("fer-2026-03", "2276-4", march26, 55, "ng/mL", { low: 30, high: 400 }, "N"),
  obs("glu-2026-03", "1558-6", march26, 104, "mg/dL", { low: 70, high: 100 }, "H"),
  obs("ldl-2026-03", "13457-7", march26, 118, "mg/dL", { high: 130, text: ldlText }, "N"),
  obs("tsh-2026-03", "3016-3", march26, 4.6, "m[IU]/L", { low: 0.4, high: 4 }, "H"),
];
