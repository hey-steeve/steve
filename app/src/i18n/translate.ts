import { en } from "./catalogs/en";
import { fr, type CatalogKey } from "./catalogs/fr";
import type { Locale } from "./config";

export const catalogs: Record<Locale, Record<CatalogKey, string>> = { fr, en };

export function createTranslator(locale: Locale): (key: CatalogKey) => string {
  const catalog = catalogs[locale];
  return (key) => catalog[key];
}
