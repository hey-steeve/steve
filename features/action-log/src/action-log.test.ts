import { describe, expect, it } from "vitest";
import type { NewActionLogEntry } from "@steve/shared";
import { createActionLog } from "./action-log.ts";
import { MAX_DETAIL_LENGTH } from "./sanitize-detail.ts";
import { createInMemoryActionLogStorage } from "./storage.ts";

function setup(maxEntries?: number) {
  let n = 0;
  const storage = createInMemoryActionLogStorage(
    maxEntries === undefined ? {} : { maxEntries },
  );
  const log = createActionLog({ storage, generateId: () => `id-${++n}` });
  return { log, storage };
}

const steve: NewActionLogEntry = {
  actor: { kind: "steve" },
  action: "proposal",
  at: "2026-12-01T10:00:00Z",
  outcome: { status: "success" },
  subject: { kind: "proposal", id: "p-1" },
};
const partner: NewActionLogEntry = {
  actor: { kind: "partner", partnerId: "dr-demo", simulated: true },
  action: "booking",
  at: "2026-12-01T10:05:00Z",
  outcome: { status: "failure", detail: "no slot" },
  subject: { kind: "booking", id: "b-1" },
};
const user: NewActionLogEntry = {
  actor: { kind: "user" },
  action: "answer",
  at: "2026-12-01T10:10:00Z",
  outcome: { status: "success" },
  subject: { kind: "answer", id: "a-1" },
};

async function fill(log: ReturnType<typeof setup>["log"]) {
  for (const e of [steve, partner, user]) await log.append(e);
}

describe("action log", () => {
  it("reads entries back in append order with id and seq", async () => {
    const { log } = setup();
    await fill(log);
    const all = await log.read();
    expect(all.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(all.map((e) => e.id)).toEqual(["id-1", "id-2", "id-3"]);
    expect(all[1]).toMatchObject(partner);
  });

  it.each([
    ["steve", 1],
    ["partner", 2],
    ["user", 3],
  ] as const)("filters by actor kind %s", async (kind, seq) => {
    const { log } = setup();
    await fill(log);
    expect((await log.read({ actorKind: kind })).map((e) => e.seq)).toEqual([
      seq,
    ]);
  });

  it("filters by subject kind and id", async () => {
    const { log } = setup();
    await fill(log);
    await log.append({ ...steve, subject: { kind: "proposal", id: "p-2" } });
    await log.append({ ...steve, subject: { kind: "call", id: "p-1" } });
    const found = await log.read({ subject: { kind: "proposal", id: "p-1" } });
    expect(found.map((e) => e.seq)).toEqual([1]);
  });

  it("exposes only append and read", () => {
    expect(Object.keys(setup().log).sort()).toEqual(["append", "read"]);
  });

  it("does not change the log when a returned entry is mutated", async () => {
    const { log } = setup();
    const res = await log.append(steve);
    if (!res.ok) throw new Error("append failed");
    Object.assign(res.value.outcome, { status: "failure" });
    const [first] = await log.read();
    if (first === undefined) throw new Error("empty");
    Object.assign(first.actor, { kind: "user" });
    expect((await log.read())[0]).toMatchObject(steve);
  });

  it("does not change the stored entry when the input is mutated after append", async () => {
    const { log } = setup();
    const input = structuredClone(partner);
    await log.append(input);
    Object.assign(input.subject, { id: "changed" });
    Object.assign(input.outcome, { detail: "changed" });
    expect((await log.read())[0]).toMatchObject(partner);
  });

  it("returns full at the cap and keeps earlier entries unchanged", async () => {
    const { log } = setup(2);
    await log.append(steve);
    await log.append(partner);
    const before = await log.read();
    expect(await log.append(user)).toEqual({ ok: false, error: { kind: "full" } });
    expect(await log.read()).toEqual(before);
  });

  it("returns a contract error for invalid input and stores nothing", async () => {
    const { log } = setup();
    const bad = JSON.parse(JSON.stringify({ ...steve, action: "nope" }));
    const res = await log.append(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.kind).toBe("invalid");
    expect(await log.read()).toEqual([]);
  });

  it("gives unique ascending seq to concurrent appends", async () => {
    const { log } = setup();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => log.append(steve)),
    );
    const seqs = results.map((r) => (r.ok ? r.value.seq : -1));
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("sanitizes detail on the stored entry", async () => {
    const { log } = setup();
    const secret = `${["xai", "-"].join("")}abcd1234efgh`;
    await log.append({
      ...steve,
      outcome: { status: "failure", detail: `${secret} ${"x".repeat(300)}` },
    });
    const [stored] = await log.read();
    const detail = stored?.outcome.detail ?? "";
    expect(detail).not.toContain(secret);
    expect(detail.startsWith("[redacted] ")).toBe(true);
    expect(detail).toHaveLength(MAX_DETAIL_LENGTH);
  });

  it("rejects an invalid generated id and stores nothing", async () => {
    const storage = createInMemoryActionLogStorage();
    const log = createActionLog({ storage, generateId: () => "" });
    await expect(log.append(steve)).rejects.toThrow(
      "action log: generateId returned an invalid id",
    );
    expect(storage.readAll()).toEqual([]);
  });

  it("omits detail when it is blank after sanitizing", async () => {
    const { log } = setup();
    const res = await log.append({
      ...steve,
      outcome: { status: "success", detail: " \u200b\u00a0 " },
    });
    expect(res.ok && res.value.outcome).toEqual({ status: "success" });
  });
});
