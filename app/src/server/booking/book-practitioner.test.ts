import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demoPractitioners } from "../../chat/demo-practitioners.ts";
import { MAX_BOOKING_RESULTS } from "../../journey/booking-results.ts";
import { readAgendaView } from "../agenda/agenda-read.ts";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { createDemoRuntime } from "../demo/demo-runtime.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { bookSelectedPractitioner } from "./book-practitioner.ts";
import { resolvePractitionerSelection } from "./practitioners.ts";

const directory = { apiKey: undefined };
const first = demoPractitioners[0];
if (first === undefined) throw new Error("no demo practitioner");
const rpps = first.rpps;
const fullName = `${first.firstName} ${first.lastName}`;

let dir: string;
let demo: DemoRuntime;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "steve-book-test-"));
  demo = createDemoRuntime({ dataDir: dir, clock: createDemoClock({ start: new Date(demoStartIso) }) });
  await demo.ready;
});
afterEach(async () => {
  await demo.close();
  rmSync(dir, { recursive: true, force: true });
});

const book = (input: unknown, plan: "alan" | "free" = "alan") => bookSelectedPractitioner(input, { demo, plan, directory });
const logLines = () => {
  try {
    return readFileSync(join(dir, "action-log.jsonl"), "utf8").split("\n").filter((l) => l !== "");
  } catch {
    return [];
  }
};
const bookingIds = async () => (await readAgendaView(demo)).appointments.filter((a) => a.id.startsWith("booking-")).map((a) => a.id);
const resultsPath = () => join(dir, "booking-results.json");

describe("bookSelectedPractitioner", () => {
  it("confirmed: result, stored result, agenda entry and reminder carry the selected practitioner", async () => {
    const selection = await resolvePractitionerSelection(rpps, directory);
    if (selection.kind !== "selected") throw new Error("not selected");
    const result = await book({ practitioner: rpps });
    expect(result).toMatchObject({ kind: "confirmed", practitionerId: selection.practitioner.rpps, practitionerName: fullName, reminder: "planned" });
    if (result.kind !== "confirmed") throw new Error("not confirmed");
    const stored: unknown = JSON.parse(readFileSync(resultsPath(), "utf8"));
    expect(stored).toEqual([{ requestId: expect.any(String), result }]);
    const view = await readAgendaView(demo);
    const entry = view.appointments.find((a) => a.id === result.appointmentId);
    expect(entry?.practitionerName).toBe(fullName);
    expect(entry?.startsAt).toBe(result.startsAt);
    expect(view.reminders.some((r) => r.appointmentId === result.appointmentId)).toBe(true);
    const log = logLines().map((l): unknown => JSON.parse(l));
    expect(log).toContainEqual(expect.objectContaining({ action: "call", actor: { kind: "partner", partnerId: rpps, simulated: true } }));
  });

  it.each([
    ["empty", ""],
    ["whitespace", "   "],
    ["201 chars", "x".repeat(201)],
  ])("a %s specialty label never fails the booking: no specialty stored", async (_name, label) => {
    const original = first.specialtyLabel;
    Object.defineProperty(first, "specialtyLabel", { value: label, configurable: true, writable: true });
    try {
      const result = await book({ practitioner: rpps });
      if (result.kind !== "confirmed") throw new Error(`not confirmed: ${result.kind}`);
      const view = await readAgendaView(demo);
      const entry = view.appointments.find((a) => a.id === result.appointmentId);
      expect(entry).toBeDefined();
      expect(entry?.specialty).toBeUndefined();
    } finally {
      Object.defineProperty(first, "specialtyLabel", { value: original, configurable: true, writable: true });
    }
  });

  it("confirmed: the booked appointment carries the directory specialty label", async () => {
    const selection = await resolvePractitionerSelection(rpps, directory);
    if (selection.kind !== "selected") throw new Error("not selected");
    const result = await book({ practitioner: rpps });
    if (result.kind !== "confirmed") throw new Error("not confirmed");
    const view = await readAgendaView(demo);
    const entry = view.appointments.find((a) => a.id === result.appointmentId);
    expect(entry?.specialty).toBe(selection.practitioner.specialtyLabel);
    expect(entry?.specialty).toBeTruthy();
  });

  for (const scenario of ["refused", "unavailable", "failure"] as const) {
    it(`${scenario}: stored kind matches, no agenda entry, no reminder`, async () => {
      const result = await book({ practitioner: rpps, scenario });
      expect(result.kind).toBe(scenario === "failure" ? "failure" : scenario);
      expect(JSON.parse(readFileSync(resultsPath(), "utf8"))).toEqual([{ requestId: expect.any(String), result }]);
      expect(await bookingIds()).toEqual([]);
      const reminders = await demo.read(async (r) => (await r.notifications.list()));
      expect(JSON.stringify(reminders)).not.toContain("booking-");
    });
  }

  it("free plan is locked: no log, no agenda entry, no result", async () => {
    const before = logLines().length;
    expect(await book({ practitioner: rpps }, "free")).toEqual({ kind: "locked", feature: "booking-call" });
    expect(logLines()).toHaveLength(before);
    expect(await bookingIds()).toEqual([]);
    expect(() => readFileSync(resultsPath(), "utf8")).toThrow();
  });

  it("unknown RPPS and malformed input write nothing", async () => {
    expect(await book({ practitioner: "99999999999" })).toEqual({ kind: "not-found" });
    for (const bad of [null, "x", [], {}, { practitioner: 1 }, { practitioner: rpps, scenario: "nope" }, { practitioner: rpps, name: "Dr X" }]) {
      expect(await book(bad)).toEqual({ kind: "invalid" });
    }
    expect(await bookingIds()).toEqual([]);
    expect(() => readFileSync(resultsPath(), "utf8")).toThrow();
  });

  it("double submit books one appointment", async () => {
    const [a, b] = await Promise.all([book({ practitioner: rpps }), book({ practitioner: rpps })]);
    expect(a).toEqual(b);
    expect(await bookingIds()).toHaveLength(1);
    expect(await book({ practitioner: rpps })).toEqual(a);
    expect(await bookingIds()).toHaveLength(1);
  });

  it("recovery after a lost results file: confirmed with reminder planned, one appointment, one reminder", async () => {
    const first = await book({ practitioner: rpps });
    rmSync(resultsPath());
    const again = await book({ practitioner: rpps });
    expect(first).toMatchObject({ kind: "confirmed", reminder: "planned" });
    expect(again).toMatchObject({ kind: "confirmed", reminder: "planned" });
    const stored: unknown = JSON.parse(readFileSync(resultsPath(), "utf8"));
    expect(stored).toEqual([{ requestId: expect.any(String), result: again }]);
    expect(await bookingIds()).toHaveLength(1);
    expect((await readAgendaView(demo)).reminders.filter((r) => r.appointmentId.startsWith("booking-"))).toHaveLength(1);
  });

  it("stored confirmed result is returned unchanged: no new agenda entry, no new call log entry", async () => {
    const firstResult = await book({ practitioner: rpps });
    if (firstResult.kind !== "confirmed") throw new Error("not confirmed");
    const removed = await demo.mutate((r) => r.agenda.remove(firstResult.appointmentId));
    expect(removed.status).toBe("success");
    expect(await bookingIds()).toEqual([]);
    const callsBefore = logLines().length;
    const again = await book({ practitioner: rpps });
    expect(again).toEqual(firstResult);
    expect(await bookingIds()).toEqual([]);
    expect(logLines()).toHaveLength(callsBefore);
  });

  it("closed demo runtime: booking-failed, not a rejection", async () => {
    await demo.close();
    expect(await book({ practitioner: rpps })).toEqual({ kind: "failure", reason: "booking-failed" });
  });

  it("corrupt result file fails closed", async () => {
    writeFileSync(resultsPath(), "{not json");
    expect(await book({ practitioner: rpps })).toEqual({ kind: "failure", reason: "results-unreadable" });
    expect(await bookingIds()).toEqual([]);
  });

  it("keeps at most MAX_BOOKING_RESULTS results, oldest dropped", async () => {
    const seed = Array.from({ length: MAX_BOOKING_RESULTS }, (_, i) => ({ requestId: `old-${i}`, result: { kind: "refused" } }));
    writeFileSync(resultsPath(), JSON.stringify(seed));
    await book({ practitioner: rpps, scenario: "refused" });
    const stored: unknown = JSON.parse(readFileSync(resultsPath(), "utf8"));
    if (!Array.isArray(stored)) throw new Error("not an array");
    expect(stored).toHaveLength(MAX_BOOKING_RESULTS);
    expect(stored[0]).toEqual({ requestId: "old-1", result: { kind: "refused" } });
    expect(stored.at(-1)).toMatchObject({ requestId: expect.stringContaining(rpps) });
  });

  for (const [used, reason] of [[10_000, "booking-failed"], [9_999, "action-log-failed"]] as const) {
    it(`action log with ${used} entries: failure ${reason}, no agenda entry`, async () => {
      const entry = (seq: number) => JSON.stringify({ id: `e${seq}`, seq, actor: { kind: "steve" }, action: "proposal", at: "2026-01-01T00:00:00.000Z", outcome: { status: "success" }, subject: { kind: "proposal", id: "p" } });
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "action-log.jsonl"), Array.from({ length: used }, (_, i) => entry(i + 1)).join("\n") + "\n");
      const result = await book({ practitioner: rpps });
      expect(result).toEqual({ kind: "failure", reason });
      expect(await bookingIds()).toEqual([]);
    });
  }
});
