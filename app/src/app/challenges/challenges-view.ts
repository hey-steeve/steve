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

export function challengeFriendsSummary(locale: Locale, t: (key: CatalogKey) => string, count: number, ongoing: number, done: number): string {
  const challenges = count === 0 ? t("challenges.friends.none")
    : t(count === 1 ? "challenges.friends.count.one" : "challenges.friends.count.other").replace("{count}", String(count));
  const active = t(ongoing === 1 ? "challenges.friends.active.one" : "challenges.friends.active.other").replace("{count}", String(ongoing));
  const completed = t(new Intl.PluralRules(locale).select(done) === "one"
    ? "challenges.friends.completed.one" : "challenges.friends.completed.other").replace("{count}", String(done));
  return (ongoing === 0 ? [challenges, completed] : [challenges, active, completed]).join(" · ");
}

export function openingLines(
  locale: Locale, t: (key: CatalogKey) => string, challenge: { title: string; days: number; friend?: string },
  multiplier: number | null,
): readonly { id: string; from: "steve" | "me"; text: string }[] {
  const { title, days, friend } = challenge;
  const intro = friend === undefined
    ? t("challenges.join.chat.duration").replace(/\{title\}|\{days\}/g, (key) => key === "{title}" ? title : challengeDaysLabel(t, days))
    : t("challenges.join.chat.friend").replace(/\{title\}|\{friend\}/g, (key) => key === "{title}" ? title : friend);
  const bonus = multiplier === null ? t("challenges.join.chat.free")
    : t("challenges.join.chat.member").replace("{multiplier}", new Intl.NumberFormat(locale).format(multiplier));
  return [{ id: "intro", from: "steve", text: intro }, { id: "bonus", from: "steve", text: bonus }];
}

export function choiceLabel(t: (key: CatalogKey) => string, choice: "friend" | "team" | "solo", friend: string): string {
  return t(`challenges.join.choice.${choice}`).replace("{friend}", () => friend);
}
