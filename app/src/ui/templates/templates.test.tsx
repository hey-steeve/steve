// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { PillNav } from "../organisms";
import { themeCss } from "../tokens";
import { DetailTemplate, FlowTemplate, TabTemplate, ThemeStyle } from "./index";

afterEach(cleanup);

it("renders the root theme stylesheet with the original markup", () => {
  expect(renderToStaticMarkup(<ThemeStyle />)).toBe(`<style>:root{${themeCss()}}</style>`);
});

const blank = " \t\n ";
const items = [
  { id: "home", href: "#home", icon: "home" },
  { id: "agenda", href: "#agenda", icon: "calendar" },
  { id: "documents", href: "#documents", icon: "folder" },
  { id: "challenges", href: "#challenges", icon: "trophy" },
] as const;
const step = { current: 2, total: 4, label: "Step 2 of 4" };

describe("TabTemplate", () => {
  it("fills the page viewport with a flexible sheet row beneath the hero", () => {
    const moduleUrl = import.meta.url;
    const css = readFileSync(new URL("./templates.css", moduleUrl), "utf8");
    const rules = new Map<string, Set<string>>();
    for (const [, selectors = "", body = ""] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const declarations = new Set(body.split(";").map((declaration) => declaration.trim().replace(/:\s*/, ": ")));
      for (const selector of selectors.split(",")) rules.set(selector.trim(), declarations);
    }

    const expected = {
      "main:has(> .ui-tab-template)": [
        "display: grid", "min-block-size: 100vh", "min-block-size: 100dvh",
        "padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left)",
      ],
      ".ui-tab-screen": ["grid-template-rows: auto 1fr"],
      "main > .ui-tab-template": ["grid-template-rows: auto 1fr auto"],
      "main > .ui-tab-template > .ui-sheet": ["grid-row: 2"],
      "main > .ui-tab-template > .ui-tab-template__nav": ["grid-row: 3"],
      "main:not(.ui-tab-screen) > .ui-tab-template > .ui-sheet": ["align-content: start"],
      "main > .ui-tab-template > .ui-sheet:not(:last-child)": [
        "padding-block-end: calc(var(--space-scale-4xl) * 3 + env(safe-area-inset-bottom))",
      ],
    };
    for (const [selector, declarations] of Object.entries(expected)) {
      const actual = rules.get(selector) ?? new Set<string>();
      for (const declaration of declarations) expect(actual, selector).toContain(declaration);
    }
  });

  it("renders the hero and ordered sheet content before the nav slot", () => {
    render(
      <LocaleProvider locale="en">
        <TabTemplate hero={{ title: " Hello Camille " }} sheetLabel=" Upcoming care "
          nav={<PillNav items={items} center={{ href: "#ask-steve" }} active="home" />}>
          <button type="button">See appointments</button>
          <button type="button">View reminders</button>
        </TabTemplate>
      </LocaleProvider>,
    );

    const heading = screen.getByRole("heading", { level: 1, name: "Hello Camille" });
    const sheet = screen.getByRole("region", { name: "Upcoming care" });
    const content = within(sheet);
    expect(sheet.getAttribute("aria-label")).toBe("Upcoming care");
    expect(content.getAllByRole("button")).toEqual([
      content.getByRole("button", { name: "See appointments" }),
      content.getByRole("button", { name: "View reminders" }),
    ]);
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(nav).getByRole("link", { name: "Home", current: "page" })).toBeDefined();
    expect(heading.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sheet.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sheet.contains(nav)).toBe(false);
  });

  it.each([["missing", undefined], ["blank", blank]])("renders a sheet alone with a %s label", (_state, sheetLabel) => {
    render(<TabTemplate nav={null} sheetLabel={sheetLabel}><button type="button">See appointments</button></TabTemplate>);

    const content = screen.getByRole("button", { name: "See appointments" });
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("banner", { hidden: true })).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
    expect(content.closest("[aria-label]")).toBeNull();
  });
});

describe("DetailTemplate", () => {
  it("renders the named back link, title, trailing slot and sheet without navigation", () => {
    render(
      <DetailTemplate title=" Appointment details " backHref="#appointments" backLabel=" Back to appointments "
        sheetLabel=" Visit notes " trailing={<button type="button">Edit appointment</button>}>
        <p>Bring your appointment letter.</p>
      </DetailTemplate>,
    );

    const header = within(screen.getByRole("banner"));
    const back = header.getByRole("link", { name: "Back to appointments" });
    expect(back.getAttribute("href")).toBe("#appointments");
    expect(back.getAttribute("aria-label")).toBe("Back to appointments");
    expect(header.getByRole("heading", { level: 1, name: "Appointment details" }).textContent).toBe("Appointment details");
    expect(header.getByRole("button", { name: "Edit appointment" })).toBeDefined();
    const sheet = within(screen.getByRole("region", { name: "Visit notes" }));
    expect(sheet.getByText("Bring your appointment letter.")).toBeDefined();
    expect(screen.queryByRole("navigation", { hidden: true })).toBeNull();
  });

  it("supports a different heading level without a trailing slot", () => {
    render(<DetailTemplate title="Appointment details" headingLevel={2} backHref="#appointments" backLabel="Back">Content</DetailTemplate>);

    expect(screen.getByRole("heading", { level: 2, name: "Appointment details" })).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the back href and runs the supplied handler instead of following it", () => {
    const onBack = vi.fn();
    render(<DetailTemplate title="Appointment details" backHref="#appointments" backLabel="Close" onBack={onBack}>Content</DetailTemplate>);

    const back = screen.getByRole("link", { name: "Close" });
    expect(back.getAttribute("href")).toBe("#appointments");
    expect(fireEvent.click(back)).toBe(false);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("omits the heading and back link for blank text", () => {
    const { container } = render(<DetailTemplate title={blank} backHref="#appointments" backLabel={blank}>Content</DetailTemplate>);

    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
  });
});

describe("FlowTemplate", () => {
  it("renders the title, back link and actions after the step content without navigation", () => {
    render(
      <FlowTemplate title=" Choose a time " step={step} backHref="#reason" backLabel=" Back to reason "
        actions={<button type="button">Continue</button>}>
        <p>Choose an available appointment.</p>
      </FlowTemplate>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Choose a time" }).textContent).toBe("Choose a time");
    expect(screen.getByRole("link", { name: "Back to reason" }).getAttribute("href")).toBe("#reason");
    expect(screen.getByRole("progressbar", { name: step.label })).toBeDefined();
    const content = screen.getByText("Choose an available appointment.");
    const action = screen.getByRole("button", { name: "Continue" });
    expect(content.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("navigation", { hidden: true })).toBeNull();
  });

  // Finite fractions truncate, non-finite values start at one, and current stays within the resulting total.
  it.each([
    { current: 1, total: 4, now: 1, max: 4 },
    { current: 2, total: 4, now: 2, max: 4 },
    { current: 4, total: 4, now: 4, max: 4 },
    { current: 0, total: 4, now: 1, max: 4 },
    { current: 9, total: 4, now: 4, max: 4 },
    { current: 2, total: 0, now: 1, max: 1 },
    { current: NaN, total: 4, now: 1, max: 4 },
    { current: 2, total: NaN, now: 1, max: 1 },
    { current: 2.9, total: 4.7, now: 2, max: 4 },
    { current: Infinity, total: Infinity, now: 1, max: 1 },
  ])("exposes progress $now of $max for input $current of $total", ({ current, total, now, max }) => {
    render(<FlowTemplate title="Book an appointment" step={{ current, total, label: " Booking progress " }}>Content</FlowTemplate>);

    const progress = screen.getByRole("progressbar", { name: "Booking progress", value: { min: 1, max, now } });
    expect(progress.getAttribute("aria-label")).toBe("Booking progress");
    expect(progress.children).toHaveLength(max);
  });

  it.each([
    { state: "both props are absent", backHref: undefined, backLabel: undefined },
    { state: "the href is absent", backHref: undefined, backLabel: "Back" },
    { state: "the href is blank", backHref: blank, backLabel: "Back" },
    { state: "the label is absent", backHref: "#reason", backLabel: undefined },
    { state: "the label is blank", backHref: "#reason", backLabel: blank },
  ])("omits the back link when $state", ({ backHref, backLabel }) => {
    const { container } = render(<FlowTemplate title="Choose a time" step={step} backHref={backHref} backLabel={backLabel}>Content</FlowTemplate>);

    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });

  it("omits the heading and progress indicator for blank text", () => {
    render(<FlowTemplate title={blank} step={{ ...step, label: blank }}>Content</FlowTemplate>);

    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

it.each([
  ["TabTemplate", <TabTemplate nav={null}>Sheet content</TabTemplate>],
  ["DetailTemplate", <DetailTemplate title="Appointment details" backHref="#appointments" backLabel="Back">Sheet content</DetailTemplate>],
  ["FlowTemplate", <FlowTemplate title="Choose a time" step={step}>Sheet content</FlowTemplate>],
] as const)("keeps %s sheet content inline", (_name, preview) => {
  const { container } = render(preview);

  expect(screen.getByText("Sheet content")).toBeDefined();
  expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
  expect(container.querySelector("[aria-modal]")).toBeNull();
});
