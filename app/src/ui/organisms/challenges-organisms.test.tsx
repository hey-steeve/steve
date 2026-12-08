// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EmptyState } from "../molecules";
import { ChallengeCard, ChallengeHistory } from ".";

afterEach(cleanup);

const card: ComponentProps<typeof ChallengeCard> = {
  label: "Challenge: Walk together", title: "Walk together", detail: "Walk at lunch · by Example Club",
  progressLabel: "Day 2 of 3", daysLabel: "3 days", days: ["D1", "D2", "D3"], currentDay: 2,
  teamLabel: "×1.5 as a team", avatars: <span>Me, Léa</span>,
  reward: { kind: "prize", label: "150 Berries to win", glyph: <span data-testid="berry" /> },
  leaveLabel: "Leave", onLeave: () => {},
};

it("shows ongoing progress, the avatar slot, team multiplier and member prize", () => {
  const leave = vi.fn();
  render(<ChallengeCard {...card} onLeave={leave} />);
  const content = within(screen.getByRole("region", { name: card.label }));
  expect(content.getByRole("heading").textContent).toBe(card.title);
  for (const text of [card.detail, card.progressLabel, "×1.5 as a team", "Me, Léa", card.reward.label]) {
    expect(content.getByText(text)).toBeDefined();
  }
  expect(content.getByTestId("berry")).toBeDefined();
  const days = within(content.getByRole("list", { name: card.daysLabel })).getAllByRole("listitem");
  expect(days.map((day) => day.getAttribute("data-state"))).toEqual(["done", "today", null]);
  expect(days[1]?.getAttribute("aria-current")).toBe("step");
  fireEvent.click(content.getByRole("button", { name: card.leaveLabel }));
  expect(leave).toHaveBeenCalledOnce();
});

it.each([
  ["premium", "With Alan"],
  ["private", "Personal challenge · private"],
] as const)("shows an upcoming %s card without completed days, a team bonus, or a prize", (kind, label) => {
  render(<ChallengeCard {...card} currentDay={0} progressLabel="Starts tomorrow" teamLabel={undefined}
    reward={{ kind, label }} />);
  expect(screen.getByText("Starts tomorrow")).toBeDefined();
  expect(screen.getByText(label)).toBeDefined();
  expect(screen.queryByText("×1.5 as a team")).toBeNull();
  expect(screen.queryByText("150 Berries to win")).toBeNull();
  expect(screen.getAllByRole("listitem").every((day) => !day.hasAttribute("data-state"))).toBe(true);
  expect(screen.getByText(label).querySelector("svg") !== null).toBe(kind === "premium");
});

it.each([true, false])("shows the history reward with locked set to %s", (locked) => {
  render(<ChallengeHistory label="History" locked={locked} items={[
    { id: "walk", title: "Walk together", detail: "Completed 9 November · 3 days · with Léa", earned: 150 },
  ]} />);
  const row = within(screen.getByRole("listitem"));
  expect(row.getByText("Walk together")).toBeDefined();
  expect(row.getByText("Completed 9 November · 3 days · with Léa")).toBeDefined();
  expect(row.getByText("✓").getAttribute("aria-hidden")).toBe("true");
  expect(row.getByText("+150").closest("[data-locked]") !== null).toBe(locked);
});

it("runs the empty-state action", () => {
  const find = vi.fn();
  render(<EmptyState icon="trophy" title="No ongoing challenge for now." actionLabel="Find a challenge" onAction={find} />);
  expect(screen.getByRole("heading").textContent).toBe("No ongoing challenge for now.");
  fireEvent.click(screen.getByRole("button", { name: "Find a challenge" }));
  expect(find).toHaveBeenCalledOnce();
});
