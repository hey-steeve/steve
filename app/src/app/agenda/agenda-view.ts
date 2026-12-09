import { dateTimeLocales, type Locale } from "../../i18n/config";
import { createTranslator } from "../../i18n/translate";
import { parisDay } from "../../server/agenda/agenda-read.ts";
import type { AgendaAppointment, AgendaData } from "./agenda-data";

// UTC noon represents each Paris calendar date for arithmetic across DST changes.
const calendarDate = (key: string) => new Date(`${key}T12:00:00Z`);
const dayKey = (date: Date) => date.toISOString().slice(0, 10);
const firstSelectableDay = calendarDate("1900-01-01");
const lastSelectableDay = calendarDate("2100-12-31");

function addDays(date: Date, count: number): Date {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + count);
  return shifted;
}

function parseDay(value: string | string[] | undefined): Date | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = calendarDate(value);
  if (!Number.isFinite(date.getTime()) || date < firstSelectableDay || date > lastSelectableDay) return undefined;
  return dayKey(date) === value ? date : undefined;
}

function weekLinkDay(date: Date): string {
  if (date < firstSelectableDay) return dayKey(firstSelectableDay);
  if (date > lastSelectableDay) return dayKey(lastSelectableDay);
  return dayKey(date);
}

export function agendaWeek(data: AgendaData, locale: Locale, today: string, week?: string | string[]) {
  const t = createTranslator(locale);
  const languageTag = dateTimeLocales[locale];
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(languageTag, { ...options, timeZone: "Europe/Paris" });
  const weekday = format({ weekday: "short" });
  const longWeekday = format({ weekday: "long" });
  const numberOfDay = format({ day: "numeric" });
  const dateHeading = format({ weekday: "long", day: "numeric", month: "long" });
  const time = format({ hour: "2-digit", minute: "2-digit" });
  const relativeDay = new Intl.RelativeTimeFormat(languageTag, { numeric: "auto" });
  const number = new Intl.NumberFormat(languageTag);
  const countCaption = (count: number) => t(count === 1 ? "agenda.count.one" : "agenda.count.other");
  const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase(languageTag) + value.slice(1);

  const selected = parseDay(week) ?? calendarDate(data.initialDay);
  const monday = addDays(selected, -((selected.getUTCDay() + 6) % 7));
  const tomorrow = dayKey(addDays(calendarDate(today), 1));
  const datedAppointments = data.appointments.map((item) => ({ item, day: parisDay(new Date(item.startsAt)) }));

  function toCard(appointment: AgendaAppointment) {
    const scheduled = data.reminders.find((item) => item.appointmentId === appointment.id && item.status === "scheduled");
    const location = appointment.location;
    const specialty = appointment.specialty?.trim();
    const locationText = location.kind === "physical" ? location.address : location.label ?? t("agenda.remote");
    const card = {
      id: appointment.id,
      source: appointment.source,
      title: appointment.practitionerName,
      time: time.format(new Date(appointment.startsAt)),
      ...(specialty ? { subtitle: specialty, detail: locationText }
        : location.kind === "physical" ? { detail: locationText } : { subtitle: locationText }),
    };
    if (!scheduled) return card;

    const at = new Date(scheduled.remindAt);
    const day = parisDay(at);
    const label = day === today ? relativeDay.format(0, "day")
      : day === tomorrow ? relativeDay.format(1, "day") : longWeekday.format(at);
    return {
      ...card,
      reminder: {
        label: t("agenda.reminder.label"),
        when: t("agenda.reminder.when").replace("{day}", capitalize(label)).replace("{time}", time.format(at)),
      },
    };
  }

  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    const id = dayKey(date);
    const heading = capitalize(dateHeading.format(date));
    const appointments = datedAppointments.filter(({ day }) => day === id).map(({ item }) => toCard(item));
    const count = appointments.length;
    const countLabel = count ? `${number.format(count)} ${countCaption(count)}` : t("agenda.count.none");
    return {
      group: { id, heading, appointments },
      day: {
        id,
        weekday: capitalize(weekday.format(date)),
        day: numberOfDay.format(date),
        label: `${heading}, ${countLabel}`,
        hasAppointments: count > 0,
        firstAppointmentId: appointments[0]?.id,
      },
    };
  });
  const count = weekDays.reduce((total, { group }) => total + group.appointments.length, 0);

  return {
    selectedDay: dayKey(selected),
    previousWeek: weekLinkDay(addDays(monday, -7)),
    nextWeek: weekLinkDay(addDays(monday, 7)),
    range: format({ day: "numeric", month: "long", year: "numeric" }).formatRange(monday, addDays(monday, 6)),
    total: { value: number.format(count), caption: countCaption(count) },
    days: weekDays.map(({ day }) => day),
    groups: weekDays.filter(({ group }) => group.appointments.length).map(({ group }) => group),
  };
}

export type AgendaWeekDay = ReturnType<typeof agendaWeek>["days"][number];
