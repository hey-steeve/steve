import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_BOOKING_RESULTS, createBookingResultStore } from "./booking-results.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "steve-results-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("booking result store", () => {
  it("caps at MAX_BOOKING_RESULTS: N+1 keeps N and drops the oldest", () => {
    const store = createBookingResultStore({ path: join(dir, "r.json") });
    for (let i = 0; i <= MAX_BOOKING_RESULTS; i += 1) store.put(`r${i}`, { kind: "refused" });
    expect(store.get("r0")).toBeUndefined();
    expect(store.get("r1")).toEqual({ kind: "refused" });
    expect(store.get(`r${MAX_BOOKING_RESULTS}`)).toEqual({ kind: "refused" });
  });

  it("replaces the entry with the same requestId", () => {
    const store = createBookingResultStore({ path: join(dir, "r.json"), max: 2 });
    store.put("a", { kind: "refused" });
    store.put("a", { kind: "unavailable" });
    expect(store.get("a")).toEqual({ kind: "unavailable" });
  });

  it("fails closed on a corrupt file", () => {
    const path = join(dir, "r.json");
    const store = createBookingResultStore({ path });
    for (const text of ["{", "{}", "[1]", '[{"requestId":"a","result":{"kind":"nope"}}]', '[{"requestId":"a","result":{"kind":"confirmed"}}]', '[{"requestId":"a","result":{"kind":"failure","reason":"x"}}]']) {
      writeFileSync(path, text);
      expect(() => store.get("a")).toThrow();
      expect(() => store.put("b", { kind: "refused" })).toThrow();
    }
  });
});
