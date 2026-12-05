/** Server only. Persists the demo clock so it survives a restart. */
import { join } from "node:path";
import { writeJsonAtomic } from "../persistence/atomic-json.ts";
import type { DemoClock } from "./demo-clock.ts";
import { readStrictJson } from "./demo-files.ts";

export const clockFileName = "demo-clock.json";

/** `@steve/shared` does not export isIsoTimestamp. Accept only what toISOString writes: a calendar-invalid date does not round-trip. */
const isCanonicalIso = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && new Date(value).toISOString() === value;

/** Missing file keeps the given clock. A bad file throws and the clock stays as given. */
export function loadClockFile(clock: DemoClock, dataDir: string): void {
  const message = "demo clock: corrupt file";
  const data = readStrictJson(join(dataDir, clockFileName), ["version", "now"], message);
  if (data === undefined) return;
  const now = data["now"];
  if (!isCanonicalIso(now)) throw new Error(message);
  clock.set(new Date(now));
}

/** Apply `change`, then persist. A failed write restores the previous time and rethrows. */
export function changeAndSaveClock(clock: DemoClock, dataDir: string, change: () => void): void {
  const previous = clock.now();
  change();
  try {
    writeJsonAtomic(join(dataDir, clockFileName), { version: 1, now: clock.now().toISOString() });
  } catch (error) {
    clock.set(previous);
    throw error;
  }
}
