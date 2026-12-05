import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFilePendingConfirmationStore, maxPendingConfirmations, PendingConfirmationsFullError } from "./pending-confirmations.ts";
import type { PendingConfirmation } from "./pending-confirmations.ts";

function record(id: string, over: Partial<PendingConfirmation> = {}): PendingConfirmation {
  return {
    id,
    confirmation: { reference: "conf-1", startsAt: "2026-12-02T10:00:00+01:00", endsAt: "2026-12-02T10:30:00+01:00" },
    status: "pending",
    ...over,
  };
}

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pending-"));
  path = join(dir, "pending-confirmations.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const open = () => createFilePendingConfirmationStore({ path });

describe("pending confirmation store", () => {
  it.each([
    [".1", true],
    [".12", true],
    [".123", true],
    [".1234", false],
    [".", false],
  ])("timestamp fraction %s accepted: %s", (fraction, accepted) => {
    const startsAt = `2026-12-02T10:00:00${fraction}+01:00`;
    writeFileSync(path, JSON.stringify([record("m1", { confirmation: { ...record("m1").confirmation, startsAt } })]));
    if (accepted) expect(open().get("m1")?.confirmation.startsAt).toBe(startsAt);
    else expect(() => open().list()).toThrow();
  });

  it("missing file is empty", () => {
    expect(open().list()).toEqual([]);
    expect(open().get("m1")).toBeUndefined();
  });

  it("adds, gets, lists, updates and removes", () => {
    const store = open();
    expect(store.add(record("m1"))).toBe("added");
    expect(store.add(record("m2"))).toBe("added");
    expect(store.get("m2")).toEqual(record("m2"));
    expect(store.list().map((r) => r.id)).toEqual(["m1", "m2"]);
    const validated = record("m1", { status: "validated", appointmentId: "a1" });
    expect(store.update(validated)).toBe("updated");
    expect(store.get("m1")).toEqual(validated);
    expect(store.update(record("nope"))).toBe("not-found");
    expect(store.remove("m1")).toBe("removed");
    expect(store.remove("m1")).toBe("not-found");
    expect(store.list().map((r) => r.id)).toEqual(["m2"]);
  });

  it("add of an existing id returns exists and does not replace", () => {
    const store = open();
    store.add(record("m1"));
    const other = record("m1", { pendingReason: "time-mismatch" });
    expect(store.add(other)).toBe("exists");
    expect(store.get("m1")).toEqual(record("m1"));
  });

  it("keeps records after a restart", () => {
    open().add(record("m1", { pendingReason: "missing-location" }));
    expect(open().list()).toEqual([record("m1", { pendingReason: "missing-location" })]);
  });

  it("caps the file at 1000 records", () => {
    const store = open();
    const all = Array.from({ length: maxPendingConfirmations }, (_, i) => record(`m${i}`));
    writeFileSync(path, JSON.stringify(all));
    expect(() => store.add(record("extra"))).toThrow(PendingConfirmationsFullError);
    expect(open().list()).toHaveLength(maxPendingConfirmations);
    writeFileSync(path, JSON.stringify([...all, record("extra")]));
    expect(() => open().list()).toThrow();
  });

  it.each([
    ["ignored", record("m1", { status: "ignored" })],
  ])("reads %s", (_name, input) => {
    writeFileSync(path, JSON.stringify([input]));
    expect(open().list()).toEqual([input]);
  });

  it("strips a legacy pending reason from an ignored record on read and never writes it back", () => {
    writeFileSync(path, JSON.stringify([record("m1", { status: "ignored", pendingReason: "time-mismatch" }), record("m2")]));
    expect(open().list()).toEqual([record("m1", { status: "ignored" }), record("m2")]);
    expect(open().get("m1")).toEqual(record("m1", { status: "ignored" }));
    expect(open().add(record("m3"))).toBe("added");
    expect(readFileSync(path, "utf8")).not.toContain("pendingReason\":\"time-mismatch");
    expect(JSON.parse(readFileSync(path, "utf8"))[0]).not.toHaveProperty("pendingReason");
  });

  const bad: [string, unknown][] = [
    ["non-array", { id: "m1" }],
    ["validated with a pending reason", [record("m1", { status: "validated", appointmentId: "a1", pendingReason: "time-mismatch" })]],
    ["pending with an appointment", [record("m1", { appointmentId: "a1" })]],
    ["duplicate id", [record("m1"), record("m1")]],
    ["unknown key", [{ ...record("m1"), extra: 1 }]],
    ["unknown nested key", [{ ...record("m1"), confirmation: { ...record("m1").confirmation, extra: 1 } }]],
    ["impossible calendar date", [record("m1", { confirmation: { reference: "c", startsAt: "2026-02-30T10:00:00Z", endsAt: "2026-03-01T10:00:00Z" } })]],
    ["no timezone", [record("m1", { confirmation: { reference: "c", startsAt: "2026-12-02T10:00:00", endsAt: "2026-12-02T11:00:00Z" } })]],
    ["end before start", [record("m1", { confirmation: { reference: "c", startsAt: "2026-12-02T11:00:00Z", endsAt: "2026-12-02T10:00:00Z" } })]],
    ["stored provenance key", [{ ...record("m1"), provenance: { providerMessageId: "m1" } }]],
    ["unknown reason", [{ ...record("m1"), pendingReason: "other" }]],
    ["validated without appointment", [record("m1", { status: "validated" })]],
    ["ignored with appointment", [record("m1", { status: "ignored", appointmentId: "a1" })]],
    ["unknown status", [{ ...record("m1"), status: "archived" }]],
    ["too long reference", [record("m1", { confirmation: { reference: "x".repeat(201), startsAt: "2026-12-02T10:00:00Z", endsAt: "2026-12-02T11:00:00Z" } })]],
  ];
  it.each(bad)("throws on %s", (_name, content) => {
    writeFileSync(path, JSON.stringify(content));
    expect(() => open().list()).toThrow();
    expect(() => open().add(record("m9"))).toThrow();
  });

  it("throws on invalid JSON and never overwrites the file", () => {
    writeFileSync(path, "{not json");
    expect(() => open().list()).toThrow();
    expect(() => open().add(record("m1"))).toThrow();
    expect(readFileSync(path, "utf8")).toBe("{not json");
  });

  it("rejects a __proto__ key on read and on write", () => {
    writeFileSync(path, `[{"id":"m1","__proto__":{"x":1}}]`);
    expect(() => open().list()).toThrow();
    rmSync(path);
    const poisoned = JSON.parse(`{"__proto__":{},"reference":"c","startsAt":"2026-12-02T10:00:00Z","endsAt":"2026-12-02T11:00:00Z"}`);
    expect(() => open().add({ ...record("m1"), confirmation: poisoned })).toThrow();
    expect(open().list()).toEqual([]);
  });

  it("rejects an invalid record on write", () => {
    expect(() => open().add(JSON.parse(JSON.stringify({ ...record("m1"), status: "done" })))).toThrow();
    expect(open().list()).toEqual([]);
  });
});
