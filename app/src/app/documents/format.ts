import type { CatalogKey, Locale } from "../../i18n";

const timeZone = "Europe/Paris";

export function documentDate(locale: Locale, iso: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(iso));
}

export function documentSize(locale: Locale, t: (key: CatalogKey) => string, bytes: number): string {
  const size = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1024);
  return t("documents.size").replace("{size}", size);
}

export function documentDateTime(locale: Locale, iso: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));
}
