/** Server only. Controlled clock for the demo runtime. */

const DAY_MS = 86_400_000;

/** Largest distance, in days, between the clock and its start. */
export const demoClockBoundDays = 400;

/** Fixed synthetic demo instant. Build a new Date from it where needed. */
export const demoStartIso = "2026-12-02T08:00:00+01:00";

export type DemoClock = {
  now(): Date;
  set(at: Date): void;
  advance(ms: number): void;
};

const invalid = (): TypeError => new TypeError("demo clock: invalid time");

function readTime(value: unknown): number {
  if (!(value instanceof Date)) throw invalid();
  const time = value.getTime();
  if (!Number.isFinite(time)) throw invalid();
  return time;
}

export function createDemoClock(options: { readonly start: Date }): DemoClock {
  const startTime = readTime(options?.start);
  const bound = demoClockBoundDays * DAY_MS;
  let current = startTime;
  const accept = (time: number): void => {
    if (!Number.isFinite(time) || Math.abs(time - startTime) > bound) throw invalid();
    current = time;
  };
  return {
    now: () => new Date(current),
    set: (at) => accept(readTime(at)),
    advance(ms) {
      if (!Number.isSafeInteger(ms) || ms < 0) throw invalid();
      accept(current + ms);
    },
  };
}
