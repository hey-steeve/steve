import { describe, expect, it } from "vitest";
import type { DemoWhen } from "../../chat/demo-search-intent.ts";
import { demoSlot } from "./demo-slot.ts";

const weekday = (n: 0 | 1 | 2 | 3 | 4 | 5 | 6, part: DemoWhen["part"] = "morning"): DemoWhen => ({ day: { kind: "weekday", weekday: n }, part });
const tomorrow: DemoWhen = { day: { kind: "tomorrow" }, part: "morning" };

describe("demoSlot", () => {
  it("picks Thursday morning from Wednesday", () => {
    const out = demoSlot(new Date("2026-12-02T08:00:00+01:00"), weekday(4));
    expect(out.day).toBe("2026-12-03");
    expect(out.window).toEqual({ startsAt: "2026-12-03T09:00:00+01:00", endsAt: "2026-12-03T12:00:00+01:00" });
    expect(out.slot).toEqual({ startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00" });
  });

  it("moves to next week when the weekday is today", () => {
    expect(demoSlot(new Date("2026-12-03T08:00:00+01:00"), weekday(4)).day).toBe("2026-12-10");
  });

  it("uses the afternoon window and slot", () => {
    const out = demoSlot(new Date("2026-12-02T08:00:00+01:00"), { day: { kind: "tomorrow" }, part: "afternoon" });
    expect(out.window).toEqual({ startsAt: "2026-12-03T14:00:00+01:00", endsAt: "2026-12-03T18:00:00+01:00" });
    expect(out.slot).toEqual({ startsAt: "2026-12-03T14:00:00+01:00", endsAt: "2026-12-03T14:30:00+01:00" });
  });

  it("answers tomorrow", () => {
    expect(demoSlot(new Date("2026-12-02T08:00:00+01:00"), tomorrow).day).toBe("2026-12-03");
  });

  it.each([
    ["2026-03-27T10:00:00+01:00", tomorrow, "2026-03-28", "+01:00"],
    ["2026-03-27T10:00:00+01:00", weekday(0), "2026-03-29", "+02:00"],
    ["2026-10-23T10:00:00+02:00", tomorrow, "2026-10-24", "+02:00"],
    ["2026-10-23T10:00:00+02:00", weekday(0), "2026-10-25", "+01:00"],
  ])("DST: %s", (now, when, day, offset) => {
    const out = demoSlot(new Date(now), when);
    expect(out.day).toBe(day);
    expect(out.slot.startsAt).toBe(`${day}T10:00:00${offset}`);
  });

  it("uses the Paris day at the boundary", () => {
    expect(demoSlot(new Date("2026-12-02T23:30:00Z"), tomorrow).day).toBe("2026-12-04");
  });
});
