import type { AppointmentLocation, ConfirmedAppointment } from "./types.ts";

const copyLocation = (location: AppointmentLocation): AppointmentLocation =>
  location.kind === "physical"
    ? { kind: "physical", address: location.address }
    : location.label === undefined
      ? { kind: "remote" }
      : { kind: "remote", label: location.label };

export const copyAppointment = (
  appointment: ConfirmedAppointment,
): ConfirmedAppointment => ({
  id: appointment.id,
  confirmation: {
    status: "confirmed",
    reference: appointment.confirmation.reference,
  },
  practitioner:
    appointment.practitioner.specialty === undefined
      ? { name: appointment.practitioner.name }
      : {
          name: appointment.practitioner.name,
          specialty: appointment.practitioner.specialty,
        },
  startsAt: appointment.startsAt,
  endsAt: appointment.endsAt,
  location: copyLocation(appointment.location),
});
