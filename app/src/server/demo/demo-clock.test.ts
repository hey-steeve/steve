import { describe, expect, it } from "vitest";
import { createDemoClock, demoClockBoundDays, demoStartIso } from "./demo-clock.ts";

const DAY = 86_400_000;
const start = new Date("2026-12-02T07:00:00.000Z");

describe("demo clock", () => {
  it("demoStartIso is the fixed instant", () => {
    expect(new Date(demoStartIso).toISOString()).toBe("2026-12-02T07:00:00.000Z");
  });

  it("now returns copies", () => {
    const clock = createDemoClock({ start });
    const first = clock.now();
    first.setTime(0);
    expect(clock.now().getTime()).toBe(start.getTime());
    expect(clock.now()).not.toBe(clock.now());
  });

  it("does not follow later changes to the start date", () => {
    const mutable = new Date(start);
    const clock = createDemoClock({ start: mutable });
    mutable.setTime(0);
    expect(clock.now().getTime()).toBe(start.getTime());
  });

  it("set and advance move the time", () => {
    const clock = createDemoClock({ start });
    clock.advance(1000);
    expect(clock.now().getTime()).toBe(start.getTime() + 1000);
    clock.set(new Date(start.getTime() + DAY));
    expect(clock.now().getTime()).toBe(start.getTime() + DAY);
    clock.set(new Date(start.getTime() - DAY));
    expect(clock.now().getTime()).toBe(start.getTime() - DAY);
  });

  it("accepts the exact bound", () => {
    const clock = createDemoClock({ start });
    clock.set(new Date(start.getTime() + demoClockBoundDays * DAY));
    clock.set(new Date(start.getTime() - demoClockBoundDays * DAY));
    clock.advance(0);
  });

  it.each([undefined, null, 5, "2026-12-02", new Date(Number.NaN), {}])("rejects invalid start %s", (bad) => {
    expect(() => Reflect.apply(createDemoClock, undefined, [{ start: bad }])).toThrow(new TypeError("demo clock: invalid time"));
  });

  it.each([
    ["invalid date", new Date(Number.NaN)],
    ["non-date", 5],
    ["date-like", { getTime: (): number => 0 }],
    ["after bound", new Date(start.getTime() + demoClockBoundDays * DAY + 1)],
    ["before bound", new Date(start.getTime() - demoClockBoundDays * DAY - 1)],
  ])("set rejects %s and keeps the time", (_name, bad) => {
    const clock = createDemoClock({ start });
    expect(() => Reflect.apply(clock.set, undefined, [bad])).toThrow(new TypeError("demo clock: invalid time"));
    expect(clock.now().getTime()).toBe(start.getTime());
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, demoClockBoundDays * DAY + 1, "5"])(
    "advance rejects %s and keeps the time",
    (bad) => {
      const clock = createDemoClock({ start });
      expect(() => Reflect.apply(clock.advance, undefined, [bad])).toThrow(new TypeError("demo clock: invalid time"));
      expect(clock.now().getTime()).toBe(start.getTime());
    },
  );

  it("advance cannot pass the bound in two steps", () => {
    const clock = createDemoClock({ start });
    clock.advance(demoClockBoundDays * DAY);
    expect(() => clock.advance(1)).toThrow(TypeError);
    expect(clock.now().getTime()).toBe(start.getTime() + demoClockBoundDays * DAY);
  });
});
