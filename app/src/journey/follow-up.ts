import type { Agenda } from "@steve/agenda";
import type { AgendaSource, NotificationService } from "@steve/reminders";

/** Maps a confirmed appointment from Agenda to the notification AgendaSource. */
export function createAgendaNotificationSource(agenda: Agenda): AgendaSource {
  return {
    async getAppointment(id) {
      const result = agenda.get(id);
      if (result.status === "success") {
        const { id: appointmentId, startsAt, endsAt } = result.value;
        return { id: appointmentId, startAt: startsAt, endAt: endsAt };
      }
      if (result.error.kind === "not-found") return null;
      throw new Error("follow-up: agenda unavailable");
    },
  };
}

export function planFollowUp(
  input: { readonly appointmentId: string; readonly minutesBefore: number },
  notifications: NotificationService,
) {
  return notifications.planForAppointment(input);
}
