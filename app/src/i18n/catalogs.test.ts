import { findDiagnosticPhrase } from "@steve/shared";
import { describe, expect, it } from "vitest";
import { en } from "./catalogs/en";
import { fr, type CatalogKey } from "./catalogs/fr";
import { locales } from "./config";
import { createTranslator } from "./translate";

const expectedCatalogs = { fr, en };
const entries = Object.entries(expectedCatalogs).flatMap(([locale, catalog]) =>
  Object.entries(catalog).map(([key, value]) => ({ locale, key, value })),
);
const sharedCopyKeys = new Set(["app.name", "app.title", "nav.steve", "nav.documents", "locale.fr", "locale.en"]);
const pinnedPhrases = ["Call 15", "Call 3114", "[Simulated reply]", "You always speak English"];
// Use the same wording list as the booking and health gallery test.
const judgementWords = new Set([
  "normal", "normale", "normales", "normals", "normaux",
  "anormal", "anormale", "anormales", "anormals", "anormaux",
  "abnormal", "abnormale", "abnormales", "abnormals", "abnormaux",
  "carence", "carences", "maladie", "maladies", "disease", "diseases", "risque", "risques", "risk", "risks",
  "traitement", "traitements", "treatment", "treatments",
  "good", "bad", "bon", "bons", "bonne", "bonnes", "mauvais", "mauvaise", "mauvaises",
]);
const judgementPrefixes = ["diagnos", "deficien", "déficien"];

function findJudgementWording(copy: string, segmenter: Intl.Segmenter) {
  const words = [...segmenter.segment(copy.toLowerCase().replaceAll("’", " ").replaceAll("'", " "))]
    .filter(({ isWordLike }) => isWordLike)
    .map(({ segment }) => segment);
  return words.find((word, index) => {
    const next = words[index + 1] ?? "";
    return judgementWords.has(word) || judgementPrefixes.some((prefix) => word.startsWith(prefix))
      || (word === "too" && (next === "high" || next === "low"))
      || (word === "trop" && (next === "high" || next === "low" || next.startsWith("haut") || next.startsWith("bas")));
  });
}

describe("locale catalogs", () => {
  it("has identical keys in French and English", () => {
    const missingFromEnglish = Object.keys(fr).filter((key) => !Object.hasOwn(en, key));
    const extraInEnglish = Object.keys(en).filter((key) => !Object.hasOwn(fr, key));

    expect({ missingFromEnglish, extraInEnglish }).toEqual({
      missingFromEnglish: [],
      extraInEnglish: [],
    });
  });

  it.each(entries)("has nonempty copy for $locale $key", ({ value }) => {
    expect(value.trim()).not.toBe("");
  });

  it("translates English values apart from the shared copy allow-list", () => {
    const missing = [...sharedCopyKeys].filter((key) => !Object.hasOwn(fr, key) || !Object.hasOwn(en, key));
    expect(missing, "Shared copy keys must exist in both catalogs").toEqual([]);

    const englishByKey = new Map(Object.entries(en));
    const untranslated = Object.entries(fr)
      .filter(([key, value]) => !sharedCopyKeys.has(key) && value === englishByKey.get(key))
      .map(([key]) => key);
    expect(untranslated, "English keys with copied French values").toEqual([]);
  });

  it.each(entries)(
    "keeps emergency labels, the canned reply, and the voice prompt as English constants outside the catalogs until #289 ($locale $key)",
    ({ key, value }) => {
      expect(key).not.toMatch(/^(?:emergency|safety)/i);
      expect(value).not.toMatch(/\b(?:15|3114|112)\b/);
      expect(value).not.toMatch(/\b(?:urgence|urgent|emergency|samu|sos|appel|call)\b/i);
      for (const phrase of pinnedPhrases) {
        expect(value).not.toContain(phrase);
      }
    },
  );

  it.each(locales)("keeps device trend copy neutral before and after substitution in %s", (locale) => {
    const healthEntries = Object.entries(expectedCatalogs[locale])
      .filter(([key]) => key.startsWith("health.") || key.startsWith("home.health."));
    expect(healthEntries.length).toBeGreaterThan(0);
    const segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    for (const [key, value] of healthEntries) {
      const rendered = value
        .replace("{latest}", locale === "fr" ? "74,2" : "74.2")
        .replace("{first}", "73")
        .replace("{date}", locale === "fr" ? "2 déc." : "2 Dec");
      for (const copy of [value, rendered]) {
        expect(findDiagnosticPhrase(copy), `${key} (${copy})`).toBeUndefined();
        expect(findJudgementWording(copy, segmenter), `${key} (${copy})`).toBeUndefined();
      }
    }
  });

  it.each(locales)("keeps Rewards, Friends, and Create copy free of diagnostic phrases in %s", (locale) => {
    for (const scope of [/^challenges\.(?:berries|wallet|rewards|alanApp)\./, /^challenges\.friends\./, /^challenges\.create\./]) {
      const copy = Object.entries(expectedCatalogs[locale]).filter(([key]) => scope.test(key));
      expect(copy.length).toBeGreaterThan(0);
      for (const [key, value] of copy) {
        expect(findDiagnosticPhrase(value), key).toBeUndefined();
      }
    }
  });

  it.each(locales)("translates every catalog key into %s", (locale) => {
    const keys = Object.keys(fr).filter((key): key is CatalogKey => Object.hasOwn(fr, key));
    const t = createTranslator(locale);
    for (const key of keys) {
      expect(t(key), key).toBe(expectedCatalogs[locale][key]);
    }
  });
});
