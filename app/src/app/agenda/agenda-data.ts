/** Client-safe props of the Agenda page. Plain data only: no server import. */

type AgendaSource = "live" | "scripted";

export type AgendaLocation =
  | { readonly kind: "physical"; readonly address: string }
  | { readonly kind: "remote"; readonly label?: string };

export type AgendaAppointment = {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly practitionerName: string;
  readonly specialty?: string;
  readonly location: AgendaLocation;
  readonly source: AgendaSource;
};

export type AgendaReminder = {
  readonly appointmentId: string;
  readonly channel: "sms" | "call";
  readonly remindAt: string;
  readonly status: "scheduled" | "sent";
};

export type AgendaCalendarSync = {
  readonly source: AgendaSource;
  readonly state: "not-connected";
};

export type AgendaData = {
  readonly appointments: readonly AgendaAppointment[];
  readonly reminders: readonly AgendaReminder[];
  /** YYYY-MM-DD, Europe/Paris. */
  readonly initialDay: string;
  readonly calendarSync: AgendaCalendarSync;
};
