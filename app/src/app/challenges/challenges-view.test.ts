import { findDiagnosticPhrase } from "@steve/shared";
import { expect, it } from "vitest";
import { catalogs, createTranslator, locales } from "../../i18n";
import { challengeDate, challengeFriendsSummary, challengeStartLabel } from "./challenges-view";

it.each([
  ["en", "Already started", "Starts tomorrow", "Starts Monday 30 Nov", "9 November"],
  ["fr", "Déjà commencé", "Commence demain", "Commence le lundi 30 nov.", "9 novembre"],
] as const)("formats challenge start and completion dates in %s", (locale, started, tomorrow, later, completed) => {
  const t = createTranslator(locale);
  expect(challengeStartLabel(locale, t, "2026-11-30", 2)).toBe(started);
  expect(challengeStartLabel(locale, t, "2026-11-30", 1)).toBe(started);
  expect(challengeStartLabel(locale, t, "2026-11-30", 0)).toBe(tomorrow);
  expect(challengeStartLabel(locale, t, "2026-11-30", -2)).toBe(later);
  expect(challengeDate(locale, "2026-11-09", "short")).toBe(completed);
});

it.each([0, 1])("uses singular French completion copy for %i completed challenges", (done) => {
  const t = createTranslator("fr");
  expect(challengeFriendsSummary("fr", t, 0, 0, done)).toBe(`Aucun défi pour le moment · ${done} terminé`);
});

it.each(locales)("keeps challenge copy free of diagnostic phrases in %s", (locale) => {
  for (const [key, value] of Object.entries(catalogs[locale])) {
    if (key.startsWith("challenges.")) expect(findDiagnosticPhrase(value), key).toBeUndefined();
  }
});
