import { createAgenda, InMemoryAppointmentStorage } from "@steve/agenda";
import {
  createReminderService,
  InMemoryReminderStorage,
  ScriptedReminderSender,
  type Reminder,
} from "@steve/reminders";

export const appointmentId = "appt-demo-1";

export const initialReminder: Reminder = {
  id: "rem-demo-1",
  appointmentId,
  remindAt: "2026-12-01T18:00:00+01:00",
  channel: "sms",
  details: { type: "appointment" },
  createdAt: "2026-11-27T10:00:00.000Z",
  attemptCount: 0,
  status: "scheduled",
};

function createDemoReminderRuntime() {
  const agenda = createAgenda({
    storage: new InMemoryAppointmentStorage(),
    clock: { now: () => new Date("2026-11-27T10:00:00Z") },
  });
  agenda.register({
    id: appointmentId,
    confirmation: { status: "confirmed", reference: "CONF-0001" },
    practitioner: { name: "Camille Lunéval" },
    startsAt: "2026-12-02T10:00:00+01:00",
    endsAt: "2026-12-02T10:30:00+01:00",
    location: { kind: "physical", address: "1 rue des Nuages Mauves, 75011 Paris" },
  });
  let counter = 0;
  const service = createReminderService({
    agendaSource: {
      async getAppointment(id) {
        const found = agenda.get(id);
        if (found.status === "error") return null;
        return {
          id: found.value.id,
          startAt: found.value.startsAt,
          title: `Appointment with ${found.value.practitioner.name}`,
          location:
            found.value.location.kind === "physical"
              ? found.value.location.address
              : found.value.location.label ?? "Video consultation",
        };
      },
    },
    sender: new ScriptedReminderSender([]),
    storage: new InMemoryReminderStorage(),
    now: () => new Date("2026-11-27T10:00:00Z"),
    generateId: () => {
      counter += 1;
      return `rem-demo-${counter}`;
    },
  });
  return service;
}

let runtime: Promise<ReturnType<typeof createDemoReminderRuntime>> | undefined;

export function getDemoReminderService() {
  runtime ??= (async () => {
    const service = createDemoReminderRuntime();
    await service.schedule({
      appointmentId,
      remindAt: initialReminder.remindAt,
      channel: initialReminder.channel,
      details: { type: "appointment" },
    });
    return service;
  })();
  return runtime;
}

export async function listDemoReminders(): Promise<readonly Reminder[]> {
  const service = await getDemoReminderService();
  const listed = await service.list();
  return listed.ok ? listed.value : [];
}
