"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { CatalogKey } from "./catalogs/fr";
import { defaultLocale, type Locale } from "./config";
import { createTranslator } from "./translate";

const LocaleContext = createContext<Locale>(defaultLocale);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useT(): (key: CatalogKey) => string {
  return createTranslator(useLocale());
}
