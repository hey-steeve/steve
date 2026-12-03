import {
  type ContractError,
  type Observation,
  type ParseResult,
  parseObservation,
} from "@steve/shared";
import type { FhirObservation, FhirReferenceRange } from "./fhir-observation.ts";
import type { PatientMemory } from "./memory.ts";

function invalid(path: string, message: string): ParseResult<never> {
  const error: ContractError = { kind: "invalid", issues: [{ path, message }] };
  return { ok: false, error };
}

/** Copies the lab range as given. Never compares the value with it. */
function copyRange(range: FhirReferenceRange) {
  return {
    ...(range.low === undefined ? {} : { low: range.low.value }),
    ...(range.high === undefined ? {} : { high: range.high.value }),
    ...(range.text === undefined ? {} : { text: range.text }),
  };
}

function toCandidate(observation: FhirObservation) {
  return {
    id: observation.id,
    code: observation.code.coding[0].code,
    value: observation.valueQuantity.value,
    unit: observation.valueQuantity.code,
    referenceRange: copyRange(observation.referenceRange[0]),
    flag: observation.interpretation[0].coding[0].code,
    effectiveAt: observation.effectiveDateTime,
  };
}

/**
 * Maps the observations of one report to shared Observations.
 * Range and flag are lab data: copied, never computed.
 * Every mapped value is checked by the shared contract.
 */
export function toSharedObservations(
  memory: PatientMemory,
  reportId: string,
): ParseResult<readonly Observation[]> {
  const report = memory.labReports.find((item) => item.id === reportId);
  if (report === undefined) {
    return invalid("reportId", "no such report");
  }
  const values: Observation[] = [];
  for (const [index, entry] of report.result.entries()) {
    const id = entry.reference.slice("Observation/".length);
    const observation = memory.labObservations.find((item) => item.id === id);
    if (observation === undefined) {
      return invalid(`result[${index}]`, "no such observation");
    }
    const parsed = parseObservation(toCandidate(observation));
    if (!parsed.ok) {
      return parsed;
    }
    values.push(parsed.value);
  }
  return { ok: true, value: values };
}
