import { parseNewActionLogEntry } from "@steve/shared";
import type { ActionLogWriter, NewActionLogEntry } from "@steve/shared";
import { describe, expect, it } from "vitest";

import { confirmedScript, declinedScript, noAnswerScript } from "./call-script-fixtures.ts";
import {
  bookAppointment,
  ScriptedPracticeCaller,
  type AppointmentRequest,
  type PracticeCaller,
  type PractitionerCandidate,
} from "./index.ts";

const request: AppointmentRequest = {
  requestId: "request-001",
  requestedWindow: {
    startsAt: "2026-12-01T09:00:00+01:00",
    endsAt: "2026-12-01T18:00:00+01:00",
  },
};
const candidates: readonly PractitionerCandidate[] = [
  { practitionerId: "practitioner-a", displayName: "Synthetic Practice A" },
  { practitionerId: "practitioner-b", displayName: "Synthetic Practice B" },
  { practitionerId: "practitioner-c", displayName: "Synthetic Practice C" },
];
const fixedNow = new Date("2026-12-01T08:00:00.000Z");

function memoryLog() {
  const entries: NewActionLogEntry[] = [];
  const actionLog: ActionLogWriter = {
    append: async (entry) => {
      entries.push(entry);
      return { ok: false, error: { kind: "full" } };
    },
  };
  return { entries, actionLog };
}

function okLog() {
  const entries: NewActionLogEntry[] = [];
  const actionLog: ActionLogWriter = {
    append: async (entry) => {
      entries.push(entry);
      return {
        ok: true,
        value: { ...entry, id: `id-${entries.length}`, seq: entries.length },
      };
    },
  };
  return { entries, actionLog };
}

function scripted(...scripts: readonly [string, Parameters<typeof scriptStep>[0]][]) {
  return new ScriptedPracticeCaller(
    scripts.map(([practitionerId, script]) => ({
      practitionerId,
      steps: [scriptStep(script)],
    })),
  );
}

function scriptStep(script: typeof confirmedScript) {
  return { kind: "script" as const, script };
}

function counting(caller: PracticeCaller) {
  const calls: string[] = [];
  return {
    calls,
    caller: {
      callPractice: async (input: Parameters<PracticeCaller["callPractice"]>[0]) => {
        calls.push(input.practitioner.practitionerId);
        return caller.callPractice(input);
      },
    },
  };
}

describe("simulated call logging", () => {
  it("logs one success and places no second call after a confirmation", async () => {
    const log = okLog();
    const spy = counting(scripted(["practitioner-a", confirmedScript], ["practitioner-b", declinedScript]));

    const result = await bookAppointment(request, candidates, spy.caller, {
      actionLog: log.actionLog,
      now: () => fixedNow,
    });

    expect(result.kind).toBe("confirmed");
    expect(spy.calls).toEqual(["practitioner-a"]);
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0]?.outcome.status).toBe("success");
  });

  it("stops after two non-confirmed calls and never calls a third partner", async () => {
    const log = okLog();
    const spy = counting(
      scripted(
        ["practitioner-a", declinedScript],
        ["practitioner-b", noAnswerScript],
        ["practitioner-c", confirmedScript],
      ),
    );

    const result = await bookAppointment(request, candidates, spy.caller, {
      actionLog: log.actionLog,
      now: () => fixedNow,
    });

    expect(result).toMatchObject({ kind: "not-confirmed", reason: "attempts-exhausted" });
    expect(spy.calls).toEqual(["practitioner-a", "practitioner-b"]);
    expect(log.entries.map((entry) => entry.outcome.status)).toEqual(["failure", "failure"]);
  });

  it("writes entries with the expected shape and the injected clock", async () => {
    const log = okLog();
    await bookAppointment(
      request,
      candidates,
      scripted(["practitioner-a", declinedScript], ["practitioner-b", noAnswerScript]),
      { actionLog: log.actionLog, now: () => fixedNow },
    );

    expect(log.entries).toEqual([
      {
        actor: { kind: "partner", partnerId: "practitioner-a", simulated: true },
        action: "call",
        at: "2026-12-01T08:00:00.000Z",
        outcome: { status: "failure", detail: "script=script-declined outcome=declined" },
        subject: { kind: "call", id: "request-001#1" },
      },
      {
        actor: { kind: "partner", partnerId: "practitioner-b", simulated: true },
        action: "call",
        at: "2026-12-01T08:00:00.000Z",
        outcome: { status: "failure", detail: "script=script-no-answer outcome=no-answer" },
        subject: { kind: "call", id: "request-001#2" },
      },
    ]);
    for (const entry of log.entries) {
      expect(parseNewActionLogEntry(entry).ok).toBe(true);
    }
  });

  it("logs a confirmed script as success with its detail", async () => {
    const log = okLog();
    await bookAppointment(request, candidates, scripted(["practitioner-a", confirmedScript]), {
      actionLog: log.actionLog,
      now: () => fixedNow,
    });

    expect(log.entries[0]?.outcome).toEqual({
      status: "success",
      detail: "script=script-confirmed outcome=confirmed",
    });
  });

  it("keeps the played script on the attempt", async () => {
    const result = await bookAppointment(
      request,
      candidates,
      scripted(["practitioner-a", declinedScript]),
    );

    expect(result.attempts[0]).toMatchObject({ kind: "refused", script: declinedScript });
  });

  it("logs caller-error and invalid-response as outcome=error", async () => {
    const log = okLog();
    const throwing: PracticeCaller = {
      callPractice: async () => {
        throw new Error("boom");
      },
    };
    const invalid: PracticeCaller = {
      callPractice: async (input) =>
        input.practitioner.practitionerId === "practitioner-a"
          ? JSON.parse('{"kind":"nonsense"}')
          : throwing.callPractice(input),
    };

    await bookAppointment(request, candidates, invalid, {
      actionLog: log.actionLog,
      now: () => fixedNow,
    });

    expect(log.entries.map((entry) => entry.outcome)).toEqual([
      { status: "failure", detail: "outcome=error" },
      { status: "failure", detail: "outcome=error" },
    ]);
  });

  it("logs plain responses without a script id", async () => {
    const log = okLog();
    await bookAppointment(request, candidates, { callPractice: async () => ({ kind: "refused" }) }, {
      actionLog: log.actionLog,
      now: () => fixedNow,
    });

    expect(log.entries[0]?.outcome.detail).toBe("outcome=declined");
  });

  it("fails closed when append returns ok false", async () => {
    const log = memoryLog();
    const spy = counting(scripted(["practitioner-a", declinedScript], ["practitioner-b", confirmedScript]));

    await expect(
      bookAppointment(request, candidates, spy.caller, {
        actionLog: log.actionLog,
        now: () => fixedNow,
      }),
    ).rejects.toThrow("booking: action log append failed");
    expect(spy.calls).toEqual(["practitioner-a"]);
  });

  it("fails closed when append rejects", async () => {
    const spy = counting(scripted(["practitioner-a", declinedScript], ["practitioner-b", confirmedScript]));
    const actionLog: ActionLogWriter = {
      append: async () => {
        throw new Error("disk");
      },
    };

    await expect(
      bookAppointment(request, candidates, spy.caller, { actionLog, now: () => fixedNow }),
    ).rejects.toThrow("booking: action log append failed");
    expect(spy.calls).toEqual(["practitioner-a"]);
  });

  it("fails when the log write of the last attempt fails", async () => {
    const log = memoryLog();

    await expect(
      bookAppointment(request, candidates, scripted(["practitioner-a", confirmedScript]), {
        actionLog: log.actionLog,
        now: () => fixedNow,
      }),
    ).rejects.toThrow("booking: action log append failed");
  });

  it("keeps the three-argument form identical and logs nothing", async () => {
    const plain = await bookAppointment(
      request,
      candidates,
      scripted(["practitioner-a", declinedScript], ["practitioner-b", confirmedScript]),
    );

    expect(plain.kind).toBe("confirmed");
    expect(plain.attempts.map((attempt) => attempt.kind)).toEqual(["refused", "confirmed"]);
  });
});
