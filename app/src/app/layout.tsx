import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { designTokens } from "@steve/shared";
import { LocaleProvider } from "../i18n";
import { getLocale, getT } from "../i18n/server";
import { ThemeStyle } from "../ui/templates/theme-style";
import "../ui/base.css";

const alanSans = localFont({
  src: "../fonts/AlanSans-Variable.woff2",
  display: "swap",
  weight: "100 900",
  variable: "--font-alan-sans",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: t("app.title"),
    icons: {
      icon: [
        { url: "/app-icons/favicon-16.png", sizes: "16x16", type: "image/png" },
        { url: "/app-icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      ],
      apple: [{ url: "/app-icons/apple-touch-icon.png", sizes: "180x180" }],
    },
    manifest: "/icons/site.webmanifest",
    openGraph: {
      images: [{ url: "/icons/og-image-page.png", width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      images: ["/icons/og-image-page.png"],
    },
  };
}

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: designTokens.color.page,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={alanSans.variable}>
      <body>
        <ThemeStyle />
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}
