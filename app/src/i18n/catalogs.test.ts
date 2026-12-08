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
const sharedCopyKeys = new Set(["app.name", "nav.steve", "nav.documents", "locale.fr", "locale.en"]);
const pinnedPhrases = ["Call 15", "Call 3114", "[Simulated reply]", "You always speak English"];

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

  it("keeps device trend copy free of diagnostic phrases in both locales", () => {
    const healthEntries = entries.filter(({ key }) => key.startsWith("health.") || key.startsWith("home.health."));
    expect(healthEntries.length).toBeGreaterThan(0);
    for (const { locale, key, value } of healthEntries) {
      expect(findDiagnosticPhrase(value), `${locale} ${key}`).toBeUndefined();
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
