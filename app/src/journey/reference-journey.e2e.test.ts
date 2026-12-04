import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppointmentLocation } from "@steve/agenda";
import { ScriptedPracticeCaller } from "@steve/booking";
import type { ScriptedPracticeStep } from "@steve/booking";
import { followUpState } from "@steve/reminders";
import type { Observation } from "@steve/shared";
import { createFileAppointmentStorage } from "../server/persistence/appointment-file.ts";
import { createJourneyRuntime, proposalText } from "./runtime.ts";
import type { JourneyRuntime } from "./runtime.ts";

// Synthetic data only. The appointment runs 09:00Z to 09:30Z on 2026-12-01.
const location: AppointmentLocation = { kind: "physical", address: "1 Synthetic Street, Paris" };
const request = {
  requestId: "req-1",
  requestedWindow: { startsAt: "2026-12-01T09:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
};
const slot = { startsAt: "2026-12-01T10:00:00+01:00", endsAt: "2026-12-01T10:30:00+01:00" };
const candidates = [
  { practitionerId: "p1", displayName: "Dr Synthetic One" },
  { practitionerId: "p2", displayName: "Dr Synthetic Two" },
  { practitionerId: "p3", displayName: "Dr Synthetic Three" },
];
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
const DONE_ID = "booking-req-1:done-question";
const REMINDER_ID = "booking-req-1:reminder-before";

let dir: string;
let time: Date;
const now = () => new Date(time);
const build = (): JourneyRuntime => createJourneyRuntime({ dataDir: dir, now });
const at = (iso: string) => {
  time = new Date(iso);
  return iso;
};

function acceptInput(steps: ScriptedPracticeStep[][]) {
  const caller = new ScriptedPracticeCaller(
    steps.map((s, i) => ({ practitionerId: candidates[i]?.practitionerId ?? "", steps: s })),
  );
  return { input: { proposalId: "proposal-obs-1", request, candidates, caller, location }, caller };
}

const calendarIds = () => createFileAppointmentStorage({ path: join(dir, "appointments.json") }).list().map((a) => a.id);

async function notificationStates(runtime: JourneyRuntime) {
  const listed = await runtime.notifications.list();
  if (!listed.ok) throw new Error("notification list failed");
  return listed.value.map((n) => [n.id, n.state.status] as const);
}

async function log(runtime: JourneyRuntime) {
  const entries = await runtime.actionLog.read();
  return {
    entries,
    shape: entries.map((e) => `${e.action}:${e.actor.kind}`),
    seqs: entries.map((e) => e.seq),
  };
}

const FULL_SHAPE = [
  "proposal:steve",
  "proposal:user",
  "call:partner",
  "booking:steve",
  "notification-sent:steve",
  "notification-sent:steve",
  "answer:user",
];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "journey-e2e-"));
  at("2026-12-01T07:00:00.000Z");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("reference journey", () => {
  async function stepsUntilReminder(runtime: JourneyRuntime, stamps: string[]) {
    stamps.push(at("2026-12-01T07:00:00.000Z"));
    const proposed = await runtime.propose(flagged);
    expect(proposed).toEqual({
      kind: "proposal",
      proposal: { id: "proposal-obs-1", observationId: "obs-1", action: "booking", text: proposalText },
    });
    expect((await log(runtime)).shape).toEqual(["proposal:steve"]);

    const acceptedAt = at("2026-12-01T07:05:00.000Z");
    stamps.push(acceptedAt);
    const accepted = await runtime.acceptProposal(acceptInput([[confirm]]).input);
    expect(accepted.kind === "accepted" && accepted.calendar).toBe("registered");
    expect(calendarIds()).toEqual(["booking-req-1"]);
    expect(await notificationStates(runtime)).toEqual([
      [REMINDER_ID, "pending"],
      [DONE_ID, "pending"],
    ]);
    stamps.push(acceptedAt, acceptedAt); // call and booking share the accept instant

    stamps.push(at("2026-12-01T08:00:00.000Z"));
    const early = await runtime.notifications.dispatchDue();
    expect(early.ok && early.value.outcomes).toEqual([{ notificationId: REMINDER_ID, outcome: "sent" }]);
    expect(await notificationStates(runtime)).toEqual([
      [REMINDER_ID, "sent"],
      [DONE_ID, "pending"],
    ]);
  }

  async function stepsFromDoneQuestion(runtime: JourneyRuntime, stamps: string[]) {
    stamps.push(at("2026-12-01T09:31:00.000Z"));
    const late = await runtime.notifications.dispatchDue();
    expect(late.ok && late.value.outcomes).toEqual([{ notificationId: DONE_ID, outcome: "sent" }]);

    stamps.push(at("2026-12-01T09:45:00.000Z"));
    const answered = await runtime.notifications.answer({ notificationId: DONE_ID, value: "done" });
    expect(answered.ok).toBe(true);
    const listed = await runtime.notifications.list();
    expect(listed.ok && followUpState(listed.value)).toBe("done");
  }

  function expectFullLog(result: Awaited<ReturnType<typeof log>>, stamps: string[]) {
    expect(result.shape).toEqual(FULL_SHAPE);
    expect(result.seqs).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(result.entries[1]?.outcome.detail).toBe("accepted");
    expect(result.entries[1]?.action).toBe("proposal");
    expect(result.entries[4]?.subject.id).toBe(REMINDER_ID);
    expect(result.entries[5]?.subject.id).toBe(DONE_ID);
    expect(result.entries[6]?.outcome.detail).toBe("answer=done");
    const ats = result.entries.map((e) => e.at);
    expect(ats).toEqual(stamps);
    expect(ats).toEqual([...ats].sort());
  }

  it("plays propose, accept, book, remind, ask, answer", async () => {
    const runtime = build();
    const stamps: string[] = [];
    await stepsUntilReminder(runtime, stamps);
    await stepsFromDoneQuestion(runtime, stamps);
    // stamps: propose, accept, call, booking, reminder, done-question, answer
    expectFullLog(await log(runtime), stamps);
  });

  it("survives a process restart after the reminder", async () => {
    const stamps: string[] = [];
    await stepsUntilReminder(build(), stamps);
    const restarted = build();
    expect((await log(restarted)).seqs).toEqual([1, 2, 3, 4, 5]);
    expect(calendarIds()).toEqual(["booking-req-1"]);
    expect(await notificationStates(restarted)).toEqual([
      [REMINDER_ID, "sent"],
      [DONE_ID, "pending"],
    ]);
    await stepsFromDoneQuestion(restarted, stamps);
    expectFullLog(await log(build()), stamps);
    expect(await notificationStates(build())).toEqual([
      [REMINDER_ID, "sent"],
      [DONE_ID, "answered"],
    ]);
  });

  it("stops after two declines: no third partner, no calendar, no notification", async () => {
    const runtime = build();
    await runtime.propose(flagged);
    const third: ScriptedPracticeStep = { kind: "confirmed", confirmationId: "conf-3", slot };
    const { input, caller } = acceptInput([[{ kind: "refused" }], [{ kind: "unavailable" }], [third]]);
    const result = await runtime.acceptProposal(input);
    expect(result.kind === "accepted" && result.calendar).toBe("skipped");
    expect(caller.getHistory().map((h) => h.practitioner.practitionerId)).toEqual(["p1", "p2"]);
    expect(calendarIds()).toEqual([]);
    expect(await notificationStates(runtime)).toEqual([]);
    at("2026-12-01T09:31:00.000Z");
    const dispatched = await runtime.notifications.dispatchDue();
    expect(dispatched.ok && dispatched.value.outcomes).toEqual([]);
    expect(calendarIds()).toEqual([]);
    expect(await notificationStates(runtime)).toEqual([]);
    const entries = await log(runtime);
    expect(entries.shape).toEqual(["proposal:steve", "proposal:user", "call:partner", "call:partner"]);
    expect(entries.seqs).toEqual([1, 2, 3, 4]);
  });
});
