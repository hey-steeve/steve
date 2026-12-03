import { describe, expect, it } from "vitest";
import type { ActionLogEntry } from "@steve/shared";
import { createInMemoryActionLogStorage } from "./storage.ts";

function entry(seq: number): ActionLogEntry {
  return {
    id: `id-${seq}`,
    seq,
    actor: { kind: "steve" },
    action: "call",
    at: "2026-12-01T10:00:00Z",
    outcome: { status: "success" },
    subject: { kind: "call", id: `call-${seq}` },
  };
}

describe("in-memory action log storage", () => {
  it("refuses at the cap and keeps every earlier entry", () => {
    const storage = createInMemoryActionLogStorage({ maxEntries: 2 });
    expect(storage.append(entry(1))).toEqual({ ok: true });
    expect(storage.append(entry(2))).toEqual({ ok: true });
    expect(storage.append(entry(3))).toEqual({ ok: false, reason: "full" });
    expect(storage.readAll()).toEqual([entry(1), entry(2)]);
  });

  it("returns a copy of the list on read", () => {
    const storage = createInMemoryActionLogStorage();
    storage.append(entry(1));
    expect(storage.readAll()).not.toBe(storage.readAll());
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5])(
    "rejects maxEntries %s",
    (maxEntries) => {
      expect(() => createInMemoryActionLogStorage({ maxEntries })).toThrow(
        RangeError,
      );
    },
  );

  it("accepts maxEntries 0 and is always full", () => {
    const storage = createInMemoryActionLogStorage({ maxEntries: 0 });
    expect(storage.append(entry(1))).toEqual({ ok: false, reason: "full" });
  });

  it("is isolated from the caller on append and on read", () => {
    const storage = createInMemoryActionLogStorage();
    const e = entry(1);
    storage.append(e);
    Object.assign(e.outcome, { status: "failure" });
    Object.assign(storage.readAll()[0]?.outcome ?? {}, { status: "failure" });
    expect(storage.readAll()).toEqual([entry(1)]);
  });
});
