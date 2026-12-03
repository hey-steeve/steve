import { expect, it } from "vitest";
import { parseObservation } from "@steve/shared";
import {
  loadDemoPatientMemory,
  toSharedObservations,
} from "./index.ts";
import type { FhirObservation, PatientMemory } from "./index.ts";

it("converts each seed report to valid shared observations that copy range and flag", () => {
  const memory = loadDemoPatientMemory();
  for (const report of memory.labReports) {
    const result = toSharedObservations(memory, report.id);
    if (!result.ok) throw new Error(`${report.id}: ${JSON.stringify(result.error)}`);
    expect(result.value).toHaveLength(report.result.length);
    for (const [index, shared] of result.value.entries()) {
      expect(parseObservation(shared)).toEqual({ ok: true, value: shared });
      const source = memory.labObservations.find(
        (item) => `Observation/${item.id}` === report.result[index]?.reference,
      );
      if (source === undefined) throw new Error("missing source");
      const range = source.referenceRange[0];
      expect(shared.id).toBe(source.id);
      expect(shared.code).toBe(source.code.coding[0].code);
      expect(shared.value).toBe(source.valueQuantity.value);
      expect(shared.unit).toBe(source.valueQuantity.code);
      expect(shared.effectiveAt).toBe(source.effectiveDateTime);
      expect(shared.flag).toBe(source.interpretation[0].coding[0].code);
      expect(shared.referenceRange).toEqual({
        ...(range.low === undefined ? {} : { low: range.low.value }),
        ...(range.high === undefined ? {} : { high: range.high.value }),
        ...(range.text === undefined ? {} : { text: range.text }),
      });
    }
  }
});

it("keeps the lab flag H for ldl-2025-09 at 126 under 130", () => {
  const result = toSharedObservations(loadDemoPatientMemory(), "bilan-2025-09");
  if (!result.ok) throw new Error("not ok");
  const ldl = result.value.find((item) => item.id === "ldl-2025-09");
  expect(ldl?.value).toBe(126);
  expect(ldl?.flag).toBe("H");
  expect(ldl?.referenceRange).toEqual({
    high: 130,
    text: "Valeur cible du laboratoire : moins de 130 mg/dL",
  });
});

function withFirst(change: (first: FhirObservation) => FhirObservation): PatientMemory {
  const memory = loadDemoPatientMemory();
  const [first, ...rest] = memory.labObservations;
  if (first === undefined) throw new Error("no observation");
  return { ...memory, labObservations: [change(first), ...rest] };
}

it.each([
  [
    "an empty unit code",
    (x: FhirObservation): FhirObservation => ({
      ...x,
      valueQuantity: { ...x.valueQuantity, code: "" },
    }),
    "unit",
  ],
  [
    "an empty LOINC code",
    (x: FhirObservation): FhirObservation => ({
      ...x,
      code: { ...x.code, coding: [{ ...x.code.coding[0], code: "" }] },
    }),
    "code",
  ],
])("returns ok false when the mapped value is invalid: %s", (_name, change, path) => {
  const result = toSharedObservations(withFirst(change), "bilan-2025-03");
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error.issues.map((issue) => issue.path)).toContain(path);
  }
});

it("returns ok false for an unknown report", () => {
  const result = toSharedObservations(loadDemoPatientMemory(), "nope");
  expect(result).toEqual({
    ok: false,
    error: { kind: "invalid", issues: [{ path: "reportId", message: "no such report" }] },
  });
});
