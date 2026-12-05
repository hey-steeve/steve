import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppointmentLocation } from "@steve/agenda";
import { ScriptedPracticeCaller } from "@steve/booking";
import type { ScriptedPracticeStep } from "@steve/booking";
import type { Observation } from "@steve/shared";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";
import { createEmailConfirmation } from "./email-confirmation.ts";
import { createFilePendingConfirmationStore } from "./pending-confirmations.ts";
import type { PendingConfirmation, PendingConfirmationStore } from "./pending-confirmations.ts";
import { createJourneyRuntime } from "./runtime.ts";
import type { JourneyRuntime } from "./runtime.ts";

// Passes through to the real writer. A test makes one write fail, as a full disk would, with no file permissions.
vi.mock("../server/persistence/atomic-json.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../server/persistence/atomic-json.ts")>();
  return { ...original, writeJsonAtomic: vi.fn(original.writeJsonAtomic) };
});
const failNextWrite = (): void => {
  vi.mocked(writeJsonAtomic).mockImplementationOnce(() => {
    throw new Error("synthetic write failure");
  });
};

const location: AppointmentLocation = { kind: "physical", address: "1 Synthetic Street, Paris" };
const request = {
  requestId: "req-1",
  requestedWindow: { startsAt: "2026-12-01T09:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
};
const slot = { startsAt: "2026-12-01T10:00:00+01:00", endsAt: "2026-12-01T10:30:00+01:00" };
const candidates = [{ practitionerId: "p1", displayName: "Dr Synthetic One" }];
const confirm: ScriptedPracticeStep = { kind: "confirmed", confirmationId: "conf-1", slot };
const flagged: Observation = {
  id: "obs-1",
  code: "synthetic-code",
  value: 9,
  unit: "u",
  referenceRange: { low: 2, high: 5 },
  flag: "H",
  effectiveAt: "2026-11-30T08:00:00.000Z",
};

function event(id: string, confirmation: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "appointment-confirmation-received",
    provenance: {
      providerMessageId: id,
      from: "practice@example.test",
      to: "user@example.test",
      subject: "Appointment confirmation",
      receivedAt: "2026-12-01T08:00:00.000Z",
    },
    confirmation: { reference: "conf-1", startsAt: "2026-12-01T09:00:00Z", endsAt: "2026-12-01T09:30:00Z", ...confirmation },
    requiresOwnerValidation: true,
  };
}

let dir: string;
const now = () => new Date("2026-12-01T07:10:00.000Z");
const build = () => createJourneyRuntime({ dataDir: dir, now });
const pendingFile = () => join(dir, "pending-confirmations.json");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "email-confirmation-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Lot 1 path: creates `booking-req-1`, reference conf-1, Dr Synthetic One, 09:00Z-09:30Z. */
async function bookViaJourney(runtime: JourneyRuntime) {
  await runtime.propose(flagged);
  const caller = new ScriptedPracticeCaller([{ practitionerId: "p1", steps: [confirm] }]);
  const accepted = await runtime.acceptProposal({ proposalId: "proposal-obs-1", request, candidates, caller, location });
  expect(accepted.kind).toBe("accepted");
}

const logShape = async (runtime: JourneyRuntime) => (await runtime.actionLog.read()).map((e) => e.action);
const calendar = (runtime: JourneyRuntime) => {
  const listed = runtime.agenda.list();
  return listed.status === "success" ? listed.value : [];
};
const stored = (): unknown => JSON.parse(readFileSync(pendingFile(), "utf8"));

describe("receiveEmailConfirmation", () => {
  it("stores a pending record, no calendar entry, one log entry", async () => {
    const runtime = build();
    const result = await runtime.receiveEmailConfirmation(event("m1"));
    expect(result.status).toBe("pending");
    expect(stored()).toMatchObject([{ id: "m1", status: "pending" }]);
    expect(calendar(runtime)).toEqual([]);
    const entries = await runtime.actionLog.read();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      action: "email-confirmation-received",
      actor: { kind: "steve" },
      subject: { kind: "email", id: "m1" },
      outcome: { status: "success" },
      at: "2026-12-01T07:10:00.000Z",
    });
  });

  it("keeps the pending record after a restart", async () => {
    await build().receiveEmailConfirmation(event("m1"));
    const restarted = build();
    expect(await restarted.validateEmailConfirmation("m1")).toMatchObject({ status: "pending" });
    expect(await restarted.receiveEmailConfirmation(event("m1"))).toEqual({ status: "duplicate" });
  });

  it("second receipt is a duplicate: one record, one log entry", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    expect(await runtime.receiveEmailConfirmation(event("m1"))).toEqual({ status: "duplicate" });
    expect(stored()).toHaveLength(1);
    expect(await logShape(runtime)).toEqual(["email-confirmation-received"]);
  });

  it.each([
    ["document event", { type: "document-received", provenance: (event("m1")["provenance"]), document: {}, verification: "unverified" }],
    ["no owner validation", { ...event("m1"), requiresOwnerValidation: false }],
    ["not an object", "text"],
    ["null", null],
    ["calendar-invalid date", event("m1", { startsAt: "2026-02-30T10:00:00Z" })],
    ["no provenance", { ...event("m1"), provenance: undefined }],
    ["provenance not an object", { ...event("m1"), provenance: "m1" }],
    ["no providerMessageId", { ...event("m1"), provenance: { from: "a@example.test" } }],
  ])("rejects %s and stores nothing", async (_name, input) => {
    const runtime = build();
    expect(await runtime.receiveEmailConfirmation(input)).toEqual({ status: "rejected", reason: "invalid-event" });
    expect(() => readFileSync(pendingFile())).toThrow();
    expect(await logShape(runtime)).toEqual([]);
  });

  it("an invalid clock rejects before any write: no file, no log entry", async () => {
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("invalid") });
    await expect(runtime.receiveEmailConfirmation(event("m1"))).rejects.toThrow("journey: invalid clock");
    expect(() => readFileSync(pendingFile())).toThrow();
    expect(await logShape(runtime)).toEqual([]);
  });

  it("does not store the inbox provenance beyond the id", async () => {
    await build().receiveEmailConfirmation(event("m1"));
    expect(stored()).toEqual([
      { id: "m1", status: "pending", confirmation: { reference: "conf-1", startsAt: "2026-12-01T09:00:00Z", endsAt: "2026-12-01T09:30:00Z" } },
    ]);
  });

  it("leaves no pending record when the log fails", async () => {
    mkdirSync(join(dir, "action-log.jsonl"));
    const runtime = build();
    expect(await runtime.receiveEmailConfirmation(event("m1"))).toEqual({ status: "error", reason: "log-failed" });
    expect(stored()).toEqual([]);
  });

  it("fails closed on a corrupt pending file", async () => {
    writeFileSync(pendingFile(), "{corrupt");
    const runtime = build();
    await expect(runtime.receiveEmailConfirmation(event("m1"))).resolves.toEqual({ status: "error", reason: "store-failed" });
    await expect(runtime.validateEmailConfirmation("m1")).resolves.toEqual({ status: "error", reason: "store-failed" });
    expect(readFileSync(pendingFile(), "utf8")).toBe("{corrupt");
  });
});

describe("corrupt pending file", () => {
  const validRecord = { id: "m1", confirmation: { reference: "c", startsAt: "2026-12-02T10:00:00Z", endsAt: "2026-12-02T11:00:00Z" }, status: "pending" };
  it.each([
    ["not json", "not json"],
    ["array with an invalid record", JSON.stringify([validRecord, { id: "m2" }])],
  ])("%s: receive, validate and ignore return store-failed, list throws, nothing is written", async (_name, content) => {
    writeFileSync(pendingFile(), content);
    const runtime = build();
    const storeFailed = { status: "error", reason: "store-failed" };
    await expect(runtime.receiveEmailConfirmation(event("m9"))).resolves.toEqual(storeFailed);
    await expect(runtime.validateEmailConfirmation("m1")).resolves.toEqual(storeFailed);
    await expect(runtime.ignoreEmailConfirmation("m1")).resolves.toEqual(storeFailed);
    await expect(runtime.pendingConfirmations()).rejects.toThrow();
    expect(readFileSync(pendingFile(), "utf8")).toBe(content);
  });
});

describe("ignore drops the pending reason", () => {
  it("ignoring a record with pendingReason writes a clean ignored record", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1", { practitionerName: "Dr Synthetic One" }));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "missing-location" });
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: "missing-location" }]);
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "ignored" });
    expect(stored()).toEqual([expect.not.objectContaining({ pendingReason: expect.anything() })]);
    expect(stored()).toMatchObject([{ id: "m1", status: "ignored" }]);
    await expect(runtime.pendingConfirmations()).resolves.toEqual({ items: [], count: 0 });
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "ignored" });
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "already-ignored" });
  });
});

describe("validateEmailConfirmation", () => {
  it("unknown id", async () => {
    expect(await build().validateEmailConfirmation("nope")).toEqual({ status: "unknown" });
  });

  it("links to the existing entry, plans notifications, never twice", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const first = await runtime.validateEmailConfirmation("m1");
    expect(first).toMatchObject({ status: "validated", appointmentId: "booking-req-1", calendar: "existing" });
    expect(calendar(runtime)).toHaveLength(1);
    const planned = await runtime.notifications.list();
    expect(planned.ok && planned.value.length).toBeGreaterThan(0);
    const shape = await logShape(runtime);
    expect(shape.slice(-2)).toEqual(["email-confirmation-received", "email-confirmation-validated"]);
    const validated = (await runtime.actionLog.read()).at(-1);
    expect(validated).toMatchObject({ actor: { kind: "user" }, subject: { kind: "email", id: "m1" } });

    const again = await runtime.validateEmailConfirmation("m1");
    expect(again).toEqual({ status: "already-validated", appointmentId: "booking-req-1" });
    expect(await logShape(runtime)).toEqual(shape);
    expect(calendar(runtime)).toHaveLength(1);
    expect(stored()).toMatchObject([{ status: "validated", appointmentId: "booking-req-1" }]);
  });

  it("same instant with other offsets matches; no practitioner in the email is fine", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1", { startsAt: "2026-12-01T10:00:00+01:00", endsAt: "2026-12-01T09:30:00Z" }));
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
  });

  it("matching practitioner name validates", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1", { practitionerName: "Dr Synthetic One" }));
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
  });

  it("same reference with other times stays pending: time-mismatch", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1", { startsAt: "2026-12-01T09:05:00Z" }));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "time-mismatch" });
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: "time-mismatch" }]);
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(calendar(runtime)).toHaveLength(1);
  });

  it("same reference with another practitioner stays pending: practitioner-mismatch", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1", { practitionerName: "Dr Synthetic Two" }));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "practitioner-mismatch" });
  });

  it("practitioner and time alone stay pending: ambiguous-practitioner-time", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    const plannedBefore = await notificationCount(runtime);
    await runtime.receiveEmailConfirmation(event("m1", { reference: "other", practitionerName: "Dr Synthetic One" }));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "ambiguous-practitioner-time" });
    expect(calendar(runtime)).toHaveLength(1);
    expect(await notificationCount(runtime)).toBe(plannedBefore);
  });

  it("no match with a practitioner stays pending: missing-location, no remote entry", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1", { practitionerName: "Dr Synthetic One" }));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "missing-location" });
    expect(calendar(runtime)).toEqual([]);
    expect(await logShape(runtime)).toEqual(["email-confirmation-received"]);
  });

  it("no match without a practitioner stays pending: missing-practitioner", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "missing-practitioner" });
    expect(calendar(runtime)).toEqual([]);
  });

  it("two entries with the same reference stay pending: ambiguous-reference", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    const second = runtime.agenda.register({
      id: "manual-2",
      confirmation: { status: "confirmed", reference: "conf-1" },
      practitioner: { name: "Dr Synthetic One" },
      startsAt: "2026-12-01T09:00:00Z",
      endsAt: "2026-12-01T09:30:00Z",
      location,
    });
    expect(second.status).toBe("success");
    await runtime.receiveEmailConfirmation(event("m1"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "ambiguous-reference" });
  });

  it("concurrent validations: one validated, one already-validated, one log entry", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const results = await Promise.all([runtime.validateEmailConfirmation("m1"), runtime.validateEmailConfirmation("m1")]);
    expect(results.map((r) => r.status).sort()).toEqual(["already-validated", "validated"]);
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(calendar(runtime)).toHaveLength(1);
  });

  it("log failure on validate leaves the record pending with log-failed", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const append = vi.spyOn(runtime.actionLog, "append").mockRejectedValue(new Error("synthetic"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "log-failed" });
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: "log-failed" }]);
    append.mockRestore();
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
  });

  // Accepted trade-off: reminders planned before a failed log stay live; they belong to an already confirmed calendar entry; a false validated log entry is the worse failure.
  it("a log failure keeps the record pending; the reminders are planned once and the retry adds none", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    rmSync(join(dir, "notifications.json"), { force: true });
    expect(await notificationCount(runtime)).toBe(0);
    const append = vi.spyOn(runtime.actionLog, "append").mockRejectedValue(new Error("synthetic"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "log-failed" });
    append.mockRestore();
    const planned = await notificationCount(runtime);
    expect(planned).toBeGreaterThan(0);
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: "log-failed" }]);
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(await notificationCount(runtime)).toBe(planned);
    expect(stored()).toMatchObject([{ status: "validated" }]);
  });

  it("a plan failure before the log logs no validated entry and the retry logs once", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    rmSync(join(dir, "notifications.json"), { force: true });
    const plan = vi.spyOn(runtime.notifications, "planForAppointment").mockResolvedValueOnce({
      ok: false,
      error: { code: "STORAGE_FAILURE", message: "down" },
    });
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "STORAGE_FAILURE" });
    expect(stored()).toMatchObject([{ status: "pending" }]);
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    plan.mockRestore();
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(await notificationCount(runtime)).toBeGreaterThan(0);
  });

  it("validates past the cutoff when the reminders already exist", async () => {
    let clockNow = new Date("2026-12-01T07:10:00.000Z");
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => clockNow });
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const appointmentId = calendar(runtime)[0]?.id ?? "";
    clockNow = new Date("2026-12-01T08:30:00.000Z");
    const result = await runtime.validateEmailConfirmation("m1");
    expect(result).toMatchObject({ status: "validated", appointmentId });
    expect(result.status === "validated" ? result.notifications.length : 0).toBeGreaterThan(0);
  });

  it("fails past the cutoff when no reminders exist", async () => {
    let clockNow = new Date("2026-12-01T07:10:00.000Z");
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => clockNow });
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    rmSync(join(dir, "notifications.json"), { force: true });
    clockNow = new Date("2026-12-01T08:30:00.000Z");
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "INVALID_REMINDER_TIME" });
  });

  it("past the cutoff with no reminders logs no validated entry", async () => {
    let clockNow = new Date("2026-12-01T07:10:00.000Z");
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => clockNow });
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    rmSync(join(dir, "notifications.json"), { force: true });
    clockNow = new Date("2026-12-01T08:30:00.000Z");
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "INVALID_REMINDER_TIME" });
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(stored()).toMatchObject([{ status: "pending" }]);
  });

  it("returns the list error past the cutoff and logs nothing", async () => {
    let clockNow = new Date("2026-12-01T07:10:00.000Z");
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => clockNow });
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    clockNow = new Date("2026-12-01T08:30:00.000Z");
    const list = vi.spyOn(runtime.notifications, "list");
    list.mockResolvedValueOnce({ ok: false, error: { code: "STORAGE_FAILURE", message: "down" } });
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "STORAGE_FAILURE" });
    list.mockResolvedValueOnce({ ok: false, error: { code: "DEPENDENCY_FAILURE", message: "down" } });
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "DEPENDENCY_FAILURE" });
    list.mockRejectedValueOnce(new Error("synthetic"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "STORAGE_FAILURE" });
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(stored()).toMatchObject([{ status: "pending" }]);
  });

  /** Books at 07:10Z. Call `arm` after booking: the next planning call moves the clock to 08:30Z, past the cutoff for a 09:00Z start. */
  function crossingRuntime() {
    let clockNow = new Date("2026-12-01T07:10:00.000Z");
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => clockNow });
    const original = runtime.notifications.planForAppointment.bind(runtime.notifications);
    const arm = () =>
      vi.spyOn(runtime.notifications, "planForAppointment").mockImplementation((...args) => {
        clockNow = new Date("2026-12-01T08:30:00.000Z");
        return original(...args);
      });
    return { runtime, arm };
  }

  it("a clock crossing the cutoff mid-request without reminders: INVALID_REMINDER_TIME, no validated log, pending", async () => {
    const { runtime, arm } = crossingRuntime();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    arm();
    rmSync(join(dir, "notifications.json"), { force: true });
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "INVALID_REMINDER_TIME" });
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(stored()).toMatchObject([{ status: "pending" }]);
  });

  it("a clock crossing the cutoff mid-request with existing reminders validates once with them", async () => {
    const { runtime, arm } = crossingRuntime();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    arm();
    const listed = await runtime.notifications.list();
    const existing = listed.ok ? listed.value : [];
    expect(existing.length).toBeGreaterThan(0);
    const result = await runtime.validateEmailConfirmation("m1");
    expect(result).toMatchObject({ status: "validated", appointmentId: "booking-req-1" });
    expect(result.status === "validated" && result.notifications).toEqual(existing);
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(stored()).toMatchObject([{ status: "validated", appointmentId: "booking-req-1" }]);
  });

  it.each([
    ["another time", { startsAt: "2026-12-01T09:05:00Z" }, "time-mismatch"],
    ["another practitioner", { practitionerName: "Dr Synthetic Two" }, "practitioner-mismatch"],
  ])("past the cutoff, the same reference with %s stays pending, no validated log, calendar unchanged", async (_name, extra, reason) => {
    let clockNow = new Date("2026-12-01T07:10:00.000Z");
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => clockNow });
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1", extra));
    const before = calendar(runtime);
    clockNow = new Date("2026-12-01T08:30:00.000Z");
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason });
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: reason }]);
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(calendar(runtime)).toEqual(before);
  });

  it("a failing log read returns log-failed and keeps the record pending", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    rmSync(join(dir, "notifications.json"), { force: true });
    const read = vi.spyOn(runtime.actionLog, "read").mockRejectedValueOnce(new Error("synthetic"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "log-failed" });
    read.mockRestore();
    expect(await logShape(runtime)).not.toContain("email-confirmation-validated");
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: "log-failed" }]);
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(stored()).toMatchObject([{ status: "validated" }]);
  });

  it("a clock failure when validating leaves the record pending and logs once after the retry", async () => {
    let calls = 0;
    let failAt = Number.POSITIVE_INFINITY;
    const counting = () => (++calls === failAt ? new Date("invalid") : now());
    const run = async () => {
      const runtime = createJourneyRuntime({ dataDir: dir, now: counting });
      await bookViaJourney(runtime);
      await runtime.receiveEmailConfirmation(event("m1"));
      calls = 0;
      return runtime;
    };
    await run().then((r) => r.validateEmailConfirmation("m1"));
    const total = calls;
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "email-confirmation-"));
    const runtime = await run();
    failAt = total;
    await expect(runtime.validateEmailConfirmation("m1")).rejects.toThrow("journey: invalid clock");
    expect(stored()).toMatchObject([{ status: "pending" }]);
    failAt = Number.POSITIVE_INFINITY;
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
  });

  it("a store write error is an error and the record is unchanged", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    const before = readFileSync(pendingFile(), "utf8");
    failNextWrite();
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "store-failed" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(before);
  });

  it("a store failure after the validated log is retried without a second validated entry", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const realAppend = runtime.actionLog.append.bind(runtime.actionLog);
    const append = vi.spyOn(runtime.actionLog, "append").mockImplementationOnce(async (entry) => {
      const result = await realAppend(entry);
      failNextWrite();
      return result;
    });
    try {
      expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "store-failed" });
    } finally {
      append.mockRestore();
    }
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(stored()).toMatchObject([{ status: "pending" }]);
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
    expect((await logShape(runtime)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
    expect(stored()).toMatchObject([{ status: "validated" }]);
  });

  it("an unreadable calendar is an error and the record is unchanged", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    const before = readFileSync(pendingFile(), "utf8");
    writeFileSync(join(dir, "appointments.json"), "{corrupt");
    await expect(runtime.validateEmailConfirmation("m1")).resolves.toEqual({ status: "error", reason: "calendar-unavailable" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(before);
  });
});

describe("ignoreEmailConfirmation", () => {
  it("ignores twice: one write, second is already-ignored", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "ignored" });
    const bytes = readFileSync(pendingFile(), "utf8");
    const mtime = statSync(pendingFile()).mtimeMs;
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "already-ignored" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(bytes);
    expect(statSync(pendingFile()).mtimeMs).toBe(mtime);
    expect(stored()).toMatchObject([{ id: "m1", status: "ignored" }]);
  });

  it("cannot ignore a validated item and leaves it unchanged", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    await runtime.validateEmailConfirmation("m1");
    const bytes = readFileSync(pendingFile(), "utf8");
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "already-validated", appointmentId: "booking-req-1" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(bytes);
  });

  it.each([["unknown id", "nope"], ["empty id", ""], ["non-string id", 42]])("%s is unknown and touches nothing", async (_n, id) => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    const bytes = readFileSync(pendingFile(), "utf8");
    // @ts-expect-error runtime guard for a non-string id
    expect(await runtime.ignoreEmailConfirmation(id)).toEqual({ status: "unknown" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(bytes);
  });

  it("a store write error is store-failed and the record stays pending", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    failNextWrite();
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "error", reason: "store-failed" });
    expect(stored()).toMatchObject([{ status: "pending" }]);
  });

  it("an unfinished validation (log-failed) cannot be ignored, then validate finishes it", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const append = vi.spyOn(runtime.actionLog, "append").mockRejectedValueOnce(new Error("synthetic"));
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "log-failed" });
    append.mockRestore();
    const before = readFileSync(pendingFile(), "utf8");
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "error", reason: "validation-unfinished" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(before);
    expect(stored()).toMatchObject([{ status: "pending", pendingReason: "log-failed" }]);
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
  });

  it("a validated log entry with a pending record cannot be ignored, then validate finishes it", async () => {
    const dep = build();
    await bookViaJourney(dep);
    await dep.receiveEmailConfirmation(event("m1"));
    const realStore = createFilePendingConfirmationStore({ path: pendingFile() });
    let failNext = true;
    const store: PendingConfirmationStore = {
      ...realStore,
      update: (record) => {
        if (failNext && record.status === "validated") {
          failNext = false;
          throw new Error("synthetic");
        }
        return realStore.update(record);
      },
    };
    const runtime = createEmailConfirmation({
      agenda: dep.agenda,
      actionLog: dep.actionLog,
      notifications: dep.notifications,
      store,
      runExclusive: (_k, fn) => fn(),
      now,
    });
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "error", reason: "store-failed" });
    expect(stored()).toMatchObject([{ status: "pending" }]);
    const before = readFileSync(pendingFile(), "utf8");
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "error", reason: "validation-unfinished" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(before);
    expect(await runtime.validateEmailConfirmation("m1")).toMatchObject({ status: "validated" });
    expect((await logShape(dep)).filter((a) => a === "email-confirmation-validated")).toHaveLength(1);
  });

  it("a failing log read during ignore is log-failed and the record stays pending", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    const before = readFileSync(pendingFile(), "utf8");
    const read = vi.spyOn(runtime.actionLog, "read").mockRejectedValueOnce(new Error("synthetic"));
    expect(await runtime.ignoreEmailConfirmation("m1")).toEqual({ status: "error", reason: "log-failed" });
    read.mockRestore();
    expect(readFileSync(pendingFile(), "utf8")).toBe(before);
    expect(stored()).toMatchObject([{ status: "pending" }]);
  });

  it("validate after ignore returns ignored: no agenda read, no reminders, no log", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    await runtime.ignoreEmailConfirmation("m1");
    const shape = await logShape(runtime);
    const notificationsBefore = await notificationCount(runtime);
    const bytes = readFileSync(pendingFile(), "utf8");
    const agendaList = vi.spyOn(runtime.agenda, "list");
    expect(await runtime.validateEmailConfirmation("m1")).toEqual({ status: "ignored" });
    expect(agendaList).not.toHaveBeenCalled();
    expect(await notificationCount(runtime)).toBe(notificationsBefore);
    expect(await logShape(runtime)).toEqual(shape);
    expect(readFileSync(pendingFile(), "utf8")).toBe(bytes);
  });

  it("receiving the same event after ignore is a duplicate and stays ignored", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    await runtime.ignoreEmailConfirmation("m1");
    expect(await runtime.receiveEmailConfirmation(event("m1"))).toEqual({ status: "duplicate" });
    expect(stored()).toMatchObject([{ status: "ignored" }]);
  });

  it("ignore during an in-flight validate waits for it: validated, then already-validated", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    await runtime.receiveEmailConfirmation(event("m1"));
    const realPlan = runtime.notifications.planForAppointment.bind(runtime.notifications);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reached: () => void = () => undefined;
    const inFlight = new Promise<void>((resolve) => {
      reached = resolve;
    });
    vi.spyOn(runtime.notifications, "planForAppointment").mockImplementation(async (...args) => {
      reached();
      await gate;
      return realPlan(...args);
    });
    const validating = runtime.validateEmailConfirmation("m1");
    await inFlight;
    const ignoring = runtime.ignoreEmailConfirmation("m1");
    release();
    expect(await validating).toMatchObject({ status: "validated" });
    expect(await ignoring).toMatchObject({ status: "already-validated" });
    expect(stored()).toMatchObject([{ status: "validated" }]);
  });
});

describe("pendingConfirmations", () => {
  it("lists pending only, keeps the reason, returns copies, count from the same list", async () => {
    const runtime = build();
    await bookViaJourney(runtime);
    for (const id of ["m1", "m2", "m3", "m4", "m5"]) {
      await runtime.receiveEmailConfirmation(event(id, id === "m1" ? {} : { reference: `other-${id}` }));
    }
    await runtime.validateEmailConfirmation("m1");
    await runtime.ignoreEmailConfirmation("m2");
    await runtime.validateEmailConfirmation("m3");
    const view = await runtime.pendingConfirmations();
    expect(view.items.map((i) => i.id)).toEqual(["m3", "m4", "m5"]);
    expect(view.count).toBe(3);
    expect(view.items[0]?.pendingReason).toBe("missing-practitioner");
    const before = readFileSync(pendingFile(), "utf8");
    Object.assign(view.items[0] ?? {}, { status: "validated" });
    expect(readFileSync(pendingFile(), "utf8")).toBe(before);
    expect((await runtime.pendingConfirmations()).items[0]?.status).toBe("pending");
  });

  it("returns copies even when the store hands out shared objects", async () => {
    const shared: PendingConfirmation = {
      id: "m1",
      confirmation: { reference: "c", startsAt: "2026-12-01T09:00:00Z", endsAt: "2026-12-01T09:30:00Z" },
      status: "pending",
    };
    const fake: PendingConfirmationStore = {
      list: () => [shared],
      get: () => shared,
      add: () => "added",
      update: () => "updated",
      remove: () => "removed",
    };
    const { listPendingConfirmations } = createEmailConfirmation({
      // @ts-expect-error unused deps for the list path
      agenda: undefined, actionLog: undefined, notifications: undefined,
      store: fake,
      runExclusive: (_id, task) => task(),
      now,
    });
    const [copy] = await listPendingConfirmations();
    expect(copy).toEqual(shared);
    expect(copy).not.toBe(shared);
    expect(copy?.confirmation).not.toBe(shared.confirmation);
  });

  it("rejects when the store is unreadable (fail closed)", async () => {
    const runtime = build();
    await runtime.receiveEmailConfirmation(event("m1"));
    writeFileSync(pendingFile(), "{corrupt");
    await expect(runtime.pendingConfirmations()).rejects.toThrow();
  });

  it("validate then reload: linked appointment survives, count 0, validate again is already-validated", async () => {
    const first = build();
    await bookViaJourney(first);
    await first.receiveEmailConfirmation(event("m1"));
    expect(await first.validateEmailConfirmation("m1")).toMatchObject({ status: "validated", appointmentId: "booking-req-1" });
    const reloaded = build();
    expect((await reloaded.pendingConfirmations()).count).toBe(0);
    expect(await reloaded.validateEmailConfirmation("m1")).toEqual({ status: "already-validated", appointmentId: "booking-req-1" });
  });

  it("mismatch then reload: the pending reason is exposed and the item stays pending", async () => {
    const first = build();
    await bookViaJourney(first);
    await first.receiveEmailConfirmation(event("m1", { startsAt: "2026-12-01T11:00:00Z", endsAt: "2026-12-01T11:30:00Z" }));
    expect(await first.validateEmailConfirmation("m1")).toEqual({ status: "pending", reason: "time-mismatch" });
    const view = await build().pendingConfirmations();
    expect(view.count).toBe(1);
    expect(view.items[0]?.pendingReason).toBe("time-mismatch");
  });

  it("ignore survives reload", async () => {
    await build().receiveEmailConfirmation(event("m1"));
    await build().ignoreEmailConfirmation("m1");
    const reloaded = build();
    expect((await reloaded.pendingConfirmations()).count).toBe(0);
    expect(await reloaded.ignoreEmailConfirmation("m1")).toEqual({ status: "already-ignored" });
  });
});

async function notificationCount(runtime: JourneyRuntime): Promise<number> {
  const listed = await runtime.notifications.list();
  return listed.ok ? listed.value.length : -1;
}
