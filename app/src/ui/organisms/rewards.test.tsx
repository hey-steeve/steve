// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AlanAppLink, BerriesButton, RewardsList, RewardsWallet } from ".";

afterEach(cleanup);

const glyph = <span data-testid="berry" aria-hidden="true" />;
const mascot = <img data-testid="mascot" src="/mascot/celebrate.webp" alt="" />;

it.each([
  { balance: 120, label: "Your balance", heading: "120", hint: "Only 30 Berries to go for “Class pass”." },
  { balance: 150, label: "Your balance", heading: "150", hint: "You can unlock everything. Well done!" },
  { balance: null, label: "For Alan members", heading: "Berries locked",
    hint: "With Alan, every challenge earns you Berries to spend with our partners." },
])("shows the wallet and hint at balance $balance", ({ balance, label, heading, hint }) => {
  render(<RewardsWallet balance={balance} label={label} lockedTitle="Berries locked" hint={hint} glyph={glyph} mascot={mascot} />);
  const wallet = screen.getByRole("region", { name: label });
  expect(wallet.hasAttribute("data-locked")).toBe(balance === null);
  expect(within(wallet).getByText(label).classList.contains(balance === null ? "ui-tag--lavender" : "ui-tag--peach")).toBe(true);
  expect(within(wallet).getByRole("heading").textContent).toBe(heading);
  expect(within(wallet).getByText(hint)).toBeDefined();
  expect(within(wallet).getByTestId("mascot")).toBeDefined();
  expect(within(wallet).queryByTestId("berry") !== null).toBe(balance !== null);
});

const items = [
  { id: "basket", title: "Market basket", partner: "Market", cost: 100, tone: "teal" },
  { id: "class", title: "Class pass", partner: "Studio", cost: 150, tone: "orange" },
] as const;

it.each([99, 100, 120])("shows reward availability and progress with %i Berries", (balance) => {
  render(<RewardsList title="Rewards" subtitle="in the Alan app" items={items} balance={balance} readyLabel="Ready" glyph={glyph} />);
  const list = screen.getByRole("region", { name: "Rewards" });
  expect(within(list).getByRole("list").getAttribute("role")).toBe("list");
  expect(within(list).getByText("in the Alan app")).toBeDefined();
  const basket = screen.getByText("Market basket").closest("li");
  const pass = screen.getByText("Class pass").closest("li");
  if (!basket || !pass) throw new Error("Missing reward rows");
  const ready = within(basket).queryByText("Ready");
  if (balance === 99) expect(ready).toBeNull();
  else expect(ready?.classList.contains("ui-tag--mint")).toBe(true);
  expect(within(basket).getByRole("progressbar", { name: "Market basket" }).getAttribute("value")).toBe(balance === 99 ? "99" : "100");
  expect(basket.querySelector('[data-tone="teal"] [data-testid="berry"]')).toBeTruthy();
  expect(within(pass).getByText("Studio")).toBeDefined();
  expect(within(pass).getByText("150")).toBeDefined();
  const progress = within(pass).getByRole("progressbar", { name: "Class pass" });
  expect(progress.getAttribute("value")).toBe(String(balance));
  expect(progress.getAttribute("max")).toBe("150");
});

it("clamps negative balances to zero and shows a full bar for zero cost", () => {
  const free = { ...items[0], cost: 0 };
  render(<RewardsList title="Rewards" subtitle="in the Alan app" items={[free, items[1]]} balance={-1} readyLabel="Ready" glyph={glyph} />);
  expect(screen.getByRole("progressbar", { name: free.title }).getAttribute("max")).toBe("1");
  expect(screen.getByRole("progressbar", { name: free.title }).getAttribute("value")).toBe("1");
  expect(screen.getByRole("progressbar", { name: items[1].title }).getAttribute("value")).toBe("0");
});

it("shows the premium tag and locks with costs for free accounts", () => {
  render(<RewardsList title="Rewards" subtitle="With Alan" items={items} balance={null} readyLabel="Ready" glyph={glyph} />);
  const list = screen.getByRole("region", { name: "Rewards" });
  expect(list.hasAttribute("data-locked")).toBe(true);
  expect(within(list).getByText("With Alan").querySelector("svg")).toBeTruthy();
  expect(within(list).queryByRole("progressbar")).toBeNull();
  expect(within(list).queryByText("Ready")).toBeNull();
  for (const { cost, title } of items) {
    const row = within(list).getByText(title).closest("li");
    if (!row) throw new Error(`Missing reward row: ${title}`);
    expect(row.querySelector('[data-tone] svg')).toBeTruthy();
    expect(within(row).getByText(String(cost))).toBeDefined();
  }
});

it.each([
  ["120 Berries to spend", "Your rewards are waiting in the Alan app", "Open"],
  ["Unlock your Berries", "Join Alan to earn and spend them", "Download"],
])("renders the Alan app link for %s", (title, detail, cta) => {
  render(<AlanAppLink href="https://example.test/alan" target="_blank" rel="noreferrer" title={title} detail={detail} cta={cta}
    logo={<img alt="" src="/brand/alan-logo.webp" data-testid="logo" />} />);
  const link = screen.getByRole("link", { name: `${title} ${detail} ${cta}` });
  expect(link.getAttribute("href")).toBe("https://example.test/alan");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noreferrer");
  expect(within(link).getByTestId("logo")).toBeDefined();
});

it.each([
  { balance: 0, label: "Rewards · 0 Berries", pressed: true, text: "0" },
  { balance: null, label: "Mes Berries, pour les membres Alan : ouvrir les récompenses", pressed: false, text: "Mes Berries" },
])("renders the Berries control as $label", ({ balance, label, pressed, text }) => {
  const onClick = vi.fn();
  render(<BerriesButton balance={balance} lockedLabel="Mes Berries" label={label} pressed={pressed} glyph={glyph} onClick={onClick} />);
  const button = screen.getByRole("button", { name: label, pressed });
  expect(button.hasAttribute("data-locked")).toBe(balance === null);
  expect(button.textContent).toBe(text);
  expect(button.querySelector("svg") !== null).toBe(balance === null);
  expect(within(button).queryByTestId("berry") !== null).toBe(balance !== null);
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledOnce();
});

it.each([["", "indigo-900"], ["[data-locked]", "caption"]])("keeps qualified, readable pressed styles %s", (locked, color) => {
  const css = readFileSync("app/src/ui/organisms/organisms.css", "utf8");
  const selector = `button.ui-berries-button${locked}[aria-pressed="true"]`;
  const declarations = css.split(`\n${selector},\n${selector}:is(:hover, :active) {`)[1]?.split("}")[0];
  expect(declarations).toContain(`\n  color: var(--color-${color});`);
  expect(declarations).toContain("background-color: var(--color-indigo-50);");
});
