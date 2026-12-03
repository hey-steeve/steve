import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEMO_EXPORT_DAYS,
  HealthExportError,
  escapeXmlAttribute,
  formatAppleDate,
  formatRecord,
  generateDemoExport,
} from "./generate-demo-export.ts";
import { HEALTH_RECORD_LIST, buildRecord } from "./records.ts";
import type { HealthRecord } from "./records.ts";

const FIXTURE_CLOCK = new Date("2028-03-10T12:00:00Z");
const clockAt = (iso: string) => ({ now: () => new Date(iso) });
const fixed = () => clockAt("2028-03-10T12:00:00Z");

const RECORD_RE =
  /<Record type="([^"]*)" sourceName="([^"]*)" unit="([^"]*)" creationDate="([^"]*)" startDate="([^"]*)" endDate="([^"]*)" value="([^"]*)"\/>/g;

function records(xml: string) {
  return [...xml.matchAll(RECORD_RE)].map((m) => ({
    type: m[1] ?? "",
    unit: m[3] ?? "",
    creationDate: m[4] ?? "",
    startDate: m[5] ?? "",
    endDate: m[6] ?? "",
    value: Number(m[7]),
  }));
}

function parseApple(text: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) \+0000$/.exec(text);
  if (m === null) throw new Error(`bad date ${text}`);
  const [y = 0, mo = 0, d = 0, h = 0, mi = 0, s = 0] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  const back = new Date(ms);
  // Round trip: a real calendar date gives the same components back.
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new Error(`not a calendar date ${text}`);
  }
  return ms;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("determinism", () => {
  it("gives identical output for the same clock", () => {
    expect(generateDemoExport(fixed())).toBe(generateDemoExport(fixed()));
  });

  it("gives different output for a different clock", () => {
    expect(generateDemoExport(fixed())).not.toBe(generateDemoExport(clockAt("2028-03-11T12:00:00Z")));
  });

  it("matches the committed fixture", () => {
    const fixture = readFileSync(new URL("../fixtures/demo-export.xml", import.meta.url), "utf8");
    expect(generateDemoExport({ now: () => FIXTURE_CLOCK })).toBe(fixture);
  });
});

describe("content", () => {
  const xml = generateDemoExport(fixed());
  const all = records(xml);

  it("covers the documented number of distinct days", () => {
    expect(new Set(all.map((r) => r.startDate.slice(0, 10))).size).toBe(DEMO_EXPORT_DAYS);
  });

  it("has every record type", () => {
    for (const entry of HEALTH_RECORD_LIST) {
      expect(all.some((r) => r.type === entry.type)).toBe(true);
    }
  });

  it("keeps values plausible and whole where required", () => {
    for (const r of all) {
      if (r.type.endsWith("StepCount")) {
        expect(Number.isInteger(r.value) && r.value >= 3000 && r.value <= 15000).toBe(true);
      } else if (r.type.endsWith("ActiveEnergyBurned")) {
        expect(Number.isInteger(r.value) && r.value >= 150 && r.value <= 800).toBe(true);
      } else {
        expect(r.value >= 70 && r.value <= 80).toBe(true);
        expect(Math.round(r.value * 10) / 10).toBe(r.value);
      }
    }
  });

  it("has the Apple header, a Me element and a final newline", () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<HealthData locale="en_US">\n')).toBe(true);
    expect(xml).toMatch(/<ExportDate value="2028-03-10 12:00:00 \+0000"\/>/);
    expect(xml).toMatch(/<Me /);
    const me = xml.split("\n").find((line) => line.startsWith(" <Me "));
    expect(me).toContain('HKCharacteristicTypeIdentifierDateOfBirth="1994-04-07"');
    expect(me).toContain('HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale"');
    expect(me).toContain('HKCharacteristicTypeIdentifierBloodType="HKBloodTypeNotSet"');
    expect(me).toContain('HKCharacteristicTypeIdentifierFitzpatrickSkinType="HKFitzpatrickSkinTypeNotSet"');
    expect(me).toContain('HKCharacteristicTypeIdentifierCardioFitnessMedicationsUse="None"');
    expect(xml.endsWith("</HealthData>\n")).toBe(true);
  });

  it("orders records by start date, then by closed-list order", () => {
    const order = HEALTH_RECORD_LIST.map((e): string => e.type);
    for (let i = 1; i < all.length; i += 1) {
      const a = all[i - 1];
      const b = all[i];
      if (a === undefined || b === undefined) throw new Error("missing");
      const da = parseApple(a.startDate);
      const db = parseApple(b.startDate);
      expect(da <= db).toBe(true);
      if (da === db) expect(order.indexOf(a.type) <= order.indexOf(b.type)).toBe(true);
    }
  });
});

describe("closed list", () => {
  it("writes only listed types with the matching unit", () => {
    const all = records(generateDemoExport(fixed()));
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) {
      const entry = HEALTH_RECORD_LIST.find((e) => e.type === r.type);
      expect(entry?.unit).toBe(r.unit);
    }
  });

  it("rejects wrong units and unknown types at compile time", () => {
    const base = { value: 1, sourceName: "x", startDate: new Date(0), endDate: new Date(0) };
    // @ts-expect-error unit must match the type
    const wrongUnit: HealthRecord = { ...base, type: "HKQuantityTypeIdentifierBodyMass", unit: "count" };
    // @ts-expect-error type is not in the closed list
    const unknownType: HealthRecord = { ...base, type: "HKQuantityTypeIdentifierHeartRate", unit: "count/min" };
    expect([wrongUnit, unknownType]).toHaveLength(2);
  });

  const input = (type: string) => ({
    type,
    value: 1,
    sourceName: "x",
    startDate: new Date(0),
    endDate: new Date(0),
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty", "", "HKQuantityTypeIdentifierHeartRate"])(
    "refuses unknown type %j",
    (type) => {
      expect(buildRecord(input(type))).toEqual({ ok: false, error: "unknown-type" });
    },
  );

  it.each(HEALTH_RECORD_LIST)("looks up the unit of $type", ({ type, unit }) => {
    const result = buildRecord(input(type));
    expect(result.ok && result.value.unit).toBe(unit);
  });

  it("refuses bad values and dates", () => {
    const t = "HKQuantityTypeIdentifierStepCount";
    expect(buildRecord({ ...input(t), value: Number.NaN })).toEqual({ ok: false, error: "invalid-value" });
    expect(buildRecord({ ...input(t), startDate: new Date(Number.NaN) })).toEqual({ ok: false, error: "invalid-date" });
    expect(buildRecord({ ...input(t), startDate: new Date(5), endDate: new Date(1) })).toEqual({
      ok: false,
      error: "invalid-date",
    });
  });
});

describe("escaping", () => {
  it("escapes the five XML characters", () => {
    expect(escapeXmlAttribute(`a&b<c>d"e'f`)).toBe("a&amp;b&lt;c&gt;d&quot;e&apos;f");
  });

  it("escapes a sourceName in a written record", () => {
    const built = buildRecord({
      type: "HKQuantityTypeIdentifierStepCount",
      value: 5,
      sourceName: 'Tom & "Jerry"',
      startDate: new Date(0),
      endDate: new Date(0),
    });
    if (!built.ok) throw new Error("build failed");
    expect(formatRecord(built.value)).toContain('sourceName="Tom &amp; &quot;Jerry&quot;"');
  });
});

describe("dates", () => {
  it("writes real calendar dates and endDate >= startDate", () => {
    for (const r of records(generateDemoExport(fixed()))) {
      const start = parseApple(r.startDate);
      const end = parseApple(r.endDate);
      expect(parseApple(r.creationDate)).toBe(end);
      expect(end >= start).toBe(true);
    }
  });

  it("crosses a month end and a leap day", () => {
    const days = new Set(records(generateDemoExport(fixed())).map((r) => r.startDate.slice(0, 10)));
    expect(days.has("2028-02-29")).toBe(true);
    expect(days.has("2028-02-28") && days.has("2028-03-01")).toBe(true);
  });

  it("has no 29 Feb in a non-leap year", () => {
    const xml = generateDemoExport(clockAt("2027-03-10T12:00:00Z"));
    expect(xml).not.toContain("2027-02-29");
    expect(xml).toContain("2027-02-28");
    expect(xml).toContain("2027-03-01");
  });

  it("never writes a date after the clock", () => {
    const now = FIXTURE_CLOCK.getTime();
    for (const r of records(generateDemoExport(fixed()))) {
      expect(parseApple(r.endDate) <= now).toBe(true);
    }
  });

  it("formats UTC with +0000", () => {
    expect(formatAppleDate(new Date("2028-03-10T01:02:03Z"))).toBe("2028-03-10 01:02:03 +0000");
  });

  it.each([
    [999, "0999-06-15 01:02:03 +0000"],
    [1, "0001-06-15 01:02:03 +0000"],
    [1000, "1000-06-15 01:02:03 +0000"],
    [2028, "2028-06-15 01:02:03 +0000"],
  ])("pads year %i to 4 digits", (year, expected) => {
    const date = new Date(0);
    date.setUTCFullYear(year, 5, 15);
    date.setUTCHours(1, 2, 3, 0);
    expect(formatAppleDate(date)).toBe(expected);
  });
});

describe("clock", () => {
  it("rejects an invalid date", () => {
    expect(() => generateDemoExport({ now: () => new Date(Number.NaN) })).toThrow(HealthExportError);
  });
});

describe("time zone", () => {
  it.each(["UTC", "Pacific/Auckland", "America/Los_Angeles"])("gives the same output in %s", (tz) => {
    const expected = generateDemoExport(fixed());
    vi.stubEnv("TZ", tz);
    expect(generateDemoExport(fixed())).toBe(expected);
  });
});
