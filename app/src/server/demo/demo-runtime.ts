/** Server only: uses node:fs through the journey runtime. */
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { createJourneyRuntime } from "../../journey/runtime.ts";
import type { JourneyRuntime, JourneyRuntimeOptions } from "../../journey/runtime.ts";
import { createDemoClock, demoStartIso } from "./demo-clock.ts";
import type { DemoClock } from "./demo-clock.ts";
import { changeAndSaveClock, loadClockFile } from "./demo-clock-file.ts";
import { seedDemoState } from "./demo-seeds.ts";
import { buildDemoMail } from "./demo-mail.ts";

const DEFAULT_MAX_QUEUED = 64;
const MAX_QUEUED_LIMIT = 1024;

export type DemoRuntime = {
  /** The task receives the runtime. Do not keep it after the task ends. */
  read<T>(task: (runtime: JourneyRuntime) => T | Promise<T>): Promise<T>;
  mutate<T>(task: (runtime: JourneyRuntime) => T | Promise<T>): Promise<T>;
  now(): Date;
  setTime(at: Date): Promise<void>;
  advanceTime(ms: number): Promise<void>;
  readonly ready: Promise<void>;
};

export type DemoRuntimeOptions = {
  readonly dataDir: string;
  readonly clock: DemoClock;
  readonly vault?: JourneyRuntimeOptions["vault"];
  readonly inbox?: JourneyRuntimeOptions["inbox"];
  readonly maxQueued?: number;
};

function readMaxQueued(value: unknown): number {
  if (value === undefined) return DEFAULT_MAX_QUEUED;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_QUEUED_LIMIT) {
    throw new RangeError("demo runtime: invalid maxQueued");
  }
  return value;
}

export function createDemoRuntime(options: DemoRuntimeOptions): DemoRuntime {
  const { dataDir, clock, vault, inbox } = options;
  if (typeof dataDir !== "string" || !isAbsolute(dataDir) || dataDir.includes("\0")) throw new TypeError("demo runtime: invalid data dir");
  const maxQueued = readMaxQueued(options.maxQueued);
  const runtime = createJourneyRuntime({
    dataDir,
    now: () => clock.now(),
    ...(vault === undefined ? {} : { vault }),
    ...(inbox === undefined ? {} : { inbox }),
  });

  // One global FIFO. `tail` never rejects and holds no task.
  // A failed start (clock load or seed) fails every later task with the same error.
  let tail: Promise<void> = Promise.resolve();
  let queued = 0;
  let startFailure: { readonly error: unknown } | undefined;
  const enqueue = <T>(task: () => T | Promise<T>, gated = true): Promise<T> => {
    if (queued >= maxQueued) return Promise.reject(new RangeError("demo runtime: queue full"));
    queued += 1;
    const run = tail.then(() => {
      if (gated && startFailure !== undefined) throw startFailure.error;
      return task();
    });
    const release = (): void => {
      queued -= 1;
    };
    tail = run.then(release, release);
    return run;
  };

  const ready = enqueue(async () => {
    try {
      loadClockFile(clock, dataDir);
      await seedDemoState(runtime, dataDir, () => clock.now());
    } catch (error) {
      startFailure = { error };
      throw error;
    }
  }, false);

  return {
    read: (task) => enqueue(() => task(runtime)),
    mutate: (task) => enqueue(() => task(runtime)),
    now: () => clock.now(),
    setTime: (at) => enqueue(() => changeAndSaveClock(clock, dataDir, () => clock.set(at))),
    advanceTime: (ms) => enqueue(() => changeAndSaveClock(clock, dataDir, () => clock.advance(ms))),
    ready,
  };
}

const slot = Symbol.for("steve.demo-runtime");

const isDemoRuntime = (value: unknown): value is DemoRuntime =>
  typeof value === "object" && value !== null && ["read", "mutate", "now", "setTime", "advanceTime"].every((key) => typeof Reflect.get(value, key) === "function") &&
  Reflect.get(value, "ready") instanceof Promise;

/** One process only: a second process on the same dir is not supported (lost-update note in appointment-file.ts). */
export function getDemoRuntime(): DemoRuntime {
  const existing: unknown = Reflect.get(globalThis, slot);
  if (isDemoRuntime(existing)) return existing;
  const fromEnv = process.env["STEVE_DEMO_DATA_DIR"];
  const dataDir = fromEnv ?? join(tmpdir(), "steve-demo");
  const clock = createDemoClock({ start: new Date(demoStartIso) });
  const created = createDemoRuntime({ dataDir, clock, ...buildDemoMail(() => clock.now()) });
  Reflect.set(globalThis, slot, created);
  // A failed start frees the slot, if it still holds this instance, so the next call builds a fresh runtime.
  created.ready.catch(() => {
    if (Reflect.get(globalThis, slot) === created) Reflect.deleteProperty(globalThis, slot);
  });
  return created;
}
