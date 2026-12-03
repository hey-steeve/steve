import { describe, expect, it } from "vitest";
import { evolution } from "./evolution.ts";
import type { ImportedRecord } from "./parse-export.ts";

const MASS = "HKQuantityTypeIdentifierBodyMass";
const STEPS = "HKQuantityTypeIdentifierStepCount";
const KCAL = "HKQuantityTypeIdentifierActiveEnergyBurned";

function rec(
  type: ImportedRecord["type"],
  unit: ImportedRecord["unit"],
  value: number,
  iso: string,
): ImportedRecord {
  const d = new Date(iso);
  return { type, unit, value, sourceName: "t", startDate: d, endDate: d };
}

const period = (bucket: "day" | "week", from = "2028-03-01T00:00:00Z", to = "2028-04-01T00:00:00Z") => ({
  from: new Date(from),
  to: new Date(to),
  bucket,
});

describe("evolution", () => {
  it("gives the same series for kg and lb", () => {
    const kg = [73, 72.4, 71.9];
    const days = ["2028-03-02T07:00:00Z", "2028-03-03T07:00:00Z", "2028-03-04T07:00:00Z"];
    const inKg = kg.map((v, i) => rec(MASS, "kg", v, days[i] ?? ""));
    const inLb = kg.map((v, i) => rec(MASS, "lb", v / 0.45359237, days[i] ?? ""));
    const a = evolution(inKg, MASS, period("day"));
    const b = evolution(inLb, MASS, period("day"));
    expect(b).toHaveLength(3);
    b.forEach((point, i) => {
      expect(point.unit).toBe("kg");
      expect(Math.abs(point.value - (a[i]?.value ?? Number.NaN))).toBeLessThan(1e-9);
    });
  });

  it("converts 1 lb to exactly 0.45359237 kg", () => {
    const [point] = evolution([rec(MASS, "lb", 1, "2028-03-02T07:00:00Z")], MASS, period("day"));
    expect(point?.value).toBe(0.45359237);
  });

  it("takes the last body mass reading of the bucket, no average", () => {
    const records = [
      rec(MASS, "kg", 74, "2028-03-02T18:00:00Z"),
      rec(MASS, "kg", 70, "2028-03-02T06:00:00Z"),
    ];
    expect(evolution(records, MASS, period("day")).map((p) => p.value)).toEqual([74]);
  });

  for (const [type, unit] of [
    [STEPS, "count"],
    [KCAL, "kcal"],
  ] as const) {
    it(`sums ${type}, never averages (day and week)`, () => {
      const records = [
        rec(type, unit, 1000, "2028-03-06T08:00:00Z"),
        rec(type, unit, 3000, "2028-03-06T20:00:00Z"),
      ];
      expect(evolution(records, type, period("day")).map((p) => [p.value, p.unit])).toEqual([[4000, unit]]);
      expect(evolution(records, type, period("week")).map((p) => p.value)).toEqual([4000]);
    });
  }

  it("treats half-open bounds: from included, to excluded", () => {
    const records = [
      rec(STEPS, "count", 1, "2028-03-01T00:00:00Z"),
      rec(STEPS, "count", 2, "2028-03-31T23:59:59Z"),
      rec(STEPS, "count", 4, "2028-04-01T00:00:00Z"),
      rec(STEPS, "count", 8, "2028-02-29T23:59:59Z"),
    ];
    expect(evolution(records, STEPS, period("day")).map((p) => p.value)).toEqual([1, 2]);
  });

  it("omits empty buckets, orders by time, ignores other types", () => {
    const records = [
      rec(STEPS, "count", 5, "2028-03-10T10:00:00Z"),
      rec(KCAL, "kcal", 9, "2028-03-05T10:00:00Z"),
      rec(STEPS, "count", 3, "2028-03-02T10:00:00Z"),
    ];
    const points = evolution(records, STEPS, period("day"));
    expect(points.map((p) => p.start.toISOString())).toEqual(["2028-03-02T00:00:00.000Z", "2028-03-10T00:00:00.000Z"]);
    expect(points.map((p) => p.value)).toEqual([3, 5]);
  });

  it("starts weeks on Monday UTC", () => {
    // 2028-03-05 is a Sunday, 2028-03-06 a Monday.
    const records = [
      rec(STEPS, "count", 1, "2028-03-05T23:59:59Z"),
      rec(STEPS, "count", 2, "2028-03-06T00:00:00Z"),
      rec(STEPS, "count", 4, "2028-03-12T12:00:00Z"),
    ];
    const points = evolution(records, STEPS, period("week"));
    expect(points.map((p) => [p.start.toISOString(), p.value])).toEqual([
      ["2028-02-28T00:00:00.000Z", 1],
      ["2028-03-06T00:00:00.000Z", 6],
    ]);
  });

  it("returns nothing for an empty or invalid period", () => {
    const records = [rec(STEPS, "count", 1, "2028-03-02T10:00:00Z")];
    expect(evolution([], STEPS, period("day"))).toEqual([]);
    expect(evolution(records, STEPS, period("day", "2028-03-10T00:00:00Z", "2028-03-01T00:00:00Z"))).toEqual([]);
  });
});
