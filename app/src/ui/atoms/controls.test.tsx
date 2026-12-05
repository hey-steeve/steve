// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { themeCss } from "../tokens";
import { Avatar, Button, Tag, TimePill } from "./index";

// Vitest rewrites inline import.meta.url bases to browser URLs in happy-dom.
const moduleUrl = import.meta.url;
const atomsCss = readFileSync(new URL("./atoms.css", moduleUrl), "utf8");

afterEach(cleanup);

it.each(["primary", "secondary"] as const)("renders an enabled %s button with its label", (variant) => {
  const onClick = vi.fn();
  render(<Button variant={variant} onClick={onClick} leadingIcon="calendar" trailingIcon="arrow-right">Open agenda</Button>);
  const button = screen.getByRole("button", { name: "Open agenda" });
  expect(button.classList.contains(`ui-button--${variant}`)).toBe(true);
  expect(button.hasAttribute("aria-pressed")).toBe(false);
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledOnce();
});

it("uses type button by default and accepts a native submit type", () => {
  render(<><Button>Open agenda</Button><Button type="submit">Save</Button></>);
  expect(screen.getByRole("button", { name: "Open agenda" }).getAttribute("type")).toBe("button");
  expect(screen.getByRole("button", { name: "Save" }).getAttribute("type")).toBe("submit");
});

it("disables a button and blocks its click handler", () => {
  const onClick = vi.fn();
  render(<Button disabled onClick={onClick}>Save</Button>);
  const button = screen.getByRole("button", { name: "Save" });
  fireEvent.click(button);
  expect(onClick).not.toHaveBeenCalled();
  expect(button.hasAttribute("disabled")).toBe(true);
});

it("marks a loading button busy, keeps its name, and blocks its click handler", () => {
  const onClick = vi.fn();
  render(<Button loading onClick={onClick}>Save</Button>);
  const button = screen.getByRole("button", { name: "Save" });
  fireEvent.click(button);
  expect(onClick).not.toHaveBeenCalled();
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.querySelector('[aria-hidden="true"]')).not.toBeNull();
});

it.each([{ key: "Enter", code: "Enter" }, { key: " ", code: "Space" }])(
  "leaves $code activation to the focused native button",
  (key) => {
    render(<Button>Open agenda</Button>);
    const button = screen.getByRole("button", { name: "Open agenda" });
    expect(button).toBeInstanceOf(HTMLButtonElement);
    expect(button.tabIndex).toBe(0);
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(fireEvent.keyDown(button, key)).toBe(true);
    expect(fireEvent.keyUp(button, key)).toBe(true);
  },
);

it("exposes the pressed state of a toggle button", () => {
  const { rerender } = render(<Button aria-pressed={false}>Favorite</Button>);
  const button = screen.getByRole("button", { name: "Favorite", pressed: false });
  rerender(<Button aria-pressed={true}>Favorite</Button>);
  expect(screen.getByRole("button", { name: "Favorite", pressed: true })).toBe(button);
});

it.each(["sm", "md", "lg"] as const)("renders the %s avatar as a named image without a frame", (size) => {
  const { container } = render(
    <>
      <style>{`:root{${themeCss()}}${atomsCss}`}</style>
      <Avatar src="/mascot/profile.webp" alt="  Steve mascot  " size={size} />
    </>,
  );
  const avatar = screen.getByRole("img", { name: "Steve mascot" });
  expect(avatar).toBeInstanceOf(HTMLImageElement);
  expect(avatar.getAttribute("alt")).toBe("  Steve mascot  ");
  expect(avatar.getAttribute("src")).toBe("/mascot/profile.webp");
  expect(avatar.parentElement).toBe(container);
  expect(avatar.className).toBe(`ui-avatar ui-avatar--${size}`);
  const { borderTopWidth, borderRightWidth, borderBottomWidth, borderLeftWidth } = getComputedStyle(avatar);
  expect([borderTopWidth, borderRightWidth, borderBottomWidth, borderLeftWidth]).toEqual(["0px", "0px", "0px", "0px"]);
});

it.each(["", " \t\n "])("renders an avatar with alt %j as decorative", (alt) => {
  render(<Avatar src="/mascot/profile.webp" alt={alt} />);
  expect(screen.getByRole("presentation").getAttribute("alt")).toBe("");
  expect(screen.queryByRole("img")).toBeNull();
});

it.each(["neutral", "lavender", "peach", "mint"] as const)("renders a %s tag with its text", (tone) => {
  render(<Tag tone={tone}>Confirmed</Tag>);
  expect(screen.getByText("Confirmed").classList.contains(`ui-tag--${tone}`)).toBe(true);
});

it.each([["fr", "Démo"], ["en", "Demo"]] as const)("translates the Demo tag in %s", (locale, label) => {
  render(<LocaleProvider locale={locale}><Tag variant="demo" /></LocaleProvider>);
  expect(screen.getByText(label)).toBeDefined();
});

it.each(["solid", "soft"] as const)("renders the %s time pill with the supplied time", (variant) => {
  render(<TimePill variant={variant} time="9:30 AM" />);
  expect(screen.getByText("9:30 AM").parentElement?.classList.contains(`ui-time-pill--${variant}`)).toBe(true);
});

it("renders the supplied date alongside the time", () => {
  render(<TimePill variant="soft" date="Mar. 8 déc." time="09:30" />);
  expect(screen.getByText("Mar. 8 déc.").parentElement).toBe(screen.getByText("09:30").parentElement);
});

it("omits a whitespace-only date from the time pill", () => {
  const { container } = render(<TimePill date="   " time="09:30" />);
  expect(screen.getByText("09:30")).toBeDefined();
  expect(container.querySelector(".ui-time-pill__date")).toBeNull();
});
