import { describe, expect, it } from "vitest";
import { createAgenda, InMemoryAppointmentStorage } from "@steve/agenda";
import type { Agenda, AppointmentStorage } from "@steve/agenda";
import { InMemoryNotificationStorage, createNotificationService, followUpState } from "@steve/reminders";
import { parseNewActionLogEntry } from "@steve/shared";
import type { NewActionLogEntry } from "@steve/shared";
import { createAgendaNotificationSource, planFollowUp } from "./follow-up.ts";

const STARTS = "2026-11-28T10:00:00.000Z";
const ENDS = "2026-11-28T10:30:00.000Z";
let time = new Date("2026-11-27T08:00:00.000Z");
const clock = { now: () => new Date(time) };

function agendaWith(storage: AppointmentStorage = new InMemoryAppointmentStorage()): Agenda {
  const agenda = createAgenda({ storage, clock });
  const registered = agenda.register({
    id: "apt_1",
    confirmation: { status: "confirmed", reference: "conf-1" },
    practitioner: { name: "Dr Synthetic" },
    startsAt: STARTS,
    endsAt: ENDS,
    location: { kind: "physical", address: "1 Synthetic Street, Paris" },
  });
  expect(registered.status).toBe("success");
  return agenda;
}

describe("createAgendaNotificationSource", () => {
  it("maps startsAt to startAt and endsAt to endAt only", async () => {
    const source = createAgendaNotificationSource(agendaWith());
    expect(await source.getAppointment("apt_1")).toEqual({ id: "apt_1", startAt: STARTS, endAt: ENDS });
  });

  it("returns null for an unknown id", async () => {
    expect(await createAgendaNotificationSource(agendaWith()).getAppointment("zz")).toBeNull();
  });

  it("reads result.value once", async () => {
    const agenda = agendaWith();
    const found = agenda.get("apt_1");
    if (found.status !== "success") throw new Error("missing");
    let reads = 0;
    const result = {
      status: "success" as const,
      get value() {
        reads += 1;
        return reads === 1 ? found.value : { ...found.value, id: "other", startsAt: ENDS };
      },
    };
    const source = createAgendaNotificationSource({ ...agenda, get: () => result });
    expect(await source.getAppointment("apt_1")).toEqual({ id: "apt_1", startAt: STARTS, endAt: ENDS });
  });

  it("throws a generic error on a storage error", async () => {
    const agenda = agendaWith();
    const broken: Agenda = {
      ...agenda,
      get: () => ({ status: "error", error: { kind: "storage-error" } }),
    };
    await expect(createAgendaNotificationSource(broken).getAppointment("apt_1")).rejects.toThrow(
      "follow-up: agenda unavailable",
    );
  });
});

describe("follow-up sequence", () => {
  it("runs plan, reminder, done-question, answer", async () => {
    time = new Date("2026-11-27T08:00:00.000Z");
    const logged: NewActionLogEntry[] = [];
    const service = createNotificationService({
      agendaSource: createAgendaNotificationSource(agendaWith()),
      storage: new InMemoryNotificationStorage(),
      actionLog: {
        append: async (entry) => {
          logged.push(entry);
          return { ok: true, value: { ...entry, id: "l", seq: logged.length } };
        },
      },
      now: clock.now,
    });
    const planned = await planFollowUp({ appointmentId: "apt_1", minutesBefore: 60 }, service);
    expect(planned.ok && planned.value.map((n) => n.kind)).toEqual(["reminder-before", "done-question"]);

    time = new Date("2026-11-28T09:00:00.000Z");
    const first = await service.dispatchDue();
    expect(first.ok && first.value.outcomes).toEqual([{ notificationId: "apt_1:reminder-before", outcome: "sent" }]);

    time = new Date(ENDS);
    const second = await service.dispatchDue();
    expect(second.ok && second.value.outcomes).toEqual([{ notificationId: "apt_1:done-question", outcome: "sent" }]);
    const awaiting = await service.list();
    expect(awaiting.ok && followUpState(awaiting.value)).toBe("awaiting-answer");

    time = new Date("2026-11-28T11:00:00.000Z");
    const answered = await service.answer({ notificationId: "apt_1:done-question", value: "done" });
    expect(answered.ok && answered.value.followUp).toBe("done");
    const after = await service.list();
    expect(after.ok && after.value.map((n) => n.state.status)).toEqual(["sent", "answered"]);
    expect(logged.map((e) => e.action)).toEqual(["notification-sent", "notification-sent", "answer"]);
    expect(logged.every((e) => parseNewActionLogEntry(e).ok)).toBe(true);
  });
});
