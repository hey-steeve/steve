import { describe, expect, expectTypeOf, it } from "vitest";
import * as observation from "./observation.ts";
import { observationFlags, parseObservation } from "./index.js";
import type {
  ContractError,
  Observation,
  ObservationFlag,
  ReferenceRange,
} from "./index.js";

const fixture = {
  id: "obs-1",
  code: "synthetic-glucose",
  value: 5.2,
  unit: "mmol/L",
  referenceRange: { low: 4, high: 6, text: "4.0-6.0" },
  flag: "N",
  effectiveAt: "2026-12-01T08:00:00Z",
} satisfies Observation;

function paths(result: {
  readonly ok: boolean;
  readonly error?: ContractError;
}): readonly string[] {
  return result.error?.issues.map((issue) => issue.path) ?? [];
}

function patched(patch: Record<string, unknown>): Record<string, unknown> {
  return { ...fixture, ...patch };
}

function without(key: string): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...fixture };
  delete copy[key];
  return copy;
}

describe("parseObservation", () => {
  it("round-trips a valid fixture as a copy", () => {
    const result = parseObservation(fixture);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(fixture);
    expect(result.value).not.toBe(fixture);
    expect(result.value.referenceRange).not.toBe(fixture.referenceRange);
  });

  it("accepts a range with one bound or text only", () => {
    for (const referenceRange of [{ low: 1 }, { high: 2 }, { text: "<2" }]) {
      const result = parseObservation(patched({ referenceRange }));
      expect(result.ok).toBe(true);
      if (result.ok)
        expect(result.value.referenceRange).toEqual(referenceRange);
    }
  });

  it.each([
    ["non-object", "x", [""]],
    ["array", [], [""]],
    ["null", null, [""]],
    ["missing id", without("id"), ["id"]],
    ["empty id", patched({ id: "" }), ["id"]],
    ["missing code", without("code"), ["code"]],
    ["empty code", patched({ code: "" }), ["code"]],
    ["missing value", without("value"), ["value"]],
    ["string value", patched({ value: "5" }), ["value"]],
    ["NaN value", patched({ value: Number.NaN }), ["value"]],
    ["Infinity value", patched({ value: Infinity }), ["value"]],
    ["missing unit", without("unit"), ["unit"]],
    ["empty unit", patched({ unit: "" }), ["unit"]],
    ["missing range", without("referenceRange"), ["referenceRange"]],
    ["non-object range", patched({ referenceRange: 3 }), ["referenceRange"]],
    ["empty range", patched({ referenceRange: {} }), ["referenceRange"]],
    [
      "low above high",
      patched({ referenceRange: { low: 7, high: 6 } }),
      ["referenceRange"],
    ],
    [
      "non-finite low",
      patched({ referenceRange: { low: Number.NaN } }),
      ["referenceRange.low"],
    ],
    [
      "string high",
      patched({ referenceRange: { high: "6" } }),
      ["referenceRange.high"],
    ],
    [
      "empty range text",
      patched({ referenceRange: { text: "" } }),
      ["referenceRange.text"],
    ],
    [
      "unknown range key",
      patched({ referenceRange: { low: 1, extra: 1 } }),
      ["referenceRange.extra"],
    ],
    ["bad flag", patched({ flag: "X" }), ["flag"]],
    ["lowercase flag", patched({ flag: "h" }), ["flag"]],
    ["missing flag", without("flag"), ["flag"]],
    ["missing effectiveAt", without("effectiveAt"), ["effectiveAt"]],
    [
      "timestamp without zone",
      patched({ effectiveAt: "2026-12-01T08:00:00" }),
      ["effectiveAt"],
    ],
    [
      "impossible timestamp",
      patched({ effectiveAt: "2026-13-45T08:00:00Z" }),
      ["effectiveAt"],
    ],
    ["unknown key", patched({ extra: 1 }), ["extra"]],
    [
      "Feb 30 timestamp",
      patched({ effectiveAt: "2026-02-30T09:30:00Z" }),
      ["effectiveAt"],
    ],
    [
      "Feb 29 in a common year",
      patched({ effectiveAt: "2027-02-29T09:30:00Z" }),
      ["effectiveAt"],
    ],
    [
      "own __proto__ key",
      JSON.parse(`{"__proto__": {"x": 1}, ${JSON.stringify(fixture).slice(1)}`),
      ["__proto__"],
    ],
    [
      "inherited fields only",
      Object.create(fixture),
      ["id", "code", "value", "unit", "referenceRange", "flag", "effectiveAt"],
    ],
    [
      "inherited range bounds",
      patched({
        referenceRange: Object.create({ low: 1, high: 2, text: "1-2" }),
      }),
      ["referenceRange"],
    ],
    ["__proto__ flag", patched({ flag: "__proto__" }), ["flag"]],
    ["constructor flag", patched({ flag: "constructor" }), ["flag"]],
  ])("rejects %s", (_name, input, expected) => {
    const result = parseObservation(input);
    expect(result.ok).toBe(false);
    expect(paths(result)).toEqual(expected);
  });

  it("accepts a leap-day timestamp", () => {
    const result = parseObservation(
      patched({ effectiveAt: "2028-02-29T09:30:00Z" }),
    );
    expect(result.ok).toBe(true);
  });

  it("gives the exact message for a bad flag", () => {
    const result = parseObservation(patched({ flag: "constructor" }));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error.issues).toEqual([
        { path: "flag", message: "must be H, L or N" },
      ]);
  });

  it("copies the lab flag N for a value outside the range", () => {
    const result = parseObservation(patched({ value: 99, flag: "N" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.flag).toBe("N");
  });

  it("copies the lab flag H for a value inside the range", () => {
    const result = parseObservation(patched({ value: 5, flag: "H" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.flag).toBe("H");
  });
});

describe("observation module", () => {
  it("exports no function that computes range or flag", () => {
    expect(Object.keys(observation).sort()).toEqual([
      "observationFlags",
      "parseObservation",
    ]);
  });

  it("lists the flags", () => {
    expect(observationFlags).toEqual(["H", "L", "N"]);
  });
});

describe("observation types", () => {
  it("derives the flag union", () => {
    expectTypeOf<ObservationFlag>().toEqualTypeOf<"H" | "L" | "N">();
  });

  it("forbids illegal states", () => {
    // @ts-expect-error an empty range is illegal
    const empty: ReferenceRange = {};
    // @ts-expect-error flag outside H/L/N
    const flag: ObservationFlag = "X";
    // @ts-expect-error value must be a number
    const bad: Observation = { ...fixture, value: "5" };
    const typed: Observation = fixture;
    // @ts-expect-error fields are readonly
    typed.value = 1;
    expect([empty, flag, bad]).toHaveLength(3);
  });
});
