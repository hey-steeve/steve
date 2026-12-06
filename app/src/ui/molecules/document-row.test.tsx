// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider, type Locale } from "../../i18n";
import { DocumentRow, type DocumentRowProps } from "./index";

afterEach(cleanup);

const pdf = { id: "document", title: "Visit report", date: "Nov 12, 2026", source: "live" } as const;
const summary = { id: "summary", label: "Summary", text: "Synthetic consultation notes", source: "scripted" } as const;
const renderRow = (props: DocumentRowProps, locale: Locale = "en") =>
  render(<LocaleProvider locale={locale}><DocumentRow {...props} /></LocaleProvider>);

it.each([["fr", "Démo"], ["en", "Demo"]] as const)("puts the %s tag inside the summary alongside the live PDF item", (locale, label) => {
  renderRow({ document: pdf, summary }, locale);
  const article = screen.getByRole("article");
  const heading = screen.getByRole("heading", { name: pdf.title, level: 3 });
  const documentItem = heading.closest('[data-item-id="document"]');
  const summaryItem = screen.getByText(summary.text).closest('[data-item-id="summary"]');
  expect(documentItem?.parentElement).toBe(article);
  expect(summaryItem?.parentElement).toBe(article);
  expect(documentItem?.contains(screen.getByText(pdf.date))).toBe(true);
  expect(summaryItem?.contains(screen.getByText(summary.label))).toBe(true);
  expect(documentItem?.querySelector("[data-demo-tag]")).toBeNull();
  expect(summaryItem?.querySelector("[data-demo-tag]")?.textContent).toBe(label);
  expect(article.querySelectorAll("[data-demo-tag]")).toHaveLength(1);
});

it("leaves a live summary untagged", () => {
  const { container } = renderRow({ document: pdf, summary: { ...summary, source: "live" } });
  expect(screen.getByText(summary.text)).toBeDefined();
  expect(container.querySelector("[data-demo-tag]")).toBeNull();
});

it("tags a scripted document inside its item container", () => {
  renderRow({ document: { ...pdf, source: "scripted" } });
  expect(screen.getByRole("heading").closest('[data-item-id="document"]')?.querySelector("[data-demo-tag]")?.textContent).toBe("Demo");
});

it("omits a blank summary and blank document text", () => {
  renderRow({ document: { ...pdf, title: "  ", date: "\t" }, summary: { ...summary, text: " \n " } });
  const article = screen.getByRole("article");
  expect(screen.queryByRole("heading")).toBeNull();
  expect(article.textContent?.trim()).toBe("");
  expect(article.querySelector('[data-item-id="summary"]')).toBeNull();
});

it("keeps a nonblank summary when its label is blank", () => {
  renderRow({ document: pdf, summary: { ...summary, label: " " } });
  expect(screen.getByText(summary.text).previousElementSibling).toBeNull();
});

it("uses the supplied heading level and opens with the named button", () => {
  const onOpen = vi.fn();
  renderRow({ document: { ...pdf, onOpen }, openLabel: " Open the report ", headingLevel: 4 });
  expect(screen.getByRole("heading", { name: pdf.title, level: 4 })).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Open the report" }));
  expect(onOpen).toHaveBeenCalledOnce();
});

it("does not show an open button without a handler", () => {
  renderRow({ document: pdf, openLabel: "Open the report" });
  expect(screen.queryByRole("button")).toBeNull();
});

it("does not show an unnamed open button for a blank label", () => {
  renderRow({ document: { ...pdf, onOpen: vi.fn() }, openLabel: "\t " });
  expect(screen.queryByRole("button")).toBeNull();
});
