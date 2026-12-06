// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { catalogs, LocaleProvider, locales, type Locale } from "../../i18n";
import { expectDemoTags } from "../../server/view-models/testing";
import { ActionLogTimeline, TrendChart, type ActionLogTimelineItem } from "./index";

afterEach(cleanup);

const blank = " \t\n ";
const bookings = [
  { id: "third", source: "live", title: "Appointment booked", when: "Dec 5", actor: "Steve", detail: "Tuesday at 9 AM",
    outcome: { status: "success", label: "Completed" } },
  { id: "first", source: "live", title: "Booking incomplete", when: "Dec 2", outcome: { status: "failure", label: "Failed" } },
  { id: "second", source: "scripted", title: "Request sent", when: "Dec 4" },
] as const satisfies readonly ActionLogTimelineItem[];
const points = [
  { id: "oct", value: 40, label: "Oct 3" }, { id: "nov", value: 38, label: "Nov 4" }, { id: "dec", value: 44, label: "Dec 5" },
] as const;
const report = { id: "lab", title: "Laboratory report" };
const chart = {
  id: "live-readings", source: "live", title: "Marker A", chartLabel: "Marker A readings",
  sourcesLabel: "Sources", sources: [report], points, unit: "units",
} as const satisfies ComponentProps<typeof TrendChart>;

function renderLocalized(element: ReactNode, locale: Locale = "en") {
  return render(element, { wrapper: ({ children }) => <LocaleProvider locale={locale}>{children}</LocaleProvider> });
}

describe("ActionLogTimeline", () => {
  it("keeps named list items in caller order and shows the outcome text", () => {
    renderLocalized(<ActionLogTimeline items={bookings} label="  Booking history  " />);

    const list = screen.getByRole("list", { name: "Booking history" });
    expect(list.tagName).toBe("OL");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toEqual(Array.from(list.children));
    expect(rows.map((row) => [row.tagName, row.dataset["itemId"]])).toEqual(
      bookings.map((item) => ["LI", item.id]),
    );
    const timeline = within(list);
    for (const [index, item] of bookings.entries()) {
      expect(timeline.getByText(item.title).closest("li")).toBe(rows[index]);
      expect(timeline.getByText(item.when).closest("li")).toBe(rows[index]);
    }
    for (const text of ["Steve", "Tuesday at 9 AM", "Completed"]) {
      expect(timeline.getByText(text).closest("li")).toBe(rows[0]);
    }
    expect(timeline.getByText("Failed").closest("li")).toBe(rows[1]);
  });

  it("omits blank optional text and trims the action title", () => {
    renderLocalized(<ActionLogTimeline label={blank} items={[{
      ...bookings[0], title: "  Appointment booked  ", when: blank, actor: blank, detail: blank,
      outcome: { status: "failure", label: blank },
    }]} />);
    expect(screen.getByRole("list").hasAttribute("aria-label")).toBe(false);
    expect(screen.getByRole("listitem").textContent).toBe("Appointment booked");
  });

  it("uses an empty state in place of the list and omits a blank description", () => {
    const { container, rerender } = renderLocalized(
      <ActionLogTimeline items={[]} label="Bookings" empty={{ title: "No bookings", description: "Your bookings appear here." }} />,
    );
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByRole("heading", { name: "No bookings" })).toBeDefined();
    expect(screen.getByText("Your bookings appear here.")).toBeDefined();

    rerender(<ActionLogTimeline items={[]} label="Bookings" empty={{ title: "No bookings", description: blank }} />);
    expect(container.textContent).toBe("No bookings");
  });

  it("renders nothing for empty items without empty-state copy", () => {
    const { container } = renderLocalized(<ActionLogTimeline items={[]} label="Bookings" />);
    expect(container.firstChild).toBeNull();
  });
});

describe("TrendChart", () => {
  it("names the heading and graphic and lists every reading in input order", () => {
    renderLocalized(<TrendChart {...chart} headingLevel={4} latest={{ value: "44", when: "Dec 5, 2026" }}
      directionLabel="Latest value higher than the first" referenceLabel="Range on the report: 35 to 48 units." />);
    const insight = within(screen.getByRole("article"));
    expect(insight.getByRole("heading", { level: 4, name: "Marker A" })).toBeDefined();
    const graphic = insight.getByRole("img", { name: chart.chartLabel });
    expect(graphic.getAttribute("aria-label")).toBe(chart.chartLabel);
    expect(graphic.querySelector("title")?.textContent).toBe(chart.chartLabel);
    const readings = insight.getByRole("list", { name: "" });
    expect(within(readings).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Oct 3: 40 units", "Nov 4: 38 units", "Dec 5: 44 units",
    ]);
    for (const text of ["44 units", "Dec 5, 2026", "Latest value higher than the first"]) {
      expect(insight.getByText(text)).toBeDefined();
    }
    expect(insight.getByText("Range on the report: 35 to 48 units.").closest("blockquote")).toBeTruthy();
  });

  it("shows each usable source and makes only HTTP and HTTPS sources links", () => {
    renderLocalized(<TrendChart {...chart} sources={[
      report,
      { id: "guide", title: " Reading a lab report ", publisher: " Example Library ", href: " https://example.test/guide " },
      { id: "catalog", title: "Test catalog", href: "http://example.test/tests" },
      { id: "script", title: "Script source", href: "javascript:void(0)" },
      { id: "data", title: "Data source", href: "data:text/plain,report" },
      { id: "relative", title: "Relative source", href: "//example.test/report" },
      { id: "invalid", title: "Incomplete URL", href: "https://" },
      { id: "blank", title: blank, href: "https://example.test/untitled" },
    ]} />);

    const sources = within(screen.getByRole("list", { name: "Sources" }));
    const rows = sources.getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Laboratory report", "Reading a lab reportExample Library", "Test catalog", "Script source",
      "Data source", "Relative source", "Incomplete URL",
    ]);
    expect(sources.getByText("Example Library")).toBeDefined();
    const https = sources.getByRole("link", { name: "Reading a lab report" });
    const http = sources.getByRole("link", { name: "Test catalog" });
    expect(sources.getAllByRole("link")).toEqual([https, http]);
    expect(screen.getByRole("list", { name: "Sources" }).querySelectorAll("a")).toHaveLength(2);
    expect([https, http].map((link) => link.getAttribute("href"))).toEqual([
      "https://example.test/guide", "http://example.test/tests",
    ]);
    for (const link of [https, http]) {
      expect(link.getAttribute("rel")?.split(/\s+/)).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
      expect(link.getAttribute("target")).toBe("_blank");
    }
  });

  it("renders nothing when every source title is blank", () => {
    const { container } = renderLocalized(<TrendChart {...chart} sources={[{ id: "blank", title: blank }]} />);
    expect(container.firstChild).toBeNull();
  });

  it("also renders nothing when runtime input has no sources", () => {
    // @ts-expect-error The public source tuple requires at least one entry.
    const { container } = renderLocalized(<TrendChart {...chart} sources={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("treats blank text as absent and renders readings without a latest value", () => {
    const props = { ...chart, title: blank, unit: "" };
    const { rerender } = renderLocalized(<TrendChart {...props} />);
    const article = screen.getByRole("article");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("Oct 3: 40").textContent).toBe("Oct 3: 40");
    const absent = article.innerHTML;

    rerender(<TrendChart {...props} unit={blank} latest={{ value: blank, when: blank }} directionLabel={blank}
      referenceLabel={blank} sources={[{ ...report, publisher: blank, href: blank }]} />);
    expect(article.innerHTML).toBe(absent);
  });

  it("centers a single reading on both axes with no line", () => {
    renderLocalized(<TrendChart {...chart} points={[points[0]]} />);
    const graphic = screen.getByRole("img", { name: chart.chartLabel });
    const dots = graphic.querySelectorAll("circle");
    expect(dots).toHaveLength(1);
    const center = graphic.getAttribute("viewBox")?.split(" ").slice(2).map((dimension) => Number(dimension) / 2);
    expect([Number(dots[0]?.getAttribute("cx")), Number(dots[0]?.getAttribute("cy"))]).toEqual(center);
    expect(graphic.querySelector("polyline")).toBeNull();
    expect(graphic.outerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("connects a flat series with a finite horizontal line", () => {
    renderLocalized(<TrendChart {...chart} points={points.map((point) => ({ ...point, value: 40 }))} />);
    const graphic = screen.getByRole("img", { name: chart.chartLabel });
    const dots = Array.from(graphic.querySelectorAll("circle"));
    expect(dots).toHaveLength(points.length);
    expect(new Set(dots.map((dot) => dot.getAttribute("cy"))).size).toBe(1);
    expect(new Set(dots.map((dot) => dot.getAttribute("cx"))).size).toBe(points.length);
    expect(graphic.querySelector("polyline")?.getAttribute("points")?.split(" ")).toHaveLength(points.length);
    expect(graphic.outerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("drops non-finite readings and scales the remaining numeric extremes", () => {
    renderLocalized(<TrendChart {...chart} points={[
      { id: "nan", value: NaN, label: "Missing" }, { id: "infinite", value: Infinity, label: "Unbounded" },
      { ...points[0], value: -Number.MAX_VALUE }, { ...points[1], value: Number.MAX_VALUE },
    ]} />);
    const graphic = screen.getByRole("img", { name: chart.chartLabel });
    const dots = Array.from(graphic.querySelectorAll("circle"));
    expect(dots).toHaveLength(2);
    expect(Number(dots[0]?.getAttribute("cy"))).toBeGreaterThan(Number(dots[1]?.getAttribute("cy")));
    expect(graphic.outerHTML).not.toMatch(/NaN|Infinity/);
    const readings = within(screen.getByRole("list", { name: "" })).getAllByRole("listitem");
    expect(readings.map((row) => row.textContent)).toEqual([
      `Oct 3: ${-Number.MAX_VALUE} units`, `Nov 4: ${Number.MAX_VALUE} units`,
    ]);
  });
});

it.each(locales)("tags only scripted bookings and insights in %s", (locale) => {
  const entries = [bookings[0], bookings[2]];
  const scripted = { ...chart, id: "scripted-readings", source: "scripted" } as const;
  const { container } = renderLocalized(<>
    <ActionLogTimeline items={entries} label="Bookings" />
    <TrendChart {...chart} />
    <TrendChart {...scripted} />
  </>, locale);

  expectDemoTags(container, [...entries, chart, scripted], locale);
  const label = catalogs[locale]["demo.tag"];
  const rows = within(screen.getByRole("list", { name: "Bookings" })).getAllByRole("listitem");
  const articles = screen.getAllByRole("article");
  expect(articles.map((article) => article.parentElement)).toEqual([container, container]);
  expect(container.querySelectorAll("[data-item-id]")).toHaveLength(4);
  expect(container.querySelector("[style]")).toBeNull();
  const tags = screen.getAllByText(label);
  expect(tags.map((tag) => tag.closest("[data-item-id]"))).toEqual([rows[1], articles[1]]);
  const headings = screen.getAllByRole("heading", { name: chart.title });
  expect(tags[1]?.parentElement).toBe(headings[1]?.parentElement);
});

const bannedWording = [
  /\b(?:diagnos\p{L}*|(?:a|ab)?normal(?:e?s?|aux)|trop\s+(?:haut\p{L}*|bas\p{L}*|high|low)|too\s+(?:high|low))\b/iu,
  /\b(?:carences?|d[ée]ficien\p{L}*|maladies?|diseases?|risques?|risks?|traitements?|treatments?)\b/iu,
  /\b(?:good|bad|bon(?:s|nes?)?|mauvais(?:es?)?)\b/iu,
];
const usesBannedWording = (text: string) => bannedWording.some((pattern) => pattern.test(text));

it.each(locales)("keeps booking and health gallery wording neutral in %s", (locale) => {
  for (const area of ["booking", "health"]) {
    const copy = Object.entries(catalogs[locale]).filter(([key]) => key.startsWith(`gallery.${area}.`));
    expect(copy.length).toBeGreaterThan(0);
    expect(copy.filter(([, value]) => usesBannedWording(value))).toEqual([]);
  }
});

it.each([
  "diagnosis", "normal", "anormale", "abnormal", "trop haut", "trop bas", "too high", "too low", "carence",
  "deficiency", "maladie", "disease", "risque", "risk", "traitement", "treatment", "good", "bad", "bon", "mauvais",
])("flags banned wording in %s", (sample) => {
  expect(usesBannedWording(`The wording includes ${sample}.`)).toBe(true);
});
