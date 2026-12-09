import type { Locale } from "../i18n";

export type DemoSlot = { readonly startsAt: string; readonly endsAt: string };

export const demoStepDwellMs = 700;

const offsetTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isOffsetTimestamp(value: string): boolean {
  if (!offsetTimestamp.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const hour = Number(value.slice(11, 13));
  const minute = Number(value.slice(14, 16));
  const second = Number(value.slice(17, 19));
  const offsetHour = Number(value.slice(20, 22));
  const offsetMinute = Number(value.slice(23, 25));
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const maxDay = month === 2 && leapYear ? 29 : daysInMonth[month - 1];
  return maxDay !== undefined && day >= 1 && day <= maxDay &&
    hour <= 23 && minute <= 59 && second <= 59 && offsetHour <= 23 && offsetMinute <= 59;
}

export function parseDemoSlot(payload: unknown): DemoSlot | undefined {
  try {
    if (typeof payload !== "object" || payload === null || !("demoSearch" in payload)) return undefined;
    const { demoSearch } = payload;
    if (typeof demoSearch !== "object" || demoSearch === null || !("slot" in demoSearch)) return undefined;
    const { slot } = demoSearch;
    if (typeof slot !== "object" || slot === null || !("startsAt" in slot) || !("endsAt" in slot)) return undefined;

    const { startsAt, endsAt } = slot;
    if (typeof startsAt !== "string" || typeof endsAt !== "string" ||
        !isOffsetTimestamp(startsAt) || !isOffsetTimestamp(endsAt)) return undefined;
    const start = Date.parse(startsAt);
    const end = Date.parse(endsAt);
    return Number.isFinite(start) && Number.isFinite(end) && end > start ? { startsAt, endsAt } : undefined;
  } catch {
    return undefined;
  }
}

export function slotLabel(slot: DemoSlot, locale: Locale): string {
  const language = locale === "en" ? "en-GB" : "fr";
  const timeZone = "Europe/Paris";
  const date = new Intl.DateTimeFormat(language, { timeZone, weekday: "long", day: "numeric", month: "long" });
  const time = new Intl.DateTimeFormat(language, { timeZone, hour: "2-digit", minute: "2-digit" });
  const start = Date.parse(slot.startsAt);
  const end = Date.parse(slot.endsAt);
  return `${date.format(start)} · ${time.format(start)} – ${time.format(end)}`;
}
