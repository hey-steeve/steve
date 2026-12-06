// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createTranslator, LocaleProvider, type Locale } from "../i18n";
import { baseSearchEntries } from "../search/search";
import Page from "./page.js";

const server = vi.hoisted((): { locale: Locale } => ({ locale: "fr" }));
vi.mock("server-only", () => ({}));
vi.mock("../i18n/server", () => ({
  getLocale: async () => server.locale,
  getT: async () => createTranslator(server.locale),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

afterEach(cleanup);

it.each([
  ["fr", /^Bonjour Peter/, "Accueil"],
  ["en", /^Hello Peter/, "Home"],
] as const)("renders Home in %s with the nav active and a link to the conversation", async (locale, greeting, active) => {
  server.locale = locale;
  render(createElement(LocaleProvider, { locale, children: await Page() }));
  const home = within(screen.getByRole("main"));
  expect(home.getByRole("heading", { level: 1, name: greeting })).toBeDefined();
  const nav = within(home.getByRole("navigation"));
  expect(nav.getByRole("link", { name: active, current: "page" }).getAttribute("href")).toBe("/");
  expect(nav.getByRole("link", { name: "Steve" }).getAttribute("href")).toBe("/chat?from=home");
  expect(home.queryByRole("textbox")).toBeNull();
});

it("links the Home search result to the root page", () => {
  expect(baseSearchEntries().find(({ title }) => title === "Home")?.href).toBe("/");
});
