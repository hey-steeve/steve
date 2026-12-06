export const locales = ["fr", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "fr";
export const dateTimeLocales: Record<Locale, string> = { fr: "fr-FR", en: "en-GB" };

export const LOCALE_COOKIE = "steve-locale";

export function isLocale(value: unknown): value is Locale {
  return locales.some((locale) => locale === value);
}

export function resolveLocale(cookieValue: string | undefined): Locale {
  return isLocale(cookieValue) ? cookieValue : defaultLocale;
}

export function localeCookie(locale: Locale): string {
  if (!isLocale(locale)) {
    throw new TypeError("Invalid locale");
  }
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
