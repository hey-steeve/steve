/** Server only: uses node:fs through the journey runtime. */
import { AsyncLocalStorage } from "node:async_hooks";
import { isAbsolute, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createJourneyRuntime } from "../../journey/runtime.ts";
import type { JourneyRuntime, JourneyRuntimeOptions } from "../../journey/runtime.ts";
import { createDemoClock, demoStartIso } from "./demo-clock.ts";
import type { DemoClock } from "./demo-clock.ts";
import { changeAndSaveClock, loadClockFile } from "./demo-clock-file.ts";
import { seedDemoState } from "./demo-seeds.ts";
import { buildDemoMail } from "./demo-mail.ts";

const noop = (): void => undefined;
/** Runs fn now. Never throws and never rejects. */
const settle = (fn: () => unknown): Promise<void> => {
  try {
    return Promise.resolve(fn()).then(noop, noop);
  } catch {
    return Promise.resolve();
  }
};
const DEFAULT_MAX_QUEUED = 64;
const MAX_QUEUED_LIMIT = 1024;

export type DemoRuntime = {
  /**
   * The task receives the runtime. Do not keep it after the task ends.
   * A task must not call read, mutate, now, setTime, or advanceTime on the same runtime: it would wait on itself.
   * Such a call rejects with "demo runtime: re-entrant call".
   */
  read<T>(task: (runtime: JourneyRuntime) => T | Promise<T>): Promise<T>;
  mutate<T>(task: (runtime: JourneyRuntime) => T | Promise<T>): Promise<T>;
  now(): Promise<Date>;
  setTime(at: Date): Promise<void>;
  advanceTime(ms: number): Promise<void>;
  /**
   * Rejects new tasks with "demo runtime: closed". Resolves when every task queued before it has settled.
   * Called from inside a queued task, it rejects with "demo runtime: close inside task": waiting would deadlock.
   */
  close(): Promise<void>;
  readonly ready: Promise<void>;
  /** The normalized data dir this runtime uses. */
  readonly dataDir: string;
};

export type DemoRuntimeOptions = {
  readonly dataDir: string;
  readonly clock: DemoClock;
  readonly vault?: JourneyRuntimeOptions["vault"];
  readonly inbox?: JourneyRuntimeOptions["inbox"];
  readonly maxQueued?: number;
  /** The start task (clock load and seed) waits for this to settle first. */
  readonly startAfter?: Promise<unknown>;
};

function readMaxQueued(value: unknown): number {
  if (value === undefined) return DEFAULT_MAX_QUEUED;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_QUEUED_LIMIT) {
    throw new RangeError("demo runtime: invalid maxQueued");
  }
  return value;
}

function assertDataDir(dataDir: unknown): void {
  if (typeof dataDir !== "string" || !isAbsolute(dataDir) || dataDir.includes("\0") || resolve(dataDir) !== dataDir) throw new TypeError("demo runtime: invalid data dir");
}

export function createDemoRuntime(options: DemoRuntimeOptions): DemoRuntime {
  const { dataDir, clock, vault, inbox } = options;
  assertDataDir(dataDir);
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
  let closing: Promise<void> | undefined;
  const inTask = new AsyncLocalStorage<true>();
  const enqueue = <T>(task: () => T | Promise<T>, gated = true): Promise<T> => {
    if (inTask.getStore() === true) return Promise.reject(new Error("demo runtime: re-entrant call"));
    if (closing !== undefined) return Promise.reject(new Error("demo runtime: closed"));
    if (queued >= maxQueued) return Promise.reject(new RangeError("demo runtime: queue full"));
    queued += 1;
    const run = tail.then(() => {
      if (gated && startFailure !== undefined) throw startFailure.error;
      return inTask.run(true, task);
    });
    const release = (): void => {
      queued -= 1;
    };
    tail = run.then(release, release);
    return run;
  };

  const startAfter = options.startAfter;
  const ready = enqueue(async () => {
    try {
      await startAfter?.then(noop, noop);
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
    now: () => enqueue(() => clock.now()),
    setTime: (at) => enqueue(() => changeAndSaveClock(clock, dataDir, () => clock.set(at))),
    advanceTime: (ms) => enqueue(() => changeAndSaveClock(clock, dataDir, () => clock.advance(ms))),
    close: () => (inTask.getStore() === true ? Promise.reject(new Error("demo runtime: close inside task")) : (closing ??= tail.then(noop))),
    ready,
    dataDir,
  };
}

const slot = Symbol.for("steve.demo-runtime");
const moduleToken = {};

const isDemoRuntime = (value: unknown): value is DemoRuntime =>
  typeof value === "object" && value !== null && ["read", "mutate", "now", "setTime", "advanceTime", "close"].every((key) => typeof Reflect.get(value, key) === "function") &&
  Reflect.get(value, "ready") instanceof Promise && typeof Reflect.get(value, "dataDir") === "string";

const readSlot = (value: unknown): { readonly token: unknown; readonly runtime: unknown } | undefined =>
  typeof value === "object" && value !== null ? { token: Reflect.get(value, "token"), runtime: Reflect.get(value, "runtime") } : undefined;

/** Call per request. Do not keep the instance: a hot reload closes it. */
export function getDemoRuntime(): DemoRuntime {
  const previous = readSlot(Reflect.get(globalThis, slot));
  if (previous?.token === moduleToken && isDemoRuntime(previous.runtime)) return previous.runtime;
  const fromEnv = process.env["STEVE_DEMO_DATA_DIR"];
  const dataDir = fromEnv ?? join(tmpdir(), "steve-demo");
  assertDataDir(dataDir);
  const closeFn: unknown = previous === undefined || previous.runtime === null || typeof previous.runtime !== "object" ? undefined : Reflect.get(previous.runtime, "close");
  const oldClosed = typeof closeFn === "function" ? settle(() => Reflect.apply(closeFn, previous?.runtime, [])) : undefined;
  const clock = createDemoClock({ start: new Date(demoStartIso) });
  const created = createDemoRuntime({ dataDir, clock, ...buildDemoMail(() => clock.now(), dataDir), ...(oldClosed === undefined ? {} : { startAfter: oldClosed }) });
  const entry = { token: moduleToken, runtime: created };
  Reflect.set(globalThis, slot, entry);
  // A failed start frees the slot, if it still holds this instance, so the next call builds a fresh runtime.
  created.ready.catch(() => {
    if (Reflect.get(globalThis, slot) === entry) Reflect.deleteProperty(globalThis, slot);
  });
  return created;
}
