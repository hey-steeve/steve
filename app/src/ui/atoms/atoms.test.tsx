// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, expectTypeOf, it } from "vitest";
import { BigNumber, CardSurface, Heading, Icon, IconChip, Skeleton, Text } from "./index";

afterEach(cleanup);

it.each([1, 2, 3, 4, 5, 6] as const)("renders heading level %i", (level) => {
  render(<Heading level={level}>Section title</Heading>);
  expect(screen.getByRole("heading", { level, name: "Section title" })).toBeDefined();
});

it.each(["body", "caption", "label"] as const)("renders the %s text variant with its children", (variant) => {
  render(<Text variant={variant}><em>Sample text</em></Text>);
  const text = screen.getByText("Sample text");
  expect(text.tagName).toBe("EM");
  expect(text.parentElement?.classList.contains(`ui-text--${variant}`)).toBe(true);
});

it("gives the large number figure its visible caption as an accessible name", () => {
  render(<BigNumber value={2} caption="Appointments this week" />);
  const figure = screen.getByRole("figure", { name: "Appointments this week" });
  expect(within(figure).getByText("2")).toBeDefined();
  expect(within(figure).getByText("Appointments this week").tagName).toBe("FIGCAPTION");
});

it("renders a formatted number on its own", () => {
  render(<BigNumber value="1 234" />);
  expect(screen.getByRole("figure").textContent).toBe("1 234");
});

it("omits the large number caption when it contains only whitespace", () => {
  render(<BigNumber value={2} caption={" \t\n "} />);
  const figure = screen.getByRole("figure");
  expect(figure.getAttribute("aria-labelledby")).toBeNull();
  expect(figure.querySelector("figcaption")).toBeNull();
});

it("hides a decorative icon from assistive technology", () => {
  const { container } = render(<Icon name="home" />);
  expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.queryByRole("img")).toBeNull();
});

it("keeps an icon decorative when its label contains only whitespace", () => {
  const { container } = render(<Icon name="home" label={" \t\n "} />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(container.querySelector("svg")?.getAttribute("aria-label")).toBeNull();
  expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

it("exposes a labelled icon as an image with that name", () => {
  render(<Icon name="calendar" label="Calendar" />);
  expect(screen.getByRole("img", { name: "Calendar" }).getAttribute("aria-hidden")).toBeNull();
});

// @ts-expect-error The public name prop rejects unsupported icons.
expectTypeOf<"star">().toExtend<ComponentProps<typeof Icon>["name"]>();

it.each(["lavender", "peach", "mint"] as const)("renders the %s chip around its icon", (tone) => {
  render(<IconChip tone={tone} name="folder" label="Folder" />);
  const icon = screen.getByRole("img", { name: "Folder" });
  expect(icon.parentElement?.classList.contains(`ui-icon-chip--${tone}`)).toBe(true);
});

it("renders the card surface children", () => {
  render(<CardSurface><a href="/sample">Sample link</a></CardSurface>);
  expect(screen.getByRole("link", { name: "Sample link" }).getAttribute("href")).toBe("/sample");
});

it("shows a text-free skeleton that assistive technology ignores", () => {
  const { container } = render(<Skeleton />);
  expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  expect(container.textContent).toBe("");
});
