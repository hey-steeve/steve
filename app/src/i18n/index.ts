export type { CatalogKey } from "./catalogs/fr";
export { defaultLocale, isLocale, localeCookie, locales, LOCALE_COOKIE, resolveLocale, type Locale } from "./config";
export { LocaleProvider, useLocale, useT } from "./locale-provider";
export { catalogs, createTranslator } from "./translate";
