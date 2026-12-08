import type { CatalogKey } from "../../i18n";
import { dateTimeLocales, type Locale } from "../../i18n/config";

export function challengeDate(locale: Locale, isoDate: string, style: "start" | "short"): string {
  return new Intl.DateTimeFormat(dateTimeLocales[locale], {
    day: "numeric",
    month: style === "start" ? "short" : "long",
    weekday: style === "start" ? "long" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T12:00:00Z`));
}

export function challengeStartLabel(locale: Locale, t: (key: CatalogKey) => string, startsOn: string, day: number): string {
  if (day >= 1) return t("challenges.start.started");
  if (day === 0) return t("challenges.start.tomorrow");
  return t("challenges.start.date").replace("{date}", challengeDate(locale, startsOn, "start"));
}

export function challengeDaysLabel(t: (key: CatalogKey) => string, days: number): string {
  return t(days === 1 ? "challenges.days.one" : "challenges.days.other").replace("{days}", String(days));
}

export function challengeTeamsLabel(t: (key: CatalogKey) => string, teams: number): string {
  return t(teams === 1 ? "challenges.partners.teams.one" : "challenges.partners.teams.other").replace("{teams}", String(teams));
}
