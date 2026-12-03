import { describe, expect, it } from "vitest";
import {
  FHIR_SYSTEMS,
  PatientMemoryParseError,
  createDemoPatientMemorySeed,
  loadDemoPatientMemory,
  parsePatientMemory,
} from "./index.ts";

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
  return value !== null && typeof value === "object";
}

function dig(root: unknown, ...keys: readonly (string | number)[]): unknown {
  return keys.reduce<unknown>((value, key) => {
    if (!isJson(value)) throw new Error(`no ${String(key)}`);
    return Reflect.get(value, key);
  }, root);
}

function obj(root: unknown, ...keys: readonly (string | number)[]): Json {
  const value = dig(root, ...keys);
  if (!isJson(value)) throw new Error("not an object");
  return value;
}

/** Seed with `change` applied to the first observation. */
function edit(change: (observation: Json) => void): Json {
  const seed: Json = structuredClone(createDemoPatientMemorySeed());
  change(obj(seed, "labObservations", 0));
  return seed;
}

function pathOf(input: unknown): string {
  try {
    parsePatientMemory(input);
  } catch (error) {
    if (error instanceof PatientMemoryParseError) return error.path;
    throw error;
  }
  throw new Error("expected a parse error");
}

const o = "labObservations[0]";

const malformed: readonly [string, (observation: Json) => void, string][] = [
  ["unknown key", (x) => Object.assign(x, { note: "x" }), `${o}.note`],
  ["own __proto__ key", (x) => Object.defineProperty(x, "__proto__", { value: 1, enumerable: true }), `${o}.__proto__`],
  ["missing key", (x) => Reflect.deleteProperty(x, "status"), `${o}.status`],
  ["wrong resourceType", (x) => Object.assign(x, { resourceType: "Patient" }), `${o}.resourceType`],
  ["wrong status", (x) => Object.assign(x, { status: "draft" }), `${o}.status`],
  ["bad id", (x) => Object.assign(x, { id: "a b" }), `${o}.id`],
  ["wrong category code", (x) => Object.assign(obj(x, "category", 0, "coding", 0), { code: "vital-signs" }), `${o}.category[0].coding[0].code`],
  ["category with two entries", (x) => Object.assign(x, { category: [obj(x, "category", 0), obj(x, "category", 0)] }), `${o}.category`],
  ["unlisted system URL", (x) => Object.assign(obj(x, "valueQuantity"), { system: "https://example.org/codes" }), `${o}.valueQuantity.system`],
  ["listed URL at the wrong position", (x) => Object.assign(obj(x, "valueQuantity"), { system: FHIR_SYSTEMS[0] }), `${o}.valueQuantity.system`],
  ["unlisted loinc system", (x) => Object.assign(obj(x, "code", "coding", 0), { system: "https://example.org/codes" }), `${o}.code.coding[0].system`],
  ["URL in a display", (x) => Object.assign(obj(x, "code", "coding", 0), { display: "voir https://example.org" }), `${o}.code.coding[0].display`],
  ["9-digit number in a text", (x) => Object.assign(obj(x, "code"), { text: "Ref 123456789" }), `${o}.code.text`],
  ["non-finite value", (x) => Object.assign(obj(x, "valueQuantity"), { value: Number.POSITIVE_INFINITY }), `${o}.valueQuantity.value`],
  ["flag h", (x) => Object.assign(obj(x, "interpretation", 0, "coding", 0), { code: "h" }), `${o}.interpretation[0].coding[0].code`],
  ["flag __proto__", (x) => Object.assign(obj(x, "interpretation", 0, "coding", 0), { code: "__proto__" }), `${o}.interpretation[0].coding[0].code`],
  ["flag constructor", (x) => Object.assign(obj(x, "interpretation", 0, "coding", 0), { code: "constructor" }), `${o}.interpretation[0].coding[0].code`],
  ["flag toString", (x) => Object.assign(obj(x, "interpretation", 0, "coding", 0), { code: "toString" }), `${o}.interpretation[0].coding[0].code`],
  ["empty range", (x) => Object.assign(x, { referenceRange: [{}] }), `${o}.referenceRange[0]`],
  ["low above high", (x) => Object.assign(obj(x, "referenceRange", 0, "low"), { value: 99 }), `${o}.referenceRange[0].low`],
  ["bound unit differs", (x) => Object.assign(obj(x, "referenceRange", 0, "low"), { unit: "mg/dL" }), `${o}.referenceRange[0].low.unit`],
  ["bound code differs", (x) => Object.assign(obj(x, "referenceRange", 0, "high"), { code: "mg/dL" }), `${o}.referenceRange[0].high.code`],
  ["unknown range key", (x) => Object.assign(obj(x, "referenceRange", 0), { age: 1 }), `${o}.referenceRange[0].age`],
  ["no offset", (x) => Object.assign(x, { effectiveDateTime: "2025-03-10T08:30:00" }), `${o}.effectiveDateTime`],
  ["30 Feb 2025", (x) => Object.assign(x, { effectiveDateTime: "2025-02-30T08:00:00+01:00" }), `${o}.effectiveDateTime`],
  ["29 Feb 2025", (x) => Object.assign(x, { effectiveDateTime: "2025-02-29T08:00:00+01:00" }), `${o}.effectiveDateTime`],
  ["after the asOf day", (x) => Object.assign(x, { effectiveDateTime: "2026-11-23T00:00:00+00:00" }), `${o}.effectiveDateTime`],
];

describe("lab observations", () => {
  it("parses the demo seed on at least 3 dates", () => {
    const memory = loadDemoPatientMemory();
    const dates = new Set(
      memory.labObservations.map((item) => item.effectiveDateTime),
    );
    expect(dates.size).toBeGreaterThanOrEqual(3);
    expect(memory.labObservations.length).toBeGreaterThanOrEqual(12);
  });

  it("copies range and flag as given, including a flag a naive comparison would not give", () => {
    const seed = createDemoPatientMemorySeed().labObservations;
    const parsed = loadDemoPatientMemory().labObservations;
    expect(parsed.map((item) => item.referenceRange)).toEqual(
      seed.map((item) => item.referenceRange),
    );
    expect(parsed.map((item) => item.interpretation)).toEqual(
      seed.map((item) => item.interpretation),
    );
    const flags = parsed.map((item) => item.interpretation[0].coding[0].code);
    expect(flags).toContain("H");
    expect(flags).toContain("L");
    const inconsistent = parsed.find((item) => item.id === "ldl-2025-09");
    if (inconsistent === undefined) throw new Error("missing observation");
    expect(inconsistent.valueQuantity.value).toBeLessThan(
      inconsistent.referenceRange[0].high?.value ?? 0,
    );
    expect(inconsistent.interpretation[0].coding[0].code).toBe("H");
  });

  it.each(malformed)("rejects %s", (_name, change, path) => {
    expect(pathOf(edit(change))).toBe(path);
  });

  it("rejects an observation whose fields are only inherited", () => {
    const seed: Json = structuredClone(createDemoPatientMemorySeed());
    Reflect.set(seed, "labObservations", [
      Object.create(obj(seed, "labObservations", 0)),
    ]);
    expect(pathOf(seed)).toBe(`${o}.resourceType`);
  });

  it("rejects a duplicate id", () => {
    const seed: Json = structuredClone(createDemoPatientMemorySeed());
    Object.assign(obj(seed, "labObservations", 1), {
      id: dig(seed, "labObservations", 0, "id"),
    });
    expect(pathOf(seed)).toBe("labObservations[1].id");
  });

  it("accepts a leap day, Z and a range with text only", () => {
    for (const stamp of ["2024-02-29T08:00:00+01:00", "2025-03-10T07:30:00Z"]) {
      const seed = edit((x) => Object.assign(x, { effectiveDateTime: stamp }));
      expect(parsePatientMemory(seed).labObservations[0]?.effectiveDateTime).toBe(
        stamp,
      );
    }
    const textOnly = edit((x) =>
      Object.assign(x, { referenceRange: [{ text: "Selon le laboratoire" }] }),
    );
    expect(
      parsePatientMemory(textOnly).labObservations[0]?.referenceRange,
    ).toEqual([{ text: "Selon le laboratoire" }]);
  });
});
