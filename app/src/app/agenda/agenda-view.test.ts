import { expect, it } from "vitest";
import type { AgendaData } from "./agenda-data";
import { agendaWeek } from "./agenda-view";

const empty: AgendaData = {
  initialDay: "2026-12-13",
  appointments: [],
  reminders: [],
  calendarSync: { source: "scripted", state: "not-connected" },
};

it("starts on Monday when initialDay is a Sunday", () => {
  const week = agendaWeek(empty, "en", empty.initialDay);
  expect(week.selectedDay).toBe("2026-12-13");
  expect(week.days.map(({ id }) => id)).toEqual([
    "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13",
  ]);
});

it.each([
  ["0000-01-01"],
  ["1899-12-31"],
  ["2101-01-01"],
  ["9999-12-31"],
  ["2026-02-31"],
  ["2026-12-3"],
  ["not-a-date"],
  [["2026-12-07"]],
  [["2026-12-07", "2026-12-14"]],
])("ignores an invalid week query %j and keeps four-digit link years", (query) => {
  const { selectedDay, previousWeek, nextWeek } = agendaWeek(empty, "fr", empty.initialDay, query);
  expect(selectedDay).toBe(empty.initialDay);
  expect(previousWeek).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(nextWeek).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

it.each([
  ["1900-01-01", "1900-01-01", "1900-01-08"],
  ["2100-12-31", "2100-12-20", "2100-12-31"],
])("accepts boundary day %s and keeps both week links in range", (query, previousWeek, nextWeek) => {
  expect(agendaWeek(empty, "fr", empty.initialDay, query)).toMatchObject({
    selectedDay: query, previousWeek, nextWeek,
  });
});

it("formats both years in a week spanning the year boundary", () => {
  const { range, days } = agendaWeek(empty, "en", empty.initialDay, "2027-01-01");
  expect(range).toMatch(/^28 December 2026.*3 January 2027$/);
  expect(days.at(0)?.id).toBe("2026-12-28");
  expect(days.at(-1)?.id).toBe("2027-01-03");
});

it("formats the Paris reminder and appointment times across spring daylight saving", () => {
  const appointment = {
    id: "dst-visit",
    practitionerName: "Dr Synthetic",
    location: { kind: "remote", label: "Lien de consultation" },
    startsAt: "2026-03-29T01:30:00Z",
    endsAt: "2026-03-29T02:00:00Z",
    source: "live",
  } satisfies AgendaData["appointments"][number];
  const week = agendaWeek({
    ...empty,
    initialDay: "2026-03-29",
    appointments: [appointment],
    reminders: [{ appointmentId: appointment.id, status: "scheduled", channel: "sms", remindAt: "2026-03-29T00:30:00Z" }],
  }, "fr", "2026-03-26");
  expect(week.groups).toMatchObject([{
    id: "2026-03-29", heading: "Dimanche 29 mars",
    appointments: [{ time: "03:30", subtitle: "Lien de consultation", reminder: { when: "Dimanche à 01:30" } }],
  }]);
});
