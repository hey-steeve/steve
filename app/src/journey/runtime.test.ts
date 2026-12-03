import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppointmentLocation } from "@steve/agenda";
import { ScriptedPracticeCaller } from "@steve/booking";
import type { ScriptedPracticeStep } from "@steve/booking";
import type { Observation } from "@steve/shared";
import { createFileAppointmentStorage } from "../server/persistence/appointment-file.ts";
import { createJourneyRuntime, proposalText } from "./runtime.ts";
import type { AcceptInput } from "./runtime.ts";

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

function observation(flag: "H" | "L" | "N", value = 9): Observation {
  return {
    id: "obs-1",
    code: "synthetic-code",
    value,
    unit: "u",
    referenceRange: { low: 2, high: 5 },
    flag,
    effectiveAt: "2026-11-30T08:00:00.000Z",
  };
}

function accept(steps: ScriptedPracticeStep[][]): { input: AcceptInput; caller: ScriptedPracticeCaller } {
  const caller = new ScriptedPracticeCaller(
    steps.map((s, i) => ({ practitionerId: candidates[i]?.practitionerId ?? "", steps: s })),
  );
  return { input: { proposalId: "proposal-obs-1", request, candidates, caller, location }, caller };
}

let dir: string;
let time: Date;
const now = () => new Date(time);
const build = () => createJourneyRuntime({ dataDir: dir, now });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "journey-"));
  time = new Date("2026-12-01T07:00:00.000Z");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const calendarIds = () => createFileAppointmentStorage({ path: join(dir, "appointments.json") }).list().map((a) => a.id);

async function actions(runtime: ReturnType<typeof build>) {
  const entries = await runtime.actionLog.read();
  return entries.map((e) => `${e.action}:${e.actor.kind}`);
}

describe("propose", () => {
  it.each(["H", "L"] as const)("flag %s gives a proposal and one log entry", async (flag) => {
    const runtime = build();
    const result = await runtime.propose(observation(flag));
    expect(result).toEqual({
      kind: "proposal",
      proposal: { id: "proposal-obs-1", observationId: "obs-1", action: "booking", text: proposalText },
    });
    const entries = await runtime.actionLog.read();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actor: { kind: "steve" },
      action: "proposal",
      at: "2026-12-01T07:00:00.000Z",
      outcome: { status: "success" },
      subject: { kind: "proposal", id: "proposal-obs-1" },
    });
  });

  it("flag N gives no proposal and no log entry, even out of range", async () => {
    const runtime = build();
    expect(await runtime.propose(observation("N", 9))).toEqual({ kind: "none" });
    expect(await runtime.actionLog.read()).toEqual([]);
  });

  it("flag H gives a proposal even when the value is in range", async () => {
    const result = await build().propose(observation("H", 3));
    expect(result.kind).toBe("proposal");
  });

  it("rejects an invalid observation and logs nothing", async () => {
    const runtime = build();
    const result = await runtime.propose({ ...observation("H"), flag: "X" });
    expect(result).toEqual({ kind: "error", step: "observation", reason: "invalid observation" });
    expect(await runtime.actionLog.read()).toEqual([]);
  });

  it("proposal text has no diagnosis wording", () => {
    expect(proposalText).toBe("A result is outside its reference range. Book a check-up?");
  });
});

describe("acceptProposal", () => {
  it("confirms on the first partner: one call, calendar entry, notifications, ordered log", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    const { input, caller } = accept([[confirm]]);
    const result = await runtime.acceptProposal(input);
    expect(result.kind === "accepted" && result.calendar).toBe("registered");
    expect(caller.getHistory()).toHaveLength(1);
    expect(calendarIds()).toEqual(["booking-req-1"]);
    const listed = await runtime.notifications.list();
    expect(listed.ok && listed.value.map((n) => n.kind)).toEqual(["reminder-before", "done-question"]);
    const entries = await runtime.actionLog.read();
    expect(entries.map((e) => `${e.action}:${e.actor.kind}`)).toEqual([
      "proposal:steve",
      "proposal:user",
      "call:partner",
      "booking:steve",
    ]);
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(entries[1]?.outcome.detail).toBe("accepted");
  });

  it("declines then confirms: two calls, then calendar and notifications", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    const { input, caller } = accept([[{ kind: "refused" }], [confirm]]);
    const result = await runtime.acceptProposal(input);
    expect(result.kind === "accepted" && result.calendar).toBe("registered");
    expect(caller.getHistory()).toHaveLength(2);
    expect(await actions(runtime)).toEqual([
      "proposal:steve",
      "proposal:user",
      "call:partner",
      "call:partner",
      "booking:steve",
    ]);
    const listed = await runtime.notifications.list();
    expect(listed.ok && listed.value).toHaveLength(2);
  });

  it("stops after two refusals: no third call, no calendar, no notification", async () => {
    const runtime = build();
    await runtime.propose(observation("L"));
    const third = { kind: "confirmed", confirmationId: "conf-3", slot } as const;
    const { input, caller } = accept([[{ kind: "refused" }], [{ kind: "unavailable" }], [third]]);
    const result = await runtime.acceptProposal(input);
    expect(result.kind === "accepted" && result.calendar).toBe("skipped");
    expect(result.kind === "accepted" && result.notifications).toEqual([]);
    expect(caller.getHistory().map((h) => h.practitioner.practitionerId)).toEqual(["p1", "p2"]);
    const listed = await runtime.notifications.list();
    expect(listed.ok && listed.value).toEqual([]);
    expect(calendarIds()).toEqual([]);
    expect(await actions(runtime)).toEqual(["proposal:steve", "proposal:user", "call:partner", "call:partner"]);
    const second = await build().acceptProposal(accept([[confirm]]).input);
    expect(second).toMatchObject({ kind: "error", step: "acceptance" });
  });

  it("refuses an unknown proposal and logs nothing", async () => {
    const runtime = build();
    const result = await runtime.acceptProposal(accept([[confirm]]).input);
    expect(result).toEqual({ kind: "error", step: "acceptance", reason: "unknown proposal" });
    expect(await runtime.actionLog.read()).toEqual([]);
  });

  it("refuses a second acceptance", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    await runtime.acceptProposal(accept([[confirm]]).input);
    const again = await runtime.acceptProposal(accept([[confirm]]).input);
    expect(again).toEqual({ kind: "error", step: "acceptance", reason: "already accepted" });
  });

  it("names the booking step when booking throws", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    const { input } = accept([[confirm]]);
    const result = await runtime.acceptProposal({ ...input, request: { ...request, requestId: "" } });
    expect(result).toMatchObject({ kind: "error", step: "booking" });
    expect(await actions(runtime)).toEqual(["proposal:steve", "proposal:user"]);
  });
});

describe("concurrency", () => {
  it("lets one of two concurrent acceptances book", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    const first = accept([[confirm]]);
    const second = accept([[confirm]]);
    const results = await Promise.all([runtime.acceptProposal(first.input), runtime.acceptProposal(second.input)]);
    expect(results.map((r) => r.kind)).toEqual(["accepted", "error"]);
    expect(results[1]).toEqual({ kind: "error", step: "acceptance", reason: "already accepted" });
    expect(first.caller.getHistory()).toHaveLength(1);
    expect(second.caller.getHistory()).toHaveLength(0);
    expect((await actions(runtime)).filter((a) => a === "proposal:user")).toHaveLength(1);
  });
});

describe("action log read failure", () => {
  it("returns an acceptance error", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    appendFileSync(join(dir, "action-log.jsonl"), "not json\n{}\n");
    const { input, caller } = accept([[confirm]]);
    expect(await runtime.acceptProposal(input)).toEqual({ kind: "error", step: "acceptance", reason: "action log failed" });
    expect(caller.getHistory()).toHaveLength(0);
  });
});

describe("full sequence and restart", () => {
  it("logs proposal, acceptance, call, booking, reminder, done-question, answer in order", async () => {
    const runtime = build();
    await runtime.propose(observation("H"));
    await runtime.acceptProposal(accept([[confirm]]).input);
    time = new Date("2026-12-01T08:00:00.000Z");
    await runtime.notifications.dispatchDue();
    time = new Date("2026-12-01T09:30:00.000Z");
    await runtime.notifications.dispatchDue();
    const answered = await runtime.notifications.answer({
      notificationId: "booking-req-1:done-question",
      value: "done",
    });
    expect(answered.ok).toBe(true);
    const entries = await runtime.actionLog.read();
    expect(entries.map((e) => e.action)).toEqual([
      "proposal",
      "proposal",
      "call",
      "booking",
      "notification-sent",
      "notification-sent",
      "answer",
    ]);
    expect(entries.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(entries.map((e) => e.actor.kind)).toEqual(["steve", "user", "partner", "steve", "steve", "steve", "user"]);
  });

  it("keeps log, calendar entry and notifications after a restart", async () => {
    const first = build();
    await first.propose(observation("H"));
    await first.acceptProposal(accept([[confirm]]).input);
    const second = build();
    expect(await actions(second)).toEqual(["proposal:steve", "proposal:user", "call:partner", "booking:steve"]);
    const listed = await second.notifications.list();
    expect(listed.ok && listed.value.map((n) => n.id)).toEqual([
      "booking-req-1:reminder-before",
      "booking-req-1:done-question",
    ]);
    const again = await second.acceptProposal(accept([[confirm]]).input);
    expect(again).toMatchObject({ kind: "error", step: "acceptance" });
  });
});

describe("options and clock", () => {
  it("rejects invalid options", () => {
    expect(() => createJourneyRuntime({ dataDir: "", now })).toThrow("journey: invalid options");
  });

  it("throws on an invalid clock and logs nothing", async () => {
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("nope") });
    await expect(runtime.propose(observation("H"))).rejects.toThrow("journey: invalid clock");
    expect(await runtime.actionLog.read()).toEqual([]);
  });

  const badClocks: [string, () => Date][] = [
    ["throws", () => { throw new Error("boom"); }],
    ["is not a date", () => Object.create(null)],
    ["is NaN", () => new Date(NaN)],
  ];
  it.each(badClocks)("rejects with a clock error when the clock %s", async (_name, clock) => {
    const runtime = createJourneyRuntime({ dataDir: dir, now: clock });
    await expect(runtime.propose(observation("H"))).rejects.toThrow(new TypeError("journey: invalid clock"));
    const good = build();
    await good.propose(observation("H"));
    const broken = createJourneyRuntime({ dataDir: dir, now: clock });
    await expect(broken.acceptProposal(accept([[confirm]]).input)).rejects.toThrow(new TypeError("journey: invalid clock"));
  });

  it("rejects with a clock error when the clock fails late in acceptance", async () => {
    let calls = 0;
    let limit = Infinity;
    const counting = () => (++calls > limit ? new Date(NaN) : new Date(time));
    const probe = createJourneyRuntime({ dataDir: dir, now: counting });
    await probe.propose(observation("H"));
    const before = calls;
    await probe.acceptProposal(accept([[confirm]]).input);
    const total = calls - before;
    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "journey-"));
    calls = 0;
    const runtime = createJourneyRuntime({ dataDir: dir, now: counting });
    await runtime.propose(observation("H"));
    limit = calls + total - 1;
    await expect(runtime.acceptProposal(accept([[confirm]]).input)).rejects.toThrow(new TypeError("journey: invalid clock"));
  });

  it.each(["  ", "a\0b"])("rejects dataDir %j", (dataDir) => {
    expect(() => createJourneyRuntime({ dataDir, now })).toThrow("journey: invalid options");
  });

  it("stamps entries with the injected clock", async () => {
    time = new Date("2031-05-06T07:08:09.000Z");
    const runtime = build();
    await runtime.propose(observation("H"));
    const entries = await runtime.actionLog.read();
    expect(entries[0]?.at).toBe("2031-05-06T07:08:09.000Z");
  });
});
