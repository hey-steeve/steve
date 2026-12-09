// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTranslator, LocaleProvider, type Locale } from "../../i18n";
import { locales, dateTimeLocales } from "../../i18n/config";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import { readHealthView, type HealthView } from "../../server/health/health-read.ts";
import HealthPage, { dynamic } from "./page";

const preference = vi.hoisted((): { locale: Locale } => ({ locale: "fr" }));
vi.mock("../../i18n/server", () => ({
  getLocale: async () => preference.locale,
  getT: async () => createTranslator(preference.locale),
}));
vi.mock("../../server/demo/demo-runtime.ts", () => ({
  getDemoRuntime: vi.fn(() => ({})),
}));
vi.mock("../../server/health/health-read.ts", () => ({ readHealthView: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

async function mount(locale: Locale) {
  preference.locale = locale;
  render(<LocaleProvider locale={locale}>{await HealthPage()}</LocaleProvider>);
  return createTranslator(locale);
}

const measures = [
  { id: "weight", unit: "kg", first: 73, latest: 76.4, direction: "higher", day: 1 },
  { id: "steps", unit: "count", first: 14000, latest: 10000, direction: "lower", day: 2 },
  { id: "energy", unit: "kcal", first: 500, latest: 650, direction: "higher", day: 2 },
] as const;

const data: HealthView = {
  status: "ok",
  export: { source: "scripted", publisher: "Steve Demo" },
  items: measures.map(({ id, unit, first, latest, day }) => ({
    id, source: "scripted", points: [
      { start: new Date("2026-10-21T23:30:00Z"), value: first, unit },
      { start: new Date(`2026-12-0${day}T00:00:00Z`), value: latest, unit },
    ],
  })),
};

beforeEach(() => {
  vi.stubEnv("STEVE_DEMO_MODE", "0");
  vi.mocked(getDemoRuntime).mockReset();
  vi.mocked(readHealthView).mockReset().mockResolvedValue(data);
});

it("renders dynamically on request", () => {
  expect(dynamic).toBe("force-dynamic");
});

it.each(locales)("links to the lab proposal using nav.steve in demo mode (%s)", async (locale) => {
  vi.stubEnv("STEVE_DEMO_MODE", "1");
  const t = await mount(locale);
  expect(screen.getByRole("link", { name: t("nav.steve") }).getAttribute("href")).toBe("/chat?from=lab");
});

it.each([
  ["fr", "Santé", "Retour", "22 oct.", { 1: "1 déc.", 2: "2 déc." }],
  ["en", "Health", "Back", "22 Oct", { 1: "1 Dec", 2: "2 Dec" }],
] as const)("renders the three sourced device charts in %s", async (locale, title, back, firstDay, latestDays) => {
  const t = await mount(locale);
  expect(screen.getByRole("heading", { level: 1, name: title })).toBeDefined();
  expect(screen.getByRole("link", { name: back }).getAttribute("href")).toBe("/");
  const section = within(screen.getByRole("region", { name: t("health.device.title") }));
  const caption = section.getByText(t("health.export.caption")).closest("p");
  expect(caption?.querySelector("[data-demo-tag]")?.textContent).toBe(t("demo.tag"));
  expect(section.getAllByRole("article")).toHaveLength(3);

  const number = new Intl.NumberFormat(dateTimeLocales[locale]);
  for (const measure of measures) {
    const heading = section.getByRole("heading", { level: 3, name: t(`health.measure.${measure.id}`) });
    const card = heading.closest("article");
    if (!card) throw new Error("Expected a device chart card");
    const chart = within(card);
    expect(chart.getByRole("img", { name: t(`health.chart.${measure.id}`) }).querySelectorAll("circle")).toHaveLength(2);
    expect(card.querySelector("[data-demo-tag]")?.textContent).toBe(t("demo.tag"));
    const day = latestDays[measure.day];
    expect(chart.getByText(t("health.latest").replace("{date}", day))).toBeDefined();
    const unit = measure.id === "steps" ? t("health.unit.steps") : measure.unit;
    const latest = number.format(measure.latest);
    expect(card.querySelector(".ui-trend-chart__latest .ui-text--label")?.textContent).toBe(`${latest} ${unit}`);
    const direction = t(`health.direction.${measure.direction}`).replace("{latest}", latest).replace("{first}", number.format(measure.first));
    expect(card.textContent).toContain(direction);
    const readings = within(chart.getByRole("list", { name: "" })).getAllByRole("listitem");
    expect(readings[0]?.textContent).toContain(firstDay);
    expect(readings.at(-1)?.textContent).toContain(day);

    const sources = within(chart.getByRole("list", { name: t("health.sources") }));
    const source = within(sources.getByRole("listitem"));
    expect(source.getByText(t("health.source.export"))).toBeDefined();
    expect(source.getByText("Steve Demo")).toBeDefined();
    expect(sources.queryByRole("link")).toBeNull();
  }
});

it("reports equal endpoints even when the middle value differs", async () => {
  vi.mocked(readHealthView).mockResolvedValueOnce({
    ...data,
    items: [{ id: "weight", source: "scripted", points: [
      { start: new Date("2026-11-28T00:00:00Z"), value: 73, unit: "kg" },
      { start: new Date("2026-11-30T00:00:00Z"), value: 74, unit: "kg" },
      { start: new Date("2026-12-02T00:00:00Z"), value: 73, unit: "kg" },
    ] }],
  });
  await mount("en");
  expect(screen.getByText("Latest value equal to the first (73 vs 73)")).toBeDefined();
});

it("shows a single reading without comparing it to itself", async () => {
  vi.mocked(readHealthView).mockResolvedValueOnce({
    ...data,
    items: [{ id: "weight", source: "scripted", points: [
      { start: new Date("2026-12-02T00:00:00Z"), value: 73, unit: "kg" },
    ] }],
  });
  const t = await mount("en");
  const chart = within(screen.getByRole("article"));
  expect(chart.getByRole("img", { name: t("health.chart.weight") }).querySelectorAll("circle")).toHaveLength(1);
  expect(chart.getByText("73 kg")).toBeDefined();
  for (const direction of ["higher", "lower", "equal"] as const) {
    const comparison = t(`health.direction.${direction}`).replace("{latest}", "73").replace("{first}", "73");
    expect(chart.queryByText(comparison)).toBeNull();
  }
});

it.each(locales)("includes only the device section and no lab or insight content in %s", async (locale) => {
  const t = await mount(locale);
  expect(screen.getAllByRole("heading").map(({ textContent }) => textContent)).toEqual([
    t("health.title"), t("health.device.title"), ...measures.map(({ id }) => t(`health.measure.${id}`)),
  ]);
  expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual([t("health.device.title")]);
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/"]);
  const main = screen.getByRole("main");
  expect(main.querySelector("blockquote")).toBeNull();
  const copy = main.textContent?.toLowerCase();
  for (const phrase of ["medlineplus", "laboratory", "laboratoire", "insights"]) expect(copy).not.toContain(phrase);
});

const failedRead = new Error("Synthetic health view failure");
const unavailableViews = [
  { reason: "empty response", status: "empty", arrange: () => vi.mocked(readHealthView).mockResolvedValueOnce({ status: "empty" }) },
  { reason: "error response", status: "error", arrange: () => vi.mocked(readHealthView).mockResolvedValueOnce({ status: "error" }) },
  { reason: "runtime throw", status: "error", arrange: () => vi.mocked(getDemoRuntime).mockImplementationOnce(() => { throw failedRead; }) },
  { reason: "read rejection", status: "error", arrange: () => vi.mocked(readHealthView).mockRejectedValueOnce(failedRead) },
] as const;

it.each(locales.flatMap((locale) => unavailableViews.map((view) => ({ locale, ...view }))))(
  "shows the $locale $status state inside device trends after $reason",
  async ({ locale, status, arrange }) => {
    arrange();
    const t = await mount(locale);
    const section = within(screen.getByRole("region", { name: t("health.device.title") }));
    expect(section.getByRole("heading", { level: 3, name: t(`health.${status}.title`) })).toBeDefined();
    expect(section.queryByRole("article")).toBeNull();
    expect(screen.getByRole("link", { name: t("common.back") }).getAttribute("href")).toBe("/");
  },
);
