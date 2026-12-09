import type { Agenda, AgendaClock, AgendaError, AppointmentLocation, ConfirmedAppointment } from "@steve/agenda";
import type { BookingResult } from "@steve/booking";
import type { ActionLogWriter } from "@steve/shared";

export type RegisterBookingResult =
  | { readonly status: "registered"; readonly appointment: ConfirmedAppointment }
  | { readonly status: "skipped"; readonly reason: "not-confirmed" }
  | {
      readonly status: "error";
      readonly error: AgendaError | { readonly kind: "log-failed" } | { readonly kind: "rollback-failed" };
    };

export async function registerConfirmedBooking(
  input: { readonly booking: BookingResult; readonly location: AppointmentLocation },
  deps: {
    readonly agenda: Agenda;
    readonly actionLog: ActionLogWriter;
    readonly clock: AgendaClock;
  },
): Promise<RegisterBookingResult> {
  const { booking, location } = input;
  const { agenda, actionLog, clock } = deps;
  if (booking.kind !== "confirmed") return { status: "skipped", reason: "not-confirmed" };

  const requestId = booking.requestId;
  const confirmationId = booking.confirmationId;
  const { displayName: practitionerName, specialty } = booking.practitioner;
  const startsAt = booking.slot.startsAt;
  const endsAt = booking.slot.endsAt;

  const now = clock.now();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("journey: invalid clock");
  }
  const at = now.toISOString();

  const id = `booking-${requestId}`;
  const registered = agenda.register({
    id,
    confirmation: { status: "confirmed", reference: confirmationId },
    practitioner: specialty === undefined ? { name: practitionerName } : { name: practitionerName, specialty },
    startsAt,
    endsAt,
    location,
  });
  if (registered.status === "error") return registered;

  let logged = false;
  try {
    const result = await actionLog.append({
      actor: { kind: "steve" },
      action: "booking",
      at,
      outcome: { status: "success", detail: "calendar entry created" },
      subject: { kind: "booking", id },
    });
    logged = result.ok;
  } catch {
    logged = false;
  }
  if (!logged) {
    let removed = false;
    try {
      removed = agenda.remove(id).status === "success";
    } catch {
      removed = false;
    }
    if (!removed) return { status: "error", error: { kind: "rollback-failed" } };
    return { status: "error", error: { kind: "log-failed" } };
  }
  return { status: "registered", appointment: structuredClone(registered.value) };
}
