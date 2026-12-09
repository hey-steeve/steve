/** Server only. Demo slot math in Europe/Paris. */
import type { DemoWhen } from "../../chat/demo-search-intent.ts";
import { parisDay } from "../agenda/agenda-read.ts";

export type Interval = { startsAt: string; endsAt: string };

const parts = {
  morning: { window: ["09:00:00", "12:00:00"], slot: ["10:00:00", "10:30:00"] },
  afternoon: { window: ["14:00:00", "18:00:00"], slot: ["14:00:00", "14:30:00"] },
} as const;

function dayFor(now: Date, when: DemoWhen): string {
  const [y = 0, m = 1, d = 1] = parisDay(now).split("-").map(Number);
  const today = Date.UTC(y, m - 1, d);
  const ahead = when.day.kind === "tomorrow" ? 1 : ((when.day.weekday - new Date(today).getUTCDay() + 6) % 7) + 1;
  return new Date(today + ahead * 86_400_000).toISOString().slice(0, 10);
}

export function demoSlot(now: Date, when: DemoWhen): { day: string; window: Interval; slot: Interval } {
  const day = dayFor(now, when);
  // longOffset gives "GMT+01:00" or "GMT+02:00" for Paris.
  const zone = new Intl.DateTimeFormat("en", { timeZone: "Europe/Paris", timeZoneName: "longOffset" })
    .formatToParts(new Date(`${day}T12:00:00Z`))
    .find((part) => part.type === "timeZoneName")?.value;
  const offset = zone?.replace("GMT", "") ?? "+01:00";
  const at = ([startsAt, endsAt]: readonly [string, string]): Interval => ({
    startsAt: `${day}T${startsAt}${offset}`,
    endsAt: `${day}T${endsAt}${offset}`,
  });
  const { window, slot } = parts[when.part];
  return { day, window: at(window), slot: at(slot) };
}
