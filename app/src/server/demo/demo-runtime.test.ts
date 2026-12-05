import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agendaLimits } from "@steve/agenda";
import type { AppointmentInput } from "@steve/agenda";
import { writeJsonAtomic } from "../persistence/atomic-json.ts";
import { createDemoClock, demoStartIso } from "./demo-clock.ts";
import { createDemoRuntime, getDemoRuntime } from "./demo-runtime.ts";
import { demoAppointments, demoPersona } from "./demo-seeds.ts";

const demoStart = new Date(demoStartIso);
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "steve-demo-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const make = (extra: { maxQueued?: number; clock?: ReturnType<typeof createDemoClock>; startAfter?: Promise<unknown> } = {}) =>
  createDemoRuntime({ dataDir: dir, clock: createDemoClock({ start: demoStart }), ...extra });
const firstSeed = (): AppointmentInput => {
  const [first] = demoAppointments;
  if (first === undefined) throw new Error("no seed");
  return first;
};
const extra = (id: string): AppointmentInput => ({
  ...firstSeed(),
  id,
  confirmation: { status: "confirmed", reference: `REF-${id}` },
});
const listIds = (runtime: ReturnType<typeof make>) =>
  runtime.read((r) => {
    const listed = r.agenda.list();
    if (listed.status !== "success") throw new Error("list failed");
    return listed.value.map((item) => item.id).sort();
  });
const seedIds = demoAppointments.map((item) => item.id).sort();

describe("seeds", () => {
  it("persona is synthetic Peter Parker", () => {
    expect(demoPersona).toEqual({ firstName: "Peter", lastName: "Parker" });
    for (const seed of demoAppointments) {
      expect(seed.id.startsWith("demo-")).toBe(true);
      expect(seed.location.kind).toBe("physical");
      expect(seed.confirmation.reference?.startsWith("DEMO-")).toBe(true);
    }
  });

  it("fresh dir lists exactly the seeds and their reminders", async () => {
    const runtime = make();
    await runtime.ready;
    expect(await listIds(runtime)).toEqual(seedIds);
    const notifications = await runtime.read(async (r) => {
      const listed = await r.notifications.list();
      if (!listed.ok) throw new Error("list failed");
      return listed.value;
    });
    expect(notifications.filter((n) => n.kind === "reminder-before").map((n) => n.appointmentId).sort()).toEqual(seedIds);
    expect(notifications).toHaveLength(seedIds.length * 2);
    expect(JSON.parse(readFileSync(join(dir, "demo-seed.json"), "utf8"))).toEqual({ version: 1 });
  });

  it("restart does not duplicate", async () => {
    await make().ready;
    const second = make();
    await second.ready;
    expect(await listIds(second)).toEqual(seedIds);
    const count = await second.read(async (r) => {
      const listed = await r.notifications.list();
      return listed.ok ? listed.value.length : -1;
    });
    expect(count).toBe(seedIds.length * 2);
  });

  it("a failed seed without an awaiting caller is not an unhandled rejection and gates later tasks", async () => {
    writeFileSync(join(dir, "demo-seed.json"), "{bad");
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    const runtime = make();
    await wait(30);
    process.off("unhandledRejection", listener);
    expect(unhandled).toEqual([]);
    await expect(runtime.ready).rejects.toThrow("demo seed: corrupt marker");
  });

  it("an already-registered seed without marker still seeds the rest", async () => {
    mkdirSync(dir, { recursive: true });
    writeJsonAtomic(join(dir, "appointments.json"), [demoAppointments[1]]);
    const runtime = make();
    await runtime.ready;
    expect(await listIds(runtime)).toEqual(seedIds);
    expect(JSON.parse(readFileSync(join(dir, "demo-seed.json"), "utf8"))).toEqual({ version: 1 });
  });

  it("a seed crash then restart finishes seeding (reminders already planned)", async () => {
    await make().ready;
    rmSync(join(dir, "demo-seed.json"));
    const runtime = make();
    await runtime.ready;
    expect(await listIds(runtime)).toEqual(seedIds);
  });

  it.each(["{not json", "[]", '{"version":2}', "null", ""])("corrupt marker %j rejects ready and writes nothing", async (marker) => {
    writeFileSync(join(dir, "demo-seed.json"), marker);
    const runtime = make();
    await expect(runtime.ready).rejects.toThrow("demo seed: corrupt marker");
    expect(() => readFileSync(join(dir, "appointments.json"))).toThrow();
    expect(readFileSync(join(dir, "demo-seed.json"), "utf8")).toBe(marker);
  });
});

describe("one writer", () => {
  it("mutation then read returns the new state, also for a new runtime", async () => {
    const runtime = make();
    await runtime.ready;
    const registered = await runtime.mutate((r) => r.agenda.register(extra("demo-new")));
    expect(registered.status).toBe("success");
    expect(await listIds(runtime)).toContain("demo-new");
    const other = make();
    await other.ready;
    expect(await listIds(other)).toContain("demo-new");
  });

  it("two concurrent read-modify-write mutations lose no write", async () => {
    const runtime = make();
    await runtime.ready;
    const task = () =>
      runtime.mutate(async (r) => {
        const listed = r.agenda.list();
        if (listed.status !== "success") throw new Error("list failed");
        const id = `demo-rmw-${listed.value.length}`;
        await wait(5);
        return r.agenda.register(extra(id));
      });
    const [a, b] = await Promise.all([task(), task()]);
    expect(a.status).toBe("success");
    expect(b.status).toBe("success");
    const ids = await listIds(runtime);
    expect(ids).toHaveLength(seedIds.length + 2);
    expect(ids).toEqual(expect.arrayContaining([`demo-rmw-${seedIds.length}`, `demo-rmw-${seedIds.length + 1}`]));
  });

  it("a read started after a mutation sees it", async () => {
    const runtime = make();
    await runtime.ready;
    const mutation = runtime.mutate(async (r) => {
      await wait(10);
      return r.agenda.register(extra("demo-late"));
    });
    const read = listIds(runtime);
    expect(await read).toContain("demo-late");
    await mutation;
  });

  it("a throwing task rejects only itself", async () => {
    const runtime = make();
    await runtime.ready;
    const bad = runtime.mutate(() => {
      throw new Error("boom");
    });
    const bad2 = runtime.read(async () => {
      throw new Error("boom2");
    });
    const good = runtime.read(() => 42);
    await expect(bad).rejects.toThrow("boom");
    await expect(bad2).rejects.toThrow("boom2");
    expect(await good).toBe(42);
  });

  it("does not expose the inner runtime", async () => {
    const runtime = make();
    expect(Object.keys(runtime).sort()).toEqual(["advanceTime", "close", "dataDir", "mutate", "now", "read", "ready", "setTime"]);
    await runtime.ready;
  });
});

describe("clock through the queue", () => {
  it("advanceTime queued after a slow mutation does not change the clock inside it", async () => {
    const clock = createDemoClock({ start: demoStart });
    const runtime = make({ clock });
    await runtime.ready;
    let before = 0;
    let after = 0;
    const slow = runtime.mutate(async (r) => {
      before = clock.now().getTime();
      await wait(15);
      after = clock.now().getTime();
      return r.agenda.list().status;
    });
    const advanced = runtime.advanceTime(1000);
    await Promise.all([slow, advanced]);
    expect(before).toBe(demoStart.getTime());
    expect(after).toBe(demoStart.getTime());
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime() + 1000);
  });

  it("setTime queued after a slow mutation does not change the clock inside it", async () => {
    const clock = createDemoClock({ start: demoStart });
    const runtime = make({ clock });
    await runtime.ready;
    let after = 0;
    const slow = runtime.mutate(async () => {
      await wait(15);
      after = clock.now().getTime();
    });
    const moved = runtime.setTime(new Date(demoStart.getTime() + 9000));
    await Promise.all([slow, moved]);
    expect(after).toBe(demoStart.getTime());
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime() + 9000);
  });

  it("setTime goes through the queue and rejects bad values", async () => {
    const runtime = make();
    await runtime.ready;
    await expect(runtime.setTime(new Date(Number.NaN))).rejects.toThrow("demo clock: invalid time");
    await expect(runtime.advanceTime(-1)).rejects.toThrow("demo clock: invalid time");
    await runtime.setTime(new Date(demoStart.getTime() + 5000));
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime() + 5000);
  });

  it("reminder due state follows the clock", async () => {
    const runtime = make();
    await runtime.ready;
    const dispatch = () =>
      runtime.mutate(async (r) => {
        const report = await r.notifications.dispatchDue();
        if (!report.ok) throw new Error("dispatch failed");
        return report.value.outcomes.filter((o) => o.outcome === "sent").length;
      });
    expect(await dispatch()).toBe(0);
    const first = firstSeed();
    await runtime.setTime(new Date(Date.parse(first.startsAt) - 30 * 60_000));
    expect(await dispatch()).toBe(1);
    expect(await dispatch()).toBe(0);
  });
});

describe("caps", () => {
  it("rejects over maxQueued without running the task, then recovers", async () => {
    const runtime = make({ maxQueued: 2 });
    await runtime.ready;
    let ran = false;
    const first = runtime.mutate(async () => {
      await wait(15);
    });
    const second = runtime.read(() => 1);
    await expect(runtime.read(() => (ran = true))).rejects.toThrow(new RangeError("demo runtime: queue full"));
    await expect(runtime.mutate(() => (ran = true))).rejects.toThrow(RangeError);
    await expect(runtime.advanceTime(1)).rejects.toThrow(RangeError);
    await Promise.all([first, second]);
    expect(ran).toBe(false);
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime());
    expect(await runtime.read(() => "ok")).toBe("ok");
  });

  it("accepts exactly maxQueued tasks", async () => {
    const runtime = make({ maxQueued: 3 });
    await runtime.ready;
    await expect(Promise.all([runtime.read(() => 1), runtime.read(() => 2), runtime.read(() => 3)])).resolves.toEqual([1, 2, 3]);
  });

  it.each([0, 1025, 1.5, Number.NaN, null, "2", -1])("rejects invalid maxQueued %s", (bad) => {
    expect(() => Reflect.apply(createDemoRuntime, undefined, [{ dataDir: dir, clock: createDemoClock({ start: demoStart }), maxQueued: bad }])).toThrow(RangeError);
  });

  it.each([undefined, 1, 1024])("accepts maxQueued %s", async (value) => {
    const runtime = make(value === undefined ? {} : { maxQueued: value });
    await runtime.ready;
  });

  it("keeps the agenda file cap", async () => {
    const entries = Array.from({ length: agendaLimits.maximumConfigurableAppointments }, (_, index) => ({
      ...firstSeed(),
      id: `demo-cap-${index}`,
    }));
    writeJsonAtomic(join(dir, "appointments.json"), entries);
    writeJsonAtomic(join(dir, "demo-seed.json"), { version: 1 });
    const before = readFileSync(join(dir, "appointments.json"), "utf8");
    const runtime = make();
    await runtime.ready;
    const result = await runtime.mutate((r) => r.agenda.register(extra("demo-one-more")));
    expect(result.status).toBe("error");
    expect(readFileSync(join(dir, "appointments.json"), "utf8")).toBe(before);
  });
});

describe("data dir", () => {
  it.each(["relative/dir", "", () => join(dir, "bad\0dir")])("createDemoRuntime rejects %s", (bad) => {
    const dataDir = typeof bad === "function" ? bad() : bad;
    expect(() => createDemoRuntime({ dataDir, clock: createDemoClock({ start: demoStart }) })).toThrow(new TypeError("demo runtime: invalid data dir"));
  });
});

describe("singleton", () => {
  const slot = Symbol.for("steve.demo-runtime");
  const store = {
    get: (): unknown => Reflect.get(globalThis, slot),
    set: (value: unknown): void => void Reflect.set(globalThis, slot, value),
    clear: (): void => void Reflect.deleteProperty(globalThis, slot),
  };
  let savedEnv: string | undefined;
  let savedSlot: unknown;
  beforeEach(() => {
    savedEnv = process.env["STEVE_DEMO_DATA_DIR"];
    savedSlot = store.get();
    store.clear();
  });
  afterEach(() => {
    if (savedEnv === undefined) delete process.env["STEVE_DEMO_DATA_DIR"];
    else process.env["STEVE_DEMO_DATA_DIR"] = savedEnv;
    if (savedSlot === undefined) store.clear();
    else store.set(savedSlot);
  });

  it("returns the same instance", async () => {
    process.env["STEVE_DEMO_DATA_DIR"] = dir;
    const first = getDemoRuntime();
    expect(getDemoRuntime()).toBe(first);
    await first.ready;
  });

  it.each(["relative/dir", ""])("rejects data dir %j and stores nothing", (bad) => {
    process.env["STEVE_DEMO_DATA_DIR"] = bad;
    expect(() => getDemoRuntime()).toThrow(TypeError);
    expect(store.get()).toBeUndefined();
  });
});

describe("failed start gates the queue", () => {
  const corrupt = "demo seed: corrupt marker";
  it("read, mutate, now, setTime and advanceTime do not run and reject with the seed error", async () => {
    writeFileSync(join(dir, "demo-seed.json"), "{bad");
    const runtime = make();
    let ran = 0;
    await expect(runtime.read(() => ++ran)).rejects.toThrow(corrupt);
    await expect(runtime.mutate(() => ++ran)).rejects.toThrow(corrupt);
    await expect(runtime.setTime(new Date(demoStart.getTime() + 1000))).rejects.toThrow(corrupt);
    await expect(runtime.advanceTime(1000)).rejects.toThrow(corrupt);
    expect(ran).toBe(0);
    await expect(runtime.now()).rejects.toThrow(corrupt);
    expect(() => readFileSync(join(dir, "demo-clock.json"))).toThrow();
    expect(() => readFileSync(join(dir, "appointments.json"))).toThrow();
  });
});

describe("clock persistence", () => {
  const clockPath = () => join(dir, "demo-clock.json");
  it("survives a restart", async () => {
    const first = make();
    await first.ready;
    await first.advanceTime(3_600_000);
    expect(JSON.parse(readFileSync(clockPath(), "utf8"))).toEqual({ version: 1, now: new Date(demoStart.getTime() + 3_600_000).toISOString() });
    await first.setTime(new Date(demoStart.getTime() + 7_200_000));
    const second = make();
    await second.ready;
    expect((await second.now()).getTime()).toBe(demoStart.getTime() + 7_200_000);
  });

  it("a missing file keeps the given clock and writes nothing", async () => {
    const runtime = make();
    await runtime.ready;
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime());
    expect(() => readFileSync(clockPath())).toThrow();
  });

  const iso = new Date(demoStart.getTime() + 1000).toISOString();
  it.each([
    ["invalid json", "{bad"],
    ["empty", ""],
    ["array", "[]"],
    ["wrong version", JSON.stringify({ version: 2, now: iso })],
    ["missing version", JSON.stringify({ now: iso })],
    ["unknown key", JSON.stringify({ version: 1, now: iso, extra: 1 })],
    ["missing now", JSON.stringify({ version: 1 })],
    ["non-string now", JSON.stringify({ version: 1, now: 5 })],
    ["non-iso now", JSON.stringify({ version: 1, now: "yesterday" })],
    ["calendar-invalid now", JSON.stringify({ version: 1, now: "2026-02-31T08:00:00.000Z" })],
    ["out of bound now", JSON.stringify({ version: 1, now: "2030-01-01T00:00:00.000Z" })],
    ["over 1 KiB", JSON.stringify({ version: 1, now: iso }) + " ".repeat(1100)],
  ])("%s fails closed: ready rejects and nothing is written", async (_name, content) => {
    writeFileSync(clockPath(), content);
    const runtime = make();
    await expect(runtime.ready).rejects.toThrow();
    await expect(runtime.read(() => 1)).rejects.toThrow();
    expect(() => readFileSync(join(dir, "appointments.json"))).toThrow();
    expect(() => readFileSync(join(dir, "demo-seed.json"))).toThrow();
    expect(readFileSync(clockPath(), "utf8")).toBe(content);
  });

  it("names the clock file in the error", async () => {
    writeFileSync(clockPath(), "{bad");
    await expect(make().ready).rejects.toThrow("demo clock: corrupt file");
  });

  it("accepts a clock file of exactly 1 KiB", async () => {
    const base = JSON.stringify({ version: 1, now: iso });
    writeFileSync(clockPath(), base + " ".repeat(1024 - base.length));
    const runtime = make();
    await runtime.ready;
    expect((await runtime.now()).toISOString()).toBe(iso);
  });

  it("a failed write restores the time and rejects", async () => {
    const runtime = make();
    await runtime.ready;
    mkdirSync(clockPath());
    await expect(runtime.advanceTime(5000)).rejects.toThrow();
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime());
    await expect(runtime.setTime(new Date(demoStart.getTime() + 9000))).rejects.toThrow();
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime());
    rmSync(clockPath(), { recursive: true });
    await runtime.advanceTime(5000);
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime() + 5000);
  });

  it("a rejected bad time writes nothing", async () => {
    const runtime = make();
    await runtime.ready;
    await expect(runtime.advanceTime(-1)).rejects.toThrow("demo clock: invalid time");
    expect(() => readFileSync(clockPath())).toThrow();
  });
});

describe("marker file", () => {
  const markerPath = () => join(dir, "demo-seed.json");
  it.each([
    ["unknown key", '{"version":1,"extra":true}'],
    ["over 1 KiB", '{"version":1}' + " ".repeat(1100)],
  ])("%s rejects ready and writes nothing", async (_name, content) => {
    writeFileSync(markerPath(), content);
    await expect(make().ready).rejects.toThrow("demo seed: corrupt marker");
    expect(() => readFileSync(join(dir, "appointments.json"))).toThrow();
  });

  it("accepts a marker of exactly 1 KiB", async () => {
    const base = '{"version":1}';
    writeFileSync(markerPath(), base + " ".repeat(1024 - base.length));
    await make().ready;
    expect(() => readFileSync(join(dir, "appointments.json"))).toThrow();
  });
});

describe("seed fail-fast", () => {
  const first = () => Date.parse(firstSeed().startsAt) - 60 * 60_000;
  const makeAt = (time: number) => createDemoRuntime({ dataDir: dir, clock: createDemoClock({ start: new Date(time) }) });
  it.each([0, 1])("a clock %i ms past the first reminder time rejects and writes nothing", async (delta) => {
    await expect(makeAt(first() + delta).ready).rejects.toThrow("demo seed: clock past seed reminders");
    expect(() => readFileSync(join(dir, "appointments.json"))).toThrow();
    expect(() => readFileSync(join(dir, "demo-seed.json"))).toThrow();
  });

  it("a clock 1 ms before the first reminder seeds", async () => {
    await makeAt(first() - 1).ready;
    expect(readFileSync(join(dir, "demo-seed.json"), "utf8")).toBe('{"version":1}');
  });

  it("an existing marker skips the check", async () => {
    await make().ready;
    await makeAt(first() + 86_400_000).ready;
  });
});

describe("seed data is frozen", () => {
  it("cannot be mutated", () => {
    expect(Object.isFrozen(demoAppointments)).toBe(true);
    expect(() => Reflect.apply(Array.prototype.push, demoAppointments, [1])).toThrow(TypeError);
    for (const seed of demoAppointments) {
      for (const part of [seed, seed.confirmation, seed.practitioner, seed.location]) expect(Object.isFrozen(part)).toBe(true);
      expect(Reflect.set(seed, "id", "x")).toBe(false);
      expect(Reflect.set(seed.location, "kind", "x")).toBe(false);
    }
  });
});

describe("singleton failure and shape", () => {
  const slot = Symbol.for("steve.demo-runtime");
  let savedEnv: string | undefined;
  let savedSlot: unknown;
  beforeEach(() => {
    savedEnv = process.env["STEVE_DEMO_DATA_DIR"];
    savedSlot = Reflect.get(globalThis, slot);
    Reflect.deleteProperty(globalThis, slot);
    process.env["STEVE_DEMO_DATA_DIR"] = dir;
  });
  afterEach(() => {
    if (savedEnv === undefined) delete process.env["STEVE_DEMO_DATA_DIR"];
    else process.env["STEVE_DEMO_DATA_DIR"] = savedEnv;
    if (savedSlot === undefined) Reflect.deleteProperty(globalThis, slot);
    else Reflect.set(globalThis, slot, savedSlot);
  });

  it("a failed start frees the slot so the next call builds a fresh runtime", async () => {
    writeFileSync(join(dir, "demo-seed.json"), "{bad");
    const failed = getDemoRuntime();
    await expect(failed.ready).rejects.toThrow("demo seed: corrupt marker");
    await wait(0);
    expect(Reflect.get(globalThis, slot)).toBeUndefined();
    rmSync(join(dir, "demo-seed.json"));
    const fresh = getDemoRuntime();
    expect(fresh).not.toBe(failed);
    await fresh.ready;
    expect(getDemoRuntime()).toBe(fresh);
  });

  it("a failed start does not clear a newer instance in the slot", async () => {
    writeFileSync(join(dir, "demo-seed.json"), "{bad");
    const failed = getDemoRuntime();
    const other = make();
    const otherEntry = { token: {}, runtime: other };
    Reflect.set(globalThis, slot, otherEntry);
    await expect(failed.ready).rejects.toThrow();
    await wait(0);
    expect(Reflect.get(globalThis, slot)).toBe(otherEntry);
    await other.ready.catch(() => undefined);
  });

  const shape = { read() {}, mutate() {}, now() {}, setTime() {}, advanceTime() {}, close() {}, ready: Promise.resolve() };
  it.each([
    ["no now", { ...shape, now: undefined }],
    ["no close", { ...shape, close: undefined }],
    ["ready not a promise", { ...shape, ready: 1 }],
    ["thenable ready", { ...shape, ready: { then() {} } }],
  ])("a slot runtime with %s is replaced", async (_name, fake) => {
    await getDemoRuntime().ready;
    Reflect.set(globalThis, slot, { token: Reflect.get(Reflect.get(globalThis, slot), "token"), runtime: fake });
    const built = getDemoRuntime();
    expect(built).not.toBe(fake);
    await built.ready;
  });
});

describe("now() is a queued, gated read", () => {
  it("setTime then now without awaiting resolves to the new time", async () => {
    const runtime = make();
    const at = new Date(demoStart.getTime() + 4000);
    void runtime.setTime(at);
    expect((await runtime.now()).getTime()).toBe(at.getTime());
  });

  it("advanceTime after a slow mutation: now sees the advance, the mutation sees the old time", async () => {
    const clock = createDemoClock({ start: demoStart });
    const runtime = make({ clock });
    await runtime.ready;
    let seen = 0;
    const slow = runtime.mutate(async () => {
      await wait(15);
      seen = clock.now().getTime();
    });
    const advanced = runtime.advanceTime(5000);
    const at = runtime.now();
    expect((await at).getTime()).toBe(demoStart.getTime() + 5000);
    await Promise.all([slow, advanced]);
    expect(seen).toBe(demoStart.getTime());
  });

  it("returns a fresh copy", async () => {
    const runtime = make();
    const first = await runtime.now();
    first.setTime(0);
    expect((await runtime.now()).getTime()).toBe(demoStart.getTime());
  });

  it("waits for the seed", async () => {
    const order: string[] = [];
    const runtime = make();
    void runtime.ready.then(() => order.push("ready"));
    await runtime.now().then(() => order.push("now"));
    expect(order).toEqual(["ready", "now"]);
  });

  it("counts toward maxQueued", async () => {
    const runtime = make({ maxQueued: 2 });
    await runtime.ready;
    const slow = runtime.mutate(() => wait(15));
    const first = runtime.now();
    await expect(runtime.now()).rejects.toThrow(new RangeError("demo runtime: queue full"));
    await Promise.all([slow, first]);
  });

  it("rejects with the start error after a failed start", async () => {
    writeFileSync(join(dir, "demo-seed.json"), "{bad");
    await expect(make().now()).rejects.toThrow("demo seed: corrupt marker");
  });
});

describe("close", () => {
  it("tasks queued before close run, tasks after reject, close resolves after the pending task", async () => {
    const runtime = make();
    await runtime.ready;
    const order: string[] = [];
    const slow = runtime.mutate(async () => {
      await wait(15);
      order.push("slow");
    });
    const queuedRead = runtime.read(() => order.push("read"));
    const closed = runtime.close().then(() => order.push("closed"));
    const closedAgain = runtime.close();
    for (const call of [() => runtime.read(() => 1), () => runtime.mutate(() => 1), () => runtime.now(), () => runtime.setTime(demoStart), () => runtime.advanceTime(1)]) {
      await expect(call()).rejects.toThrow(new Error("demo runtime: closed"));
    }
    await Promise.all([slow, queuedRead, closed, closedAgain]);
    expect(order).toEqual(["slow", "read", "closed"]);
    await expect(runtime.close()).resolves.toBeUndefined();
    await expect(runtime.read(() => 1)).rejects.toThrow("demo runtime: closed");
  });

  it("a task that awaits close() rejects instead of deadlocking, and the runtime still works", async () => {
    const runtime = make();
    const outcome = runtime.mutate(() => runtime.close()).then(
      () => "resolved",
      (error: unknown) => (error instanceof Error ? error.message : "other"),
    );
    const timeout = wait(500).then(() => "deadlock");
    expect(await Promise.race([outcome, timeout])).toBe("demo runtime: close inside task");
    expect(await runtime.read(() => 1)).toBe(1);
    await expect(runtime.close()).resolves.toBeUndefined();
    await expect(runtime.read(() => 1)).rejects.toThrow("demo runtime: closed");
  });

  it("a rejected task is not run after close", async () => {
    const runtime = make();
    await runtime.ready;
    await runtime.close();
    let ran = false;
    await expect(runtime.mutate(() => (ran = true))).rejects.toThrow("closed");
    expect(ran).toBe(false);
  });

  it("startAfter settles first, also when it rejects", async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((_, reject) => {
      release = () => reject(new Error("old close failed"));
    });
    const runtime = make({ startAfter: gate.finally(() => order.push("gate")) });
    void runtime.ready.then(() => order.push("ready"));
    await wait(10);
    expect(order).toEqual([]);
    release();
    await runtime.ready;
    expect(order).toEqual(["gate", "ready"]);
  });
});

describe("data dir must be normalized", () => {
  it.each([
    ["dotdot", () => "/tmp/a/../b"],
    ["trailing dotdot", () => `${dir}/x/..`],
    ["dot segment", () => `${dir}/./x`],
    ["double slash", () => `${dir}//x`],
    ["trailing slash", () => `${dir}/x/`],
    ["relative", () => "a/b"],
    ["bare dotdot", () => ".."],
  ])("createDemoRuntime rejects %s", (_name, build) => {
    expect(() => createDemoRuntime({ dataDir: build(), clock: createDemoClock({ start: demoStart }) })).toThrow(new TypeError("demo runtime: invalid data dir"));
  });

  it("accepts a normalized temp dir", async () => {
    await make().ready;
  });
});

describe("hot reload", () => {
  const slot = Symbol.for("steve.demo-runtime");
  let savedEnv: string | undefined;
  let savedSlot: unknown;
  beforeEach(() => {
    savedEnv = process.env["STEVE_DEMO_DATA_DIR"];
    savedSlot = Reflect.get(globalThis, slot);
    Reflect.deleteProperty(globalThis, slot);
    process.env["STEVE_DEMO_DATA_DIR"] = dir;
  });
  afterEach(() => {
    if (savedEnv === undefined) delete process.env["STEVE_DEMO_DATA_DIR"];
    else process.env["STEVE_DEMO_DATA_DIR"] = savedEnv;
    if (savedSlot === undefined) Reflect.deleteProperty(globalThis, slot);
    else Reflect.set(globalThis, slot, savedSlot);
    vi.resetModules();
  });
  const reload = async () => {
    vi.resetModules();
    return import("./demo-runtime.ts");
  };

  it("a second module evaluation replaces and closes the old runtime without losing a write", async () => {
    const first = getDemoRuntime();
    await first.ready;
    let finished = false;
    const slow = first.mutate(async (r) => {
      await wait(30);
      const added = r.agenda.register(extra("demo-late"));
      if (added.status !== "success") throw new Error("add failed");
      finished = true;
    });
    const second = (await reload()).getDemoRuntime();
    expect(second).not.toBe(first);
    await expect(first.read(() => 1)).rejects.toThrow(new Error("demo runtime: closed"));
    await second.ready;
    expect(finished).toBe(true);
    await slow;
    expect(await listIds(second)).toContain("demo-late");
  });

  it("a task that calls the same runtime rejects at once with the re-entrant error and the runtime keeps working", async () => {
    const runtime = make();
    await runtime.ready;
    const calls: Record<string, (r: typeof runtime) => Promise<unknown>> = {
      read: (r) => r.read(() => 1),
      mutate: (r) => r.mutate(() => 1),
      now: (r) => r.now(),
      setTime: (r) => r.setTime(demoStart),
      advanceTime: (r) => r.advanceTime(1),
    };
    for (const [name, call] of Object.entries(calls)) {
      const outcome = runtime.mutate(async () => { await call(runtime); }).then(() => "resolved", (error: unknown) => String(error));
      expect(await Promise.race([outcome, wait(500).then(() => "deadlock")]), name).toBe("Error: demo runtime: re-entrant call");
    }
    expect(await runtime.read(() => "alive")).toBe("alive");
  });

  it("a re-entrant call after an await or in a nested async function is rejected too", async () => {
    const runtime = make();
    await runtime.ready;
    const nested = async () => {
      await wait(1);
      return runtime.read(() => 1);
    };
    const outcome = runtime.read(async () => {
      await wait(1);
      return nested();
    }).then(() => "resolved", (error: unknown) => String(error));
    expect(await Promise.race([outcome, wait(500).then(() => "deadlock")])).toBe("Error: demo runtime: re-entrant call");
    expect(await runtime.read(() => "alive")).toBe("alive");
  });

  it("one module evaluation returns the same instance", async () => {
    const module = await reload();
    const a = module.getDemoRuntime();
    expect(module.getDemoRuntime()).toBe(a);
    await a.ready;
  });

  it("a failing old close does not stop the new start", async () => {
    Reflect.set(globalThis, slot, { token: {}, runtime: { close: () => Promise.reject(new Error("boom")) } });
    await getDemoRuntime().ready;
    Reflect.deleteProperty(globalThis, slot);
    Reflect.set(globalThis, slot, { token: {}, runtime: { close: () => { throw new Error("boom"); } } });
    await getDemoRuntime().ready;
  });

  it.each([["empty object", {}], ["bare old-shape runtime", { read() {}, mutate() {}, now() {}, setTime() {}, advanceTime() {}, ready: Promise.resolve() }], ["null", null], ["string", "x"]])("a slot holding %s is replaced", async (_name, junk) => {
    Reflect.set(globalThis, slot, junk);
    const built = getDemoRuntime();
    await built.ready;
    expect(getDemoRuntime()).toBe(built);
  });

  it.each(["/tmp/a/../b", "/tmp/x/.."])("getDemoRuntime rejects %s and leaves the slot empty", (bad) => {
    process.env["STEVE_DEMO_DATA_DIR"] = bad;
    expect(() => getDemoRuntime()).toThrow(new TypeError("demo runtime: invalid data dir"));
    expect(Reflect.get(globalThis, slot)).toBeUndefined();
  });

  it("a bad data dir throws before the old runtime is closed", async () => {
    const old = getDemoRuntime();
    await old.ready;
    const module = await reload();
    process.env["STEVE_DEMO_DATA_DIR"] = "/tmp/a/../b";
    expect(() => module.getDemoRuntime()).toThrow(TypeError);
    await expect(old.mutate(() => 1)).resolves.toBe(1);
    expect(Reflect.get(Reflect.get(globalThis, slot), "runtime")).toBe(old);
  });
});
