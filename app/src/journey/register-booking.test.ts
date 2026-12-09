import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgenda, InMemoryAppointmentStorage } from "@steve/agenda";
import type { Agenda, AppointmentLocation, AppointmentStorage } from "@steve/agenda";
import { bookAppointment, ScriptedPracticeCaller } from "@steve/booking";
import type { BookingResult, ScriptedPracticeStep } from "@steve/booking";
import { parseNewActionLogEntry } from "@steve/shared";
import type { ActionLogAppendResult, ActionLogWriter, NewActionLogEntry } from "@steve/shared";
import { createFileAppointmentStorage } from "../server/persistence/appointment-file.ts";
import { registerConfirmedBooking } from "./register-booking.ts";

const NOW = new Date("2026-12-01T08:00:00.000Z");
const clock = { now: () => new Date(NOW) };
const location: AppointmentLocation = { kind: "physical", address: "1 Synthetic Street, Paris" };
const request = {
  requestId: "req-1",
  requestedWindow: {
    startsAt: "2026-12-01T09:00:00+01:00",
    endsAt: "2026-12-01T12:00:00+01:00",
  },
};
const slot = { startsAt: "2026-12-01T10:00:00+01:00", endsAt: "2026-12-01T10:30:00+01:00" };
const candidates = [
  { practitionerId: "p1", displayName: "Dr Synthetic One" },
  { practitionerId: "p2", displayName: "Dr Synthetic Two" },
];

async function book(steps: ScriptedPracticeStep[][], list = candidates): Promise<BookingResult> {
  const caller = new ScriptedPracticeCaller(
    steps.map((s, i) => ({ practitionerId: candidates[i]?.practitionerId ?? "", steps: s })),
  );
  return bookAppointment(request, list, caller);
}

const confirmedSteps: ScriptedPracticeStep[] = [
  { kind: "confirmed", confirmationId: "conf-1", slot },
];

function recordingLog(result?: () => Promise<ActionLogAppendResult>) {
  const entries: NewActionLogEntry[] = [];
  const writer: ActionLogWriter = {
    append: async (entry) => {
      entries.push(entry);
      if (result !== undefined) return result();
      return { ok: true, value: { ...entry, id: "log-1", seq: entries.length } };
    },
  };
  return { entries, writer };
}

function listOf(agenda: Agenda) {
  const res = agenda.list();
  return res.status === "success" ? res.value : [];
}

describe("registerConfirmedBooking", () => {
  it("carries the candidate specialty to the appointment, and none otherwise", async () => {
    const withSpecialty = candidates.map((item, i) => (i === 0 ? { ...item, specialty: "Ophtalmologie" } : item));
    for (const [list, practitioner] of [
      [withSpecialty, { name: "Dr Synthetic One", specialty: "Ophtalmologie" }],
      [candidates, { name: "Dr Synthetic One" }],
    ] as const) {
      const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
      const booking = await book([confirmedSteps], [...list]);
      await registerConfirmedBooking({ booking, location }, { agenda, actionLog: recordingLog().writer, clock });
      expect(listOf(agenda).map((item) => item.practitioner)).toEqual([practitioner]);
    }
  });

  it("creates one calendar entry and one log entry for a confirmed booking", async () => {
    const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
    const log = recordingLog();
    const booking = await book([confirmedSteps]);
    const res = await registerConfirmedBooking(
      { booking, location },
      { agenda, actionLog: log.writer, clock },
    );
    const expected = {
      id: "booking-req-1",
      confirmation: { status: "confirmed", reference: "conf-1" },
      practitioner: { name: "Dr Synthetic One" },
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      location,
    };
    expect(res).toEqual({ status: "registered", appointment: expected });
    expect(listOf(agenda)).toEqual([expected]);
    expect(log.entries).toEqual([
      {
        actor: { kind: "steve" },
        action: "booking",
        at: NOW.toISOString(),
        outcome: { status: "success", detail: "calendar entry created" },
        subject: { kind: "booking", id: "booking-req-1" },
      },
    ]);
    expect(parseNewActionLogEntry(log.entries[0]).ok).toBe(true);
  });

  const notConfirmedCases: [string, ScriptedPracticeStep[][], typeof candidates][] = [
    ["attempts-exhausted", [[{ kind: "refused" }], [{ kind: "unavailable" }]], candidates],
    ["no-candidates", [], []],
  ];
  it.each(notConfirmedCases)("skips a not-confirmed booking (%s)", async (reason, steps, list) => {
    const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
    const log = recordingLog();
    const booking = await book(steps, list);
    expect(booking.kind === "not-confirmed" && booking.reason).toBe(reason);
    const res = await registerConfirmedBooking(
      { booking, location },
      { agenda, actionLog: log.writer, clock },
    );
    expect(res).toEqual({ status: "skipped", reason: "not-confirmed" });
    expect(listOf(agenda)).toEqual([]);
    expect(log.entries).toEqual([]);
  });

  it("refuses a second registration of the same booking", async () => {
    const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
    const log = recordingLog();
    const booking = await book([confirmedSteps]);
    const deps = { agenda, actionLog: log.writer, clock };
    await registerConfirmedBooking({ booking, location }, deps);
    const res = await registerConfirmedBooking({ booking, location }, deps);
    expect(res).toEqual({
      status: "error",
      error: { kind: "already-exists", id: "booking-req-1" },
    });
    expect(listOf(agenda)).toHaveLength(1);
    expect(log.entries).toHaveLength(1);
  });

  it.each([
    ["not ok", async (): Promise<ActionLogAppendResult> => ({ ok: false, error: { kind: "full" } })],
    ["rejects", async (): Promise<ActionLogAppendResult> => Promise.reject(new Error("boom"))],
  ])("removes the entry when the log append fails (%s)", async (_name, failure) => {
    const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
    const log = recordingLog(failure);
    const booking = await book([confirmedSteps]);
    const res = await registerConfirmedBooking(
      { booking, location },
      { agenda, actionLog: log.writer, clock },
    );
    expect(res).toEqual({ status: "error", error: { kind: "log-failed" } });
    expect(log.entries).toHaveLength(1);
    expect(listOf(agenda)).toEqual([]);
  });

  const failingDeletes: [string, (inner: AppointmentStorage) => AppointmentStorage][] = [
    [
      "delete throws",
      (inner) => ({
        list: () => inner.list(),
        get: (id) => inner.get(id),
        create: (appointment) => inner.create(appointment),
        delete: () => {
          throw new Error("disk");
        },
      }),
    ],
    [
      "delete not-found",
      (inner) => ({
        list: () => inner.list(),
        get: (id) => inner.get(id),
        create: (appointment) => inner.create(appointment),
        delete: () => ({ status: "not-found" }),
      }),
    ],
  ];
  it.each(failingDeletes)("reports rollback-failed when the removal fails (%s)", async (_n, wrap) => {
    const inner = new InMemoryAppointmentStorage();
    const agenda = createAgenda({ storage: wrap(inner), clock });
    const log = recordingLog(async () => ({ ok: false, error: { kind: "full" } }));
    const booking = await book([confirmedSteps]);
    const res = await registerConfirmedBooking(
      { booking, location },
      { agenda, actionLog: log.writer, clock },
    );
    expect(res).toEqual({ status: "error", error: { kind: "rollback-failed" } });
    expect(inner.list().map((a) => a.id)).toEqual(["booking-req-1"]);
  });

  it("throws on an invalid clock before any write", async () => {
    const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
    const log = recordingLog();
    const booking = await book([confirmedSteps]);
    await expect(
      registerConfirmedBooking(
        { booking, location },
        { agenda, actionLog: log.writer, clock: { now: () => new Date(Number.NaN) } },
      ),
    ).rejects.toThrow(new TypeError("journey: invalid clock"));
    expect(listOf(agenda)).toEqual([]);
    expect(log.entries).toEqual([]);
  });

  it("exports the confirmed entry to a valid .ics", async () => {
    const agenda = createAgenda({ storage: new InMemoryAppointmentStorage(), clock });
    const booking = await book([confirmedSteps]);
    await registerConfirmedBooking(
      { booking, location },
      { agenda, actionLog: recordingLog().writer, clock },
    );
    const res = agenda.exportIcs("booking-req-1");
    expect(res.status).toBe("success");
    const text = res.status === "success" ? res.value : "";
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    const lines = text.slice(0, -2).split("\r\n").reduce<string[]>((acc, line) => {
      if (/^[ \t]/.test(line) && acc.length > 0) acc[acc.length - 1] += line.slice(1);
      else acc.push(line);
      return acc;
    }, []);
    const value = (name: string) =>
      lines.filter((l) => l.startsWith(`${name}:`)).map((l) => l.slice(name.length + 1));
    const utc = (iso: string) =>
      new Date(iso).toISOString().replaceAll("-", "").replaceAll(":", "").replace(".000Z", "Z");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines.at(-1)).toBe("END:VCALENDAR");
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    expect(lines.filter((l) => l === "END:VEVENT")).toHaveLength(1);
    expect(value("UID")).toEqual(["booking-req-1@agenda.steve.local"]);
    expect(value("DTSTART")).toEqual([utc(slot.startsAt)]);
    expect(value("DTEND")).toEqual([utc(slot.endsAt)]);
    expect(value("DTSTART")[0]).toMatch(/^\d{8}T\d{6}Z$/);
    expect(value("DTSTAMP")).toEqual([utc(NOW.toISOString())]);
    expect(value("SUMMARY")[0]).toContain("Dr Synthetic One");
  });

  describe("restart", () => {
    let dir = "";
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "journey-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it("keeps the entry and its .ics export after a restart", async () => {
      const path = join(dir, "data", "appointments.json");
      const first = createAgenda({ storage: createFileAppointmentStorage({ path }), clock });
      const booking = await book([confirmedSteps]);
      await registerConfirmedBooking(
        { booking, location },
        { agenda: first, actionLog: recordingLog().writer, clock },
      );
      const second = createAgenda({ storage: createFileAppointmentStorage({ path }), clock });
      expect(listOf(second).map((a) => a.id)).toEqual(["booking-req-1"]);
      const ics = second.exportIcs("booking-req-1");
      expect(ics.status === "success" && ics.value).toContain("BEGIN:VEVENT");
    });

    const bookingN = async (n: number) => {
      const caller = new ScriptedPracticeCaller([
        { practitionerId: "p1", steps: [{ kind: "confirmed", confirmationId: `c${n}`, slot }] },
      ]);
      return bookAppointment({ ...request, requestId: `r${n}` }, candidates, caller);
    };

    it("reaches the agenda capacity before the storage default limit", async () => {
      const path = join(dir, "appointments.json");
      const agenda = createAgenda({
        storage: createFileAppointmentStorage({ path }),
        clock,
        maximumAppointments: 1_001,
      });
      const seed = Array.from({ length: 1_000 }, (_, i) => ({
        id: `seed-${i}`,
        confirmation: { status: "confirmed", reference: "ref" },
        practitioner: { name: "Dr Synthetic" },
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        location,
      }));
      writeFileSync(path, JSON.stringify(seed));
      const deps = { agenda, actionLog: recordingLog().writer, clock };
      const res = await registerConfirmedBooking({ booking: await bookingN(1), location }, deps);
      expect(res.status).toBe("registered");
      expect(listOf(agenda)).toHaveLength(1_001);
      const over = await registerConfirmedBooking({ booking: await bookingN(2), location }, deps);
      expect(over).toEqual({ status: "error", error: { kind: "capacity-reached", limit: 1_001 } });
    });

    it("applies an explicit maxEntries", async () => {
      const path = join(dir, "appointments.json");
      const storage = createFileAppointmentStorage({ path, maxEntries: 1 });
      const agenda = createAgenda({ storage, clock });
      const deps = { agenda, actionLog: recordingLog().writer, clock };
      await registerConfirmedBooking({ booking: await bookingN(1), location }, deps);
      expect(listOf(agenda).map((a) => a.id)).toEqual(["booking-r1"]);
      expect(() =>
        storage.create({
          id: "other",
          confirmation: { status: "confirmed", reference: "ref" },
          practitioner: { name: "Dr Synthetic" },
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          location,
        }),
      ).toThrow(Error);
    });
  });
});
