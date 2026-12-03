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

function list(root: unknown, ...keys: readonly (string | number)[]): unknown[] {
  const value = dig(root, ...keys);
  if (!Array.isArray(value)) throw new Error("not a list");
  return value;
}

function seedWith(change: (seed: Json) => void): Json {
  const seed: Json = structuredClone(createDemoPatientMemorySeed());
  change(seed);
  return seed;
}

/** Seed with `change` applied to the first report. */
function edit(change: (report: Json) => void): Json {
  return seedWith((seed) => change(obj(seed, "labReports", 0)));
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

const r = "labReports[0]";

const malformed: readonly [string, (report: Json) => void, string][] = [
  ["unknown key", (x) => Object.assign(x, { note: "x" }), `${r}.note`],
  ["own __proto__ key", (x) => Object.defineProperty(x, "__proto__", { value: 1, enumerable: true }), `${r}.__proto__`],
  ["missing key", (x) => Reflect.deleteProperty(x, "issued"), `${r}.issued`],
  ["wrong resourceType", (x) => Object.assign(x, { resourceType: "Observation" }), `${r}.resourceType`],
  ["DiagnosticReportX", (x) => Object.assign(x, { resourceType: "DiagnosticReportX" }), `${r}.resourceType`],
  ["wrong status", (x) => Object.assign(x, { status: "draft" }), `${r}.status`],
  ["bad id", (x) => Object.assign(x, { id: "a b" }), `${r}.id`],
  ["wrong category code", (x) => Object.assign(obj(x, "category", 0, "coding", 0), { code: "RAD" }), `${r}.category[0].coding[0].code`],
  ["wrong category system", (x) => Object.assign(obj(x, "category", 0, "coding", 0), { system: FHIR_SYSTEMS[2] }), `${r}.category[0].coding[0].system`],
  ["unlisted category URL", (x) => Object.assign(obj(x, "category", 0, "coding", 0), { system: "https://example.org/codes" }), `${r}.category[0].coding[0].system`],
  ["wrong loinc system", (x) => Object.assign(obj(x, "code", "coding", 0), { system: FHIR_SYSTEMS[4] }), `${r}.code.coding[0].system`],
  ["unlisted loinc URL", (x) => Object.assign(obj(x, "code", "coding", 0), { system: "https://example.org/codes" }), `${r}.code.coding[0].system`],
  ["URL in a text", (x) => Object.assign(obj(x, "code"), { text: "voir https://example.org" }), `${r}.code.text`],
  ["empty result", (x) => Object.assign(x, { result: [] }), `${r}.result`],
  ["result not a list", (x) => Object.assign(x, { result: "Observation/hb-2025-03" }), `${r}.result`],
  ["unknown key in a result", (x) => Object.assign(obj(x, "result", 0), { display: "x" }), `${r}.result[0].display`],
  ["dangling reference", (x) => Object.assign(obj(x, "result", 0), { reference: "Observation/nope" }), `${r}.result[0].reference`],
  ["reference without type", (x) => Object.assign(obj(x, "result", 0), { reference: "hb-2025-03" }), `${r}.result[0].reference`],
  ["reference to another type", (x) => Object.assign(obj(x, "result", 0), { reference: "Patient/hb-2025-03" }), `${r}.result[0].reference`],
  ["absolute reference", (x) => Object.assign(obj(x, "result", 0), { reference: "https://example.org/Observation/hb-2025-03" }), `${r}.result[0].reference`],
  ["reference listed twice in a report", (x) => Object.assign(obj(x, "result", 1), { reference: "Observation/hb-2025-03" }), `${r}.result[1].reference`],
  ["no offset", (x) => Object.assign(x, { issued: "2025-03-10T14:00:00" }), `${r}.issued`],
  ["issued 30 Feb 2025", (x) => Object.assign(x, { issued: "2025-02-30T14:00:00+01:00" }), `${r}.issued`],
  ["issued 29 Feb 2025", (x) => Object.assign(x, { issued: "2025-02-29T14:00:00+01:00" }), `${r}.issued`],
  ["effective 30 Feb 2025", (x) => Object.assign(x, { effectiveDateTime: "2025-02-30T08:00:00+01:00" }), `${r}.effectiveDateTime`],
  ["effective 29 Feb 2025", (x) => Object.assign(x, { effectiveDateTime: "2025-02-29T08:00:00+01:00" }), `${r}.effectiveDateTime`],
  ["issued after the asOf day", (x) => Object.assign(x, { issued: "2026-11-23T00:00:00+00:00" }), `${r}.issued`],
  ["effective after issued", (x) => Object.assign(x, { effectiveDateTime: "2025-03-10T15:00:00+01:00" }), `${r}.issued`],
  ["issued before an observation", (x) => Object.assign(x, { effectiveDateTime: "2025-03-10T07:00:00+01:00", issued: "2025-03-10T08:00:00+01:00" }), `${r}.result[0].reference`],
];

describe("lab reports", () => {
  it("parses the demo seed as 3 reports that cover every observation once", () => {
    const memory = loadDemoPatientMemory();
    expect(memory.labReports).toHaveLength(3);
    const referenced = memory.labReports.flatMap((report) =>
      report.result.map((entry) => entry.reference),
    );
    expect(new Set(referenced).size).toBe(referenced.length);
    expect([...referenced].sort()).toEqual(
      memory.labObservations.map((item) => `Observation/${item.id}`).sort(),
    );
  });

  it.each(malformed)("rejects %s", (_name, change, path) => {
    expect(pathOf(edit(change))).toBe(path);
  });

  it("rejects a missing labReports key", () => {
    expect(pathOf(seedWith((s) => Reflect.deleteProperty(s, "labReports")))).toBe(
      "labReports",
    );
  });

  it("rejects an observation that no report lists", () => {
    const seed = seedWith((s) => {
      Object.assign(obj(s, "labReports", 0), {
        result: list(s, "labReports", 0, "result").slice(1),
      });
    });
    expect(pathOf(seed)).toBe("labObservations[0].id");
  });

  it("rejects an observation listed by two reports", () => {
    const seed = seedWith((s) => {
      Object.assign(obj(s, "labReports", 1, "result", 0), {
        reference: "Observation/hb-2025-03",
      });
    });
    expect(pathOf(seed)).toBe("labReports[1].result[0].reference");
  });

  it("rejects a duplicate id between two reports", () => {
    const seed = seedWith((s) => {
      Object.assign(obj(s, "labReports", 1), { id: dig(s, "labReports", 0, "id") });
    });
    expect(pathOf(seed)).toBe("labReports[1].id");
  });

  it("rejects a report id that is an observation id", () => {
    expect(pathOf(edit((x) => Object.assign(x, { id: "tsh-2026-03" })))).toBe(
      `${r}.id`,
    );
  });

  it("rejects a report whose fields are only inherited", () => {
    const seed = seedWith((s) => {
      Reflect.set(s, "labReports", [
        Object.create(obj(s, "labReports", 0)),
        ...list(s, "labReports").slice(1),
      ]);
    });
    expect(pathOf(seed)).toBe(`${r}.resourceType`);
  });

  it("accepts a leap day for effective time and issue time", () => {
    const seed = seedWith((s) => {
      for (const item of list(s, "labObservations")) {
        if (isJson(item) && dig(item, "id") === "hb-2025-03") {
          Object.assign(item, { effectiveDateTime: "2024-02-29T08:00:00+01:00" });
        }
      }
      Object.assign(obj(s, "labReports", 0), {
        effectiveDateTime: "2024-02-29T08:00:00+01:00",
      });
    });
    expect(parsePatientMemory(seed).labReports[0]?.effectiveDateTime).toBe(
      "2024-02-29T08:00:00+01:00",
    );
    const issued = edit((x) =>
      Object.assign(x, { issued: "2025-03-10T13:00:00Z" }),
    );
    expect(parsePatientMemory(issued).labReports[0]?.issued).toBe(
      "2025-03-10T13:00:00Z",
    );
  });
});
