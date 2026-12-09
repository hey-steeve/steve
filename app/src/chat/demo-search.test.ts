import { describe, expect, it } from "vitest";
import { parseDemoSlot, slotLabel } from "./demo-search";

const winter = { startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00" };
const summer = { startsAt: "2026-07-03T10:00:00+02:00", endsAt: "2026-07-03T10:30:00+02:00" };
const leapDay = { startsAt: "2028-02-29T10:00:00+01:00", endsAt: "2028-02-29T10:30:00+01:00" };

describe("parseDemoSlot", () => {
  it.each([winter, leapDay])("reads the proposed slot starting at $startsAt", (slot) => {
    expect(parseDemoSlot({ demoSearch: { slot: { ...slot, extra: true }, window: slot } })).toEqual(slot);
  });

  it.each([
    ["missing demoSearch", {}],
    ["a null payload", null],
    ["a non-object demoSearch", { demoSearch: "slot" }],
    ["a missing slot", { demoSearch: { window: winter } }],
    ["a null slot", { demoSearch: { slot: null } }],
    ["a numeric date", { demoSearch: { slot: { ...winter, startsAt: 10 } } }],
    ["a bad date", { demoSearch: { slot: { ...winter, startsAt: "2026-13-03T10:00:00+01:00" } } }],
    ["an invalid end", { demoSearch: { slot: { ...winter, endsAt: "2026-12-03T25:30:00+01:00" } } }],
    ["a reversed range", { demoSearch: { slot: { startsAt: winter.endsAt, endsAt: winter.startsAt } } }],
    ["the same instant with different offsets", { demoSearch: { slot: { ...winter, endsAt: "2026-12-03T09:00:00+00:00" } } }],
    ["a missing offset", { demoSearch: { slot: { ...winter, startsAt: "2026-12-03T10:00:00" } } }],
    ["a Z suffix", { demoSearch: { slot: { ...winter, startsAt: "2026-12-03T09:00:00Z" } } }],
  ])("ignores %s", (_description, payload) => {
    expect(parseDemoSlot(payload)).toBeUndefined();
  });

  it.each([
    "2026-02-30T10:00:00+01:00",
    "2026-04-31T10:00:00+01:00",
    "2025-02-29T10:00:00+01:00",
    "2100-02-29T10:00:00+01:00",
    "2026-12-03T24:00:00+01:00",
    "2026-12-03T10:60:00+01:00",
    "2026-12-03T10:00:60+01:00",
    "2026-12-03T10:00:00+24:00",
    "2026-12-03T10:00:00+01:60",
  ])("rejects %s as either slot endpoint", (timestamp) => {
    const early = "2000-01-01T10:00:00+01:00";
    const late = "2200-01-01T10:00:00+01:00";
    expect(parseDemoSlot({ demoSearch: { slot: { startsAt: timestamp, endsAt: late } } })).toBeUndefined();
    expect(parseDemoSlot({ demoSearch: { slot: { startsAt: early, endsAt: timestamp } } })).toBeUndefined();
  });

  it("ignores a property read that throws", () => {
    const payload = { get demoSearch() { throw new Error("unreadable"); } };
    expect(parseDemoSlot(payload)).toBeUndefined();
  });
});

describe("slotLabel", () => {
  it.each([
    ["fr", "jeudi 3 décembre · 10:00 – 10:30", "vendredi 3 juillet · 10:00 – 10:30", "vendredi 3 juillet · 00:30 – 01:00"],
    ["en", "Thursday 3 December · 10:00 – 10:30", "Friday 3 July · 10:00 – 10:30", "Friday 3 July · 00:30 – 01:00"],
  ] as const)("shows Paris dates and times in %s", (locale, winterLabel, summerLabel, shiftedLabel) => {
    expect(slotLabel(winter, locale)).toBe(winterLabel);
    expect(slotLabel(summer, locale)).toBe(summerLabel);
    expect(slotLabel({
      startsAt: "2026-07-02T22:30:00+00:00",
      endsAt: "2026-07-02T23:00:00+00:00",
    }, locale)).toBe(shiftedLabel);
  });
});
