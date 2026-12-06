import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJourneyRuntime } from "../journey/runtime.ts";
import { createFilePendingConfirmationStore, parsePendingConfirmation } from "../journey/pending-confirmations.ts";
import { createFileReceivedDocumentStore } from "../journey/received-document-store.ts";
import type { ReceivedMessageRecord } from "../journey/received-document-store.ts";
import { POST } from "../app/api/mail/scripted/route.ts";
import { createDemoClock, demoStartIso } from "./demo/demo-clock.ts";
import { createDemoRuntime, getDemoRuntime } from "./demo/demo-runtime.ts";
import { buildDemoMail, findScriptedMail } from "./demo/demo-mail.ts";
import { createScriptedMailIntake } from "./mail-intake/scripted-mail-intake.ts";

// Regression table: one row per case a reviewer cited. Each row runs the real code.
const slot = Symbol.for("steve.demo-runtime");
const mailId = "demo-mail-confirmation-1";
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const at = () => new Date("2026-12-01T08:00:00Z");
const clock = () => createDemoClock({ start: new Date(demoStartIso) });

let dir: string;
let savedEnv: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "followups-table-"));
  savedEnv = process.env["STEVE_DEMO_DATA_DIR"];
  process.env["STEVE_DEMO_DATA_DIR"] = dir;
  Reflect.deleteProperty(globalThis, slot);
});
afterEach(() => {
  vi.unstubAllEnvs();
  Reflect.deleteProperty(globalThis, slot);
  if (savedEnv === undefined) delete process.env["STEVE_DEMO_DATA_DIR"];
  else process.env["STEVE_DEMO_DATA_DIR"] = savedEnv;
  rmSync(dir, { recursive: true, force: true });
});

const post = (body: unknown) => POST(new Request("http://localhost/api/mail/scripted", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const pendingRecord = { id: "m1", confirmation: { reference: "c", startsAt: "2026-12-02T10:00:00Z", endsAt: "2026-12-02T11:00:00Z" }, status: "pending" };
const stored = (id: string): ReceivedMessageRecord => ({
  providerMessageId: id,
  documents: [{ attachmentId: "a", fileName: "a.txt", mimeType: "text/plain", bytes: new Uint8Array([1, 2]) }],
});

const rows: readonly (readonly [string, () => Promise<void>])[] = [
  ["PR 293: now() waits behind queued tasks (FIFO)", async () => {
    const runtime = createDemoRuntime({ dataDir: dir, clock: clock() });
    await runtime.ready;
    const order: string[] = [];
    const slow = runtime.mutate(async () => {
      await wait(20);
      order.push("task");
    });
    const time = runtime.now().then(() => order.push("now"));
    await Promise.all([slow, time]);
    expect(order).toEqual(["task", "now"]);
  }],
  ["PR 293: absolute data dir with .. is rejected", async () => {
    expect(() => createDemoRuntime({ dataDir: "/tmp/a/../b", clock: clock() })).toThrow(new TypeError("demo runtime: invalid data dir"));
  }],
  ["PR 295: a queued task awaiting close() does not deadlock", async () => {
    const runtime = createDemoRuntime({ dataDir: dir, clock: clock() });
    const outcome = runtime.mutate(() => runtime.close()).then(() => "resolved", (error: unknown) => String(error));
    expect(await Promise.race([outcome, wait(500).then(() => "deadlock")])).toBe("Error: demo runtime: close inside task");
    await expect(runtime.close()).resolves.toBeUndefined();
  }],
  ["PR 295: a bare PR 293 runtime in the global slot is closed on replacement", async () => {
    const close = vi.fn(() => Promise.resolve());
    Reflect.set(globalThis, slot, { token: {}, runtime: { close } });
    const built = getDemoRuntime();
    await built.ready;
    expect(close).toHaveBeenCalledTimes(1);
    expect(getDemoRuntime()).toBe(built);
  }],
  ["PR 299: received store heals an identical duplicate in spill", async () => {
    const path = join(dir, "r.json");
    const spillPath = join(dir, "s.json");
    const store = createFileReceivedDocumentStore({ path, spillPath });
    store.add(stored("m1"));
    writeFileSync(spillPath, readFileSync(path, "utf8"));
    expect(store.count()).toBe(1);
    store.remove("none");
    expect(JSON.parse(readFileSync(spillPath, "utf8"))).toEqual([]);
  }],
  ["PR 299: received store throws on a differing duplicate", async () => {
    const path = join(dir, "r.json");
    const spillPath = join(dir, "s.json");
    const store = createFileReceivedDocumentStore({ path, spillPath });
    store.add(stored("m1"));
    const other = JSON.parse(readFileSync(path, "utf8"));
    other[0].documents[0].fileName = "other.txt";
    writeFileSync(spillPath, JSON.stringify(other));
    expect(() => store.count()).toThrow("duplicate id across files");
  }],
  ["PR 300: STEVE_DEMO_MODE unset, 0, true give 404; 1 does not", async () => {
    for (const value of [undefined, "0", "true"]) {
      vi.stubEnv("STEVE_DEMO_MODE", value);
      expect((await post({ mailId })).status).toBe(404);
    }
    vi.stubEnv("STEVE_DEMO_MODE", "1");
    expect((await post({ mailId })).status).not.toBe(404);
  }],
  ["PR 300: a body over 1 KB gives 400", async () => {
    vi.stubEnv("STEVE_DEMO_MODE", "1");
    expect((await post({ mailId, pad: "x".repeat(2000) })).status).toBe(400);
  }],
  ["PR 300: a corrupt outbox row with the catalog id does not lose the confirmation", async () => {
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), JSON.stringify([{ id: mailId, event: {} }]));
    const runtime = createJourneyRuntime({ dataDir: dir, now: at, ...buildDemoMail(at, dir) });
    const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(runtime)) }, dataDir: dir });
    await intake.receive(findScriptedMail(mailId));
    expect((await runtime.pendingConfirmations()).items.map((p) => p.id)).toEqual([mailId]);
    expect(JSON.parse(readFileSync(join(dir, "inbound-confirmation-outbox.json"), "utf8"))).toEqual([]);
  }],
  ["PR 300: memory beats a stale disk row with the catalog id after a failed outbox write", async () => {
    const path = join(dir, "inbound-confirmation-outbox.json");
    const stale = JSON.stringify([{ id: mailId, event: {} }]);
    writeFileSync(path, stale);
    const base = createJourneyRuntime({ dataDir: dir, now: at, ...buildDemoMail(at, dir) });
    let blocked = false;
    let handoffs = 0;
    const runtime = {
      ...base,
      receiveInboundMessage: async (input: unknown) => {
        const result = await base.receiveInboundMessage(input);
        if (!blocked) {
          blocked = true;
          rmSync(path);
          mkdirSync(path);
        }
        return result;
      },
      receiveEmailConfirmation: (event: unknown) =>
        ++handoffs === 1 ? Promise.resolve({ status: "error", reason: "store-failed" } as const) : base.receiveEmailConfirmation(event),
    };
    const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(runtime)) }, dataDir: dir });
    expect((await intake.receive(findScriptedMail(mailId))).status).toBe("retry-needed");
    rmSync(path, { recursive: true });
    writeFileSync(path, stale);
    await intake.receive(findScriptedMail(mailId));
    expect((await base.pendingConfirmations()).items.map((p) => p.id)).toEqual([mailId]);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([]);
  }],
  ["PR 302: an ignored record with an unknown pendingReason is rejected (a known one is stripped, see PR 306)", async () => {
    expect(() => parsePendingConfirmation({ ...pendingRecord, status: "ignored", pendingReason: "nope" })).toThrow();
    expect(parsePendingConfirmation({ ...pendingRecord, status: "ignored" })).toMatchObject({ status: "ignored" });
  }],
  ["PR 302: a corrupt pending file gives store-failed and no write", async () => {
    const file = join(dir, "pending-confirmations.json");
    writeFileSync(file, "not json");
    const runtime = createJourneyRuntime({ dataDir: dir, now: at });
    const storeFailed = { status: "error", reason: "store-failed" };
    await expect(runtime.validateEmailConfirmation("m1")).resolves.toEqual(storeFailed);
    await expect(runtime.ignoreEmailConfirmation("m1")).resolves.toEqual(storeFailed);
    await expect(runtime.pendingConfirmations()).rejects.toThrow();
    expect(readFileSync(file, "utf8")).toBe("not json");
  }],
  ["PR 306: pending-confirmations.ts:130 an ignored record with a legacy pendingReason loads without it", async () => {
    const file = join(dir, "pending-confirmations.json");
    writeFileSync(file, JSON.stringify([{ ...pendingRecord, status: "ignored", pendingReason: "time-mismatch" }]));
    const runtime = createJourneyRuntime({ dataDir: dir, now: at });
    await expect(runtime.pendingConfirmations()).resolves.toEqual({ items: [], count: 0 });
    const [item] = createFilePendingConfirmationStore({ path: file }).list();
    expect(item).toMatchObject({ id: "m1", status: "ignored" });
    expect(item).not.toHaveProperty("pendingReason");
    expect(() => parsePendingConfirmation({ ...pendingRecord, status: "validated", appointmentId: "a", pendingReason: "time-mismatch" })).toThrow();
    expect(() => parsePendingConfirmation({ ...pendingRecord, status: "ignored", appointmentId: "a" })).toThrow();
  }],
  ["PR 306: demo-runtime a task calling its own runtime is rejected, not deadlocked", async () => {
    const runtime = createDemoRuntime({ dataDir: dir, clock: clock() });
    await runtime.ready;
    const outcome = runtime.mutate(() => runtime.read(() => 1)).then(() => "resolved", (error: unknown) => String(error));
    expect(await Promise.race([outcome, wait(500).then(() => "deadlock")])).toBe("Error: demo runtime: re-entrant call");
    await expect(runtime.now()).resolves.toBeInstanceOf(Date);
  }],
  ["PR 306: scripted-mail-intake same-id replace-all with duplicate outbox rows", async () => {
    writeFileSync(join(dir, "inbound-confirmation-outbox.json"), JSON.stringify([{ id: mailId, event: {} }, { id: mailId, event: {} }, { id: mailId, event: {} }]));
    const runtime = createJourneyRuntime({ dataDir: dir, now: at, ...buildDemoMail(at, dir) });
    const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(runtime)) }, dataDir: dir });
    const result = await intake.receive(findScriptedMail(mailId));
    expect(result.handoffs).toEqual([{ id: mailId, status: "pending" }]);
    expect(JSON.parse(readFileSync(join(dir, "inbound-confirmation-outbox.json"), "utf8"))).toEqual([]);
  }],
  ["PR 306: received-document-store reads do not write, add heals", async () => {
    const path = join(dir, "r.json");
    const spillPath = join(dir, "s.json");
    const store = createFileReceivedDocumentStore({ path, spillPath });
    store.add(stored("m1"));
    writeFileSync(spillPath, readFileSync(path, "utf8"));
    const before = readFileSync(spillPath, "utf8");
    expect(store.count()).toBe(1);
    expect(store.get("m1")).toBeDefined();
    expect(readFileSync(spillPath, "utf8")).toBe(before);
    store.add(stored("m2"));
    expect(JSON.parse(readFileSync(spillPath, "utf8"))).toEqual([]);
  }],
  ["PR 306: scripted-mail-intake crash-window replay of a lost confirmation", async () => {
    const intents = join(dir, "inbound-confirmation-intents.json");
    writeFileSync(intents, JSON.stringify([{ id: mailId, message: findScriptedMail(mailId) }]));
    const runtime = createJourneyRuntime({ dataDir: dir, now: at, ...buildDemoMail(at, dir) });
    const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(runtime)) }, dataDir: dir });
    const result = await intake.receive(findScriptedMail("demo-mail-confirmation-2"));
    expect(result.handoffs.map((h) => h.id).sort()).toEqual([mailId, "demo-mail-confirmation-2"]);
    expect((await runtime.pendingConfirmations()).items.map((p) => p.id).sort()).toEqual([mailId, "demo-mail-confirmation-2"]);
    expect(JSON.parse(readFileSync(intents, "utf8"))).toEqual([]);
    expect(JSON.parse(readFileSync(join(dir, "inbound-confirmation-outbox.json"), "utf8"))).toEqual([]);
  }],
  ["PR 306: scripted-mail-intake an intent held only in memory is never dropped before the outbox write", async () => {
    const outboxPath = join(dir, "inbound-confirmation-outbox.json");
    const intentPath = join(dir, "inbound-confirmation-intents.json");
    const base = createJourneyRuntime({ dataDir: dir, now: at, ...buildDemoMail(at, dir) });
    let blocked = false;
    let handoffs = 0;
    const runtime = {
      ...base,
      receiveInboundMessage: async (input: unknown) => {
        const result = await base.receiveInboundMessage(input);
        if (!blocked) mkdirSync(outboxPath);
        blocked = true;
        return result;
      },
      receiveEmailConfirmation: (event: Parameters<typeof base.receiveEmailConfirmation>[0]) =>
        ++handoffs === 1 ? Promise.resolve({ status: "error", reason: "store-failed" } as const) : base.receiveEmailConfirmation(event),
    };
    const intake = createScriptedMailIntake({ demo: { mutate: (task) => Promise.resolve(task(runtime)) }, dataDir: dir });
    await intake.receive(findScriptedMail(mailId));
    rmSync(outboxPath, { recursive: true });
    // The next receive ends early (invalid message): M1 must be in the outbox or still an intent.
    await intake.receive({ providerMessageId: "bad" });
    const rows = (path: string): { id: string }[] => JSON.parse(readFileSync(path, "utf8"));
    const durable = [...rows(outboxPath), ...rows(intentPath)].map((r) => r.id);
    expect(durable).toContain(mailId);
  }],
];

describe("review follow-ups regression table", () => {
  it.each(rows)("%s", async (_name, run) => {
    await run();
  });
});
