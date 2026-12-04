// Test only: the real action log proves the port contract. Declared as a devDependency.
// eslint-disable-next-line steve/feature-boundary
import { createActionLog, createInMemoryActionLogStorage } from "@steve/action-log";
import type { ActionLogWriter, Observation } from "@steve/shared";
import { describe, expect, it } from "vitest";
import { peterParkerObservations } from "./fixture.test-data.ts";
import { allowedSources } from "./sources.ts";
import type { BiomarkerSynthesis } from "./sources.ts";
import { buildBiomarkerSynthesis, synthesizeBiomarkers } from "./synthesis.ts";

const allowedIds: readonly string[] = allowedSources.map((s) => s.id);
const clock = { now: () => new Date("2026-12-03T10:00:00Z") };

function build(input: readonly unknown[]): readonly BiomarkerSynthesis[] {
  const r = buildBiomarkerSynthesis(input);
  if (!r.ok) throw new Error("expected a valid input");
  return r.value;
}

function one(code: string, points: readonly [string, number][]): BiomarkerSynthesis {
  const input = points.map(
    ([at, value], i): Observation => ({
      id: `o-${i}`,
      code,
      value,
      unit: "g/dL",
      referenceRange: { low: 1, high: 20 },
      flag: "N",
      effectiveAt: at,
    }),
  );
  const [s] = build(input);
  if (s === undefined) throw new Error("expected one synthesis");
  return s;
}

describe("buildBiomarkerSynthesis, Peter Parker profile", () => {
  const syntheses = build(peterParkerObservations);

  it("returns one synthesis per biomarker, in order of first appearance", () => {
    expect(syntheses.map((s) => s.code)).toEqual([
      "718-7",
      "2276-4",
      "1558-6",
      "13457-7",
      "3016-3",
      "1989-3",
    ]);
  });

  it("gives value, range, trend and possible readings for each", () => {
    for (const s of syntheses) {
      expect(s.value.text).toMatch(/^Latest value: /);
      expect(s.referenceRange.text).toMatch(/^Lab reference range: /);
      expect(s.trend.text).toMatch(/^Trend: /);
      expect(s.possibleReadings.length).toBeGreaterThan(0);
    }
  });

  it("has 0 claims without an allowed source", () => {
    const claims = syntheses.flatMap((s) => [
      s.value,
      s.referenceRange,
      s.trend,
      ...s.possibleReadings,
    ]);
    expect(claims.length).toBeGreaterThan(0);
    for (const c of claims) {
      expect(c.sources.length).toBeGreaterThan(0);
      for (const id of c.sources) expect(allowedIds).toContain(id);
    }
  });

  it("cites the lab report for value, range and trend", () => {
    for (const s of syntheses) {
      expect(s.value.sources).toEqual(["lab-report"]);
      expect(s.referenceRange.sources).toEqual(["lab-report"]);
      expect(s.trend.sources).toEqual(["lab-report"]);
    }
  });

  it("cites the matching public page for the readings", () => {
    const ferritin = syntheses[1];
    expect(ferritin?.possibleReadings[0]?.sources).toEqual([
      "medlineplus-ferritin",
      "lab-report",
    ]);
  });

  it("states the latest value with unit and ISO date", () => {
    expect(syntheses[0]?.value.text).toBe("Latest value: 15 g/dL on 2026-03-10.");
    expect(syntheses[4]?.value.text).toBe(
      "Latest value: 4.6 m[IU]/L on 2026-03-10.",
    );
    expect(syntheses[5]?.value.text).toBe("Latest value: 18 ng/mL on 2025-09-15.");
  });

  it("copies the lab range and flag", () => {
    expect(syntheses[0]?.referenceRange.text).toBe(
      "Lab reference range: 13 to 17 g/dL. Lab flag: normal.",
    );
    expect(syntheses[3]?.referenceRange.text).toBe(
      "Lab reference range: high limit 130 mg/dL, lab note: Valeur cible du laboratoire : moins de 130 mg/dL. Lab flag: normal.",
    );
  });

  it("keeps the lab flag H on LDL 2025-09 although 126 is under 130", () => {
    const ldl = build(
      peterParkerObservations.filter(
        (o) => o.code === "13457-7" && o.id !== "ldl-2026-03",
      ),
    )[0];
    expect(ldl?.value.text).toBe("Latest value: 126 mg/dL on 2025-09-15.");
    expect(ldl?.referenceRange.text).toContain("Lab flag: high.");
    expect(ldl?.possibleReadings[0]?.text).toContain("flagged high");
  });

  it("uses the flag of the latest reading for the possible readings", () => {
    expect(syntheses[2]?.possibleReadings[0]?.text).toContain("flagged high");
    expect(syntheses[5]?.possibleReadings[0]?.text).toContain("flagged low");
    expect(syntheses[0]?.possibleReadings[0]?.text).toContain("flagged normal");
  });
});

describe("trend", () => {
  it("reports a first reading for one point", () => {
    expect(one("x", [["2025-09-15T08:15:00+02:00", 18]]).trend.text).toBe(
      "Trend: first reading, no earlier value to compare.",
    );
  });

  it("reports rising", () => {
    expect(
      one("x", [
        ["2025-03-10T08:30:00+01:00", 14.8],
        ["2026-03-10T08:30:00+01:00", 15],
      ]).trend.text,
    ).toBe("Trend: rising, from 14.8 g/dL on 2025-03-10 to 15 g/dL on 2026-03-10.");
  });

  it("reports falling", () => {
    expect(
      one("x", [
        ["2025-03-10T08:30:00+01:00", 138],
        ["2026-03-10T08:30:00+01:00", 118],
      ]).trend.text,
    ).toMatch(/^Trend: falling, from 138 /);
  });

  it("reports stable for the same value", () => {
    expect(
      one("x", [
        ["2025-03-10T08:30:00+01:00", 5],
        ["2026-03-10T08:30:00+01:00", 5],
      ]).trend.text,
    ).toMatch(/^Trend: stable, /);
  });

  it("orders by date, not by input order, and uses first against last", () => {
    const s = one("x", [
      ["2026-03-10T08:30:00+01:00", 20],
      ["2025-09-15T08:15:00+02:00", 50],
      ["2025-03-10T08:30:00+01:00", 10],
    ]);
    expect(s.trend.text).toMatch(/^Trend: rising, from 10 g\/dL on 2025-03-10 to 20 /);
    expect(s.value.text).toBe("Latest value: 20 g/dL on 2026-03-10.");
  });

  it("ignores readings in another unit", () => {
    const base = peterParkerObservations.find((o) => o.id === "hb-2026-03");
    if (base === undefined) throw new Error("fixture");
    const [s] = build([
      { ...base, id: "old", unit: "g/L", value: 150, effectiveAt: "2025-03-10T08:30:00+01:00" },
      base,
    ]);
    expect(s?.trend.text).toBe("Trend: first reading, no earlier value to compare.");
  });
});

describe("cited sources for an unknown code", () => {
  it("falls back to the lab report only, with no possible readings", () => {
    const s = one("0000-0", [["2026-03-10T08:30:00+01:00", 1]]);
    expect(s.possibleReadings).toEqual([]);
    expect(s.value.sources).toEqual(["lab-report"]);
    expect(s.referenceRange.sources).toEqual(["lab-report"]);
    expect(s.trend.sources).toEqual(["lab-report"]);
  });
});

describe("calendar date as written in effectiveAt", () => {
  it.each([
    ["2026-03-10T23:30:00-05:00", "2026-03-10"],
    ["2026-03-10T23:30:00+01:00", "2026-03-10"],
    ["2026-03-10T23:30:00Z", "2026-03-10"],
  ])("keeps the written date for %s", (at, date) => {
    const s = one("x", [[at, 5]]);
    expect(s.value.text).toBe(`Latest value: 5 g/dL on ${date}.`);
  });

  it("keeps the written date in the trend", () => {
    const s = one("x", [
      ["2026-03-09T23:30:00-05:00", 5],
      ["2026-03-10T23:30:00-05:00", 6],
    ]);
    expect(s.trend.text).toBe(
      "Trend: rising, from 5 g/dL on 2026-03-09 to 6 g/dL on 2026-03-10.",
    );
  });
});

describe("invalid input", () => {
  it("returns a failure and does not throw", () => {
    const bad = { ...peterParkerObservations[0], flag: "X" };
    const r = buildBiomarkerSynthesis([peterParkerObservations[0], bad]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.issues[0]?.path).toBe("[1].flag");
  });

  it("does not log when the input is invalid", async () => {
    const storage = createInMemoryActionLogStorage();
    const actionLog = createActionLog({ storage, generateId: () => "id-1" });
    const r = await synthesizeBiomarkers([{}], { actionLog, clock });
    expect(r.ok).toBe(false);
    expect(await actionLog.read()).toHaveLength(0);
  });
});

describe("synthesizeBiomarkers action log", () => {
  it("appends one synthesis entry with no health text", async () => {
    let n = 0;
    const actionLog = createActionLog({
      storage: createInMemoryActionLogStorage(),
      generateId: () => `id-${++n}`,
    });
    const r = await synthesizeBiomarkers(peterParkerObservations, { actionLog, clock });
    expect(r.ok && r.value.logged).toBe(true);
    expect(r.ok && r.value.syntheses).toHaveLength(6);
    const entries = await actionLog.read();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actor: { kind: "steve" },
      action: "synthesis",
      at: "2026-12-03T10:00:00.000Z",
      outcome: { status: "success", detail: "biomarkers=6" },
      subject: { kind: "synthesis", id: "biomarker-synthesis" },
    });
  });

  it("returns the synthesis with logged false when the append is refused", async () => {
    const actionLog: ActionLogWriter = {
      append: () => Promise.resolve({ ok: false, error: { kind: "full" } }),
    };
    const r = await synthesizeBiomarkers(peterParkerObservations, { actionLog, clock });
    expect(r.ok && r.value.logged).toBe(false);
    expect(r.ok && r.value.syntheses).toHaveLength(6);
  });

  it("returns the synthesis with logged false when the writer throws", async () => {
    const actionLog: ActionLogWriter = {
      append: () => Promise.reject(new Error("disk")),
    };
    const r = await synthesizeBiomarkers(peterParkerObservations, { actionLog, clock });
    expect(r.ok && r.value.logged).toBe(false);
    expect(r.ok && r.value.syntheses).toHaveLength(6);
  });
});

describe("buildBiomarkerSynthesis, inherited object keys", () => {
  it.each(["constructor", "toString"])(
    "treats code %s as unmapped",
    (code) => {
      const s = one(code, [["2026-01-01T00:00:00Z", 5]]);
      expect(s.possibleReadings).toEqual([]);
      expect(s.value.sources).toEqual(["lab-report"]);
    },
  );
});
