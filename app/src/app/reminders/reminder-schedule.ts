import { createReminderService, InMemoryReminderStorage, ScriptedReminderSender } from "@steve/reminders";
import type { Reminder } from "@steve/reminders";

type ScheduleAppointment = {
  readonly appointmentId: string;
  readonly practitionerName: string;
  readonly startsAt: string;
  /** First reminder, ISO. */
  readonly remindAt: string;
};

/** In-browser demo scheduler for one appointment. It starts with one scheduled text reminder. */
export async function createDemoReminderSchedule(appointment: ScheduleAppointment, nowIso: string) {
  const now = () => new Date(nowIso);
  let counter = 0;
  const service = createReminderService({
    agendaSource: {
      getAppointment: async () => ({ id: appointment.appointmentId, startAt: appointment.startsAt, title: appointment.practitionerName, location: appointment.practitionerName }),
    },
    sender: new ScriptedReminderSender([]),
    storage: new InMemoryReminderStorage(),
    now,
    generateId: () => `rem-demo-${(counter += 1)}`,
  });
  const first = await service.schedule({ appointmentId: appointment.appointmentId, remindAt: appointment.remindAt, channel: "sms", details: { type: "appointment" } });
  const initial: Reminder | undefined = first.ok ? first.value : undefined;
  return { service, initial };
}

const zone = "Europe/Paris";
const intlLocales = { fr: "fr-FR", en: "en-GB" } as const;

export function formatWhen(iso: string, locale: keyof typeof intlLocales): string {
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return iso;
  return new Intl.DateTimeFormat(intlLocales[locale], { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: zone }).format(date);
}

export function formatDay(iso: string, locale: keyof typeof intlLocales): string {
  return new Intl.DateTimeFormat(intlLocales[locale], { weekday: "short", day: "numeric", month: "short", timeZone: zone }).format(new Date(iso));
}

export function formatTime(iso: string, locale: keyof typeof intlLocales): string {
  return new Intl.DateTimeFormat(intlLocales[locale], { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(new Date(iso));
}

const parisParts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", timeZone: zone });

/** The instant of `hour`:00 on the Paris calendar day `day` (YYYY-MM-DD). */
function parisInstant(day: string, hour: number): Date {
  const hh = String(hour).padStart(2, "0");
  for (const offset of ["+01:00", "+02:00"]) {
    const candidate = new Date(`${day}T${hh}:00:00${offset}`);
    const parts = Object.fromEntries(parisParts.formatToParts(candidate).map(({ type, value }) => [type, value]));
    if (`${parts["year"]}-${parts["month"]}-${parts["day"]}` === day && parts["hour"] === hh) return candidate;
  }
  return new Date(`${day}T${hh}:00:00+01:00`);
}

export type SlotId = "eve18" | "eve20" | "morning8";

/** Reminder slots for an appointment, in Paris time. Only slots after `nowIso` and before the start are kept. */
export function reminderSlots(startsAt: string, nowIso: string): readonly { readonly id: SlotId; readonly remindAt: string }[] {
  const start = new Date(startsAt);
  const day = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).format(start);
  const before = new Date(`${day}T12:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 1);
  const eve = before.toISOString().slice(0, 10);
  const slots = [
    { id: "eve18", at: parisInstant(eve, 18) },
    { id: "eve20", at: parisInstant(eve, 20) },
    { id: "morning8", at: parisInstant(day, 8) },
  ] as const;
  return slots
    .filter(({ at }) => at.getTime() > Date.parse(nowIso) && at.getTime() < start.getTime())
    .map(({ id, at }) => ({ id, remindAt: at.toISOString() }));
}
