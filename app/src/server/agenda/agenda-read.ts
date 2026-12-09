/** Server only. Reads the Agenda page data and the .ics export from the demo runtime. */
import type { AgendaAppointment, AgendaCalendarSync, AgendaData, AgendaReminder } from "../../app/agenda/agenda-data.ts";
import type { Notification } from "@steve/shared";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { scripted } from "../view-models/index.ts";
import type { Sourced } from "../view-models/index.ts";

const dayFormat = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Paris" });

/** YYYY-MM-DD of the Europe/Paris day. */
export function parisDay(date: Date): string {
  const parts = Object.fromEntries(dayFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
}

type ReminderState = Extract<Notification, { readonly kind: "reminder-before" }>["state"];

/** Exhaustive: a new notification state fails to compile until it is mapped. */
export function reminderStatus(state: ReminderState): AgendaReminder["status"] {
  switch (state.status) {
    case "pending":
      return "scheduled";
    case "sent":
      return "sent";
  }
}

export type AgendaView = AgendaData & {
  readonly appointments: readonly Sourced<Omit<AgendaAppointment, "source">>[];
  readonly calendarSync: Sourced<Omit<AgendaCalendarSync, "source">>;
};

export async function readAgendaView(demo: DemoRuntime): Promise<AgendaView> {
  const now = await demo.now();
  return demo.read(async (runtime) => {
    const listed = runtime.agenda.list();
    if (listed.status !== "success") throw new Error("agenda read: list failed");
    const appointments = listed.value.map((item) =>
      scripted({
        id: item.id,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        practitionerName: item.practitioner.name,
        ...(item.practitioner.specialty === undefined ? {} : { specialty: item.practitioner.specialty }),
        location: item.location.kind === "physical"
          ? ({ kind: "physical", address: item.location.address } as const)
          : item.location.label === undefined
            ? ({ kind: "remote" } as const)
            : ({ kind: "remote", label: item.location.label } as const),
      }),
    );
    const notifications = await runtime.notifications.list();
    if (!notifications.ok) throw new Error("agenda read: notifications failed");
    // The runtime has one text reminder per appointment and no call channel yet.
    const reminders: AgendaReminder[] = notifications.value.flatMap((item) =>
      item.kind === "reminder-before"
        ? [{ appointmentId: item.appointmentId, channel: "sms" as const, remindAt: item.dueAt, status: reminderStatus(item.state) }]
        : [],
    );
    const upcoming = appointments.find((item) => Date.parse(item.startsAt) >= now.getTime());
    return {
      appointments,
      reminders,
      initialDay: parisDay(upcoming === undefined ? now : new Date(upcoming.startsAt)),
      calendarSync: scripted({ state: "not-connected" as const }),
    };
  });
}

export type IcsResult = { readonly status: "ok"; readonly ics: string } | { readonly status: "not-found" } | { readonly status: "invalid" } | { readonly status: "error" };

export async function exportAppointmentIcs(demo: DemoRuntime, id: string): Promise<IcsResult> {
  return demo.read((runtime): IcsResult => {
    const exported = runtime.agenda.exportIcs(id);
    if (exported.status === "success") return { status: "ok", ics: exported.value };
    if (exported.error.kind === "not-found") return { status: "not-found" };
    return exported.error.kind === "validation" ? { status: "invalid" } : { status: "error" };
  });
}
