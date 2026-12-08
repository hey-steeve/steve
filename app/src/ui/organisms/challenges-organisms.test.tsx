// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EmptyState } from "../molecules";
import { ChallengeCard, ChallengeHistory, CreateChallengeCard, FindChallengeTeamCard, PartnerChallengeList } from ".";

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
  for (const text of [card.detail, "×1.5 as a team", "Me, Léa"]) {
    expect(content.getByText(text)).toBeDefined();
  }
  expect(content.getByText(card.progressLabel).classList.contains("ui-tag--peach")).toBe(true);
  expect(content.getByText(card.reward.label).classList.contains("ui-text--label")).toBe(true);
  expect(content.getByTestId("berry")).toBeDefined();
  const days = within(content.getByRole("list", { name: card.daysLabel })).getAllByRole("listitem");
  expect(days.map((day) => day.getAttribute("data-state"))).toEqual(["done", "today", null]);
  expect(days[1]?.getAttribute("aria-current")).toBe("step");
  fireEvent.click(content.getByRole("button", { name: card.leaveLabel }));
  expect(leave).toHaveBeenCalledOnce();
});

it.each([
  ["premium", "With Alan", "ui-tag--neutral"],
  ["private", "Personal challenge · private", "ui-text--caption"],
] as const)("shows an upcoming %s card without completed days, a team bonus, or a prize", (kind, label, rewardClass) => {
  render(<ChallengeCard {...card} currentDay={0} progressLabel="Starts tomorrow" teamLabel={undefined}
    reward={{ kind, label }} />);
  expect(screen.getByText("Starts tomorrow").classList.contains("ui-tag--lavender")).toBe(true);
  const reward = screen.getByText(label);
  expect(reward.classList.contains(rewardClass)).toBe(true);
  expect(screen.queryByText("×1.5 as a team")).toBeNull();
  expect(screen.queryByText("150 Berries to win")).toBeNull();
  expect(screen.getAllByRole("listitem").every((day) => !day.hasAttribute("data-state"))).toBe(true);
  expect(reward.querySelector("svg") !== null).toBe(kind === "premium");
});

it.each([
  [true, "ui-tag--neutral"],
  [false, "ui-tag--peach"],
] as const)("shows the history reward with locked set to %s", (locked, rewardClass) => {
  render(<ChallengeHistory label="History" locked={locked} items={[
    { id: "walk", title: "Walk together", detail: "Completed 9 November · 3 days · with Léa", earned: 150 },
  ]} />);
  const row = within(screen.getByRole("listitem"));
  expect(row.getByText("Walk together")).toBeDefined();
  expect(row.getByText("Completed 9 November · 3 days · with Léa")).toBeDefined();
  expect(row.getByText("✓").getAttribute("aria-hidden")).toBe("true");
  const reward = row.getByText("+150");
  expect(reward.classList.contains(rewardClass)).toBe(true);
  expect(reward.closest("[data-locked]") !== null).toBe(locked);
});

it("runs the empty-state action", () => {
  const find = vi.fn();
  render(<EmptyState icon="trophy" title="No ongoing challenge for now." actionLabel="Find a challenge" onAction={find} />);
  expect(screen.getByRole("heading").textContent).toBe("No ongoing challenge for now.");
  fireEvent.click(screen.getByRole("button", { name: "Find a challenge" }));
  expect(find).toHaveBeenCalledOnce();
});

it("renders the create card and invokes its action", () => {
  const create = vi.fn();
  render(<CreateChallengeCard title="Your own challenge" hint="Pick the goal and length"
    createLabel="Create" onCreate={create} />);
  const card = within(screen.getByRole("region", { name: "Your own challenge" }));
  expect(card.getByRole("heading").textContent).toBe("Your own challenge");
  expect(card.getByText("Pick the goal and length")).toBeDefined();
  fireEvent.click(card.getByRole("button", { name: "Create" }));
  expect(create).toHaveBeenCalledOnce();
});

it.each([true, false])("shows the team finder action when an open challenge exists: %s", (open) => {
  const findTeam = vi.fn();
  render(<FindChallengeTeamCard title="No team?" hint="Find people doing the same challenge"
    glyph={<span data-testid="team-glyph" />} findTeamLabel="Find me a team"
    onFindTeam={open ? findTeam : undefined} />);
  const card = within(screen.getByRole("region", { name: "No team?" }));
  expect(card.getByRole("heading").textContent).toBe("No team?");
  expect(card.getByText("Find people doing the same challenge")).toBeDefined();
  expect(card.getByTestId("team-glyph")).toBeDefined();
  const button = card.queryByRole("button", { name: "Find me a team" });
  if (open) {
    if (button === null) throw new Error("Missing team finder button");
    fireEvent.click(button);
    expect(findTeam).toHaveBeenCalledOnce();
  } else {
    expect(button).toBeNull();
  }
});

const partners: ComponentProps<typeof PartnerChallengeList> = {
  title: "From our partners", emptyLabel: "You’ve joined every challenge running right now.",
  joinLabel: "Join", berryGlyph: <span data-testid="berry-glyph" />, berriesLocked: false,
  onJoin: () => {},
  challenges: [
    { id: "walk", title: "Walk together", detail: "Example Club · 3 days · Starts tomorrow",
      logo: <span data-testid="club-logo" />, berries: 150, teamsLabel: "6 teams", friendLabel: "Léa is in",
      joinAriaLabel: "Join Walk together" },
    { id: "stretch", title: "Stretch together", detail: "Example Gym · 7 days · Already started",
      logo: <span data-testid="gym-logo" />, berries: 50, teamsLabel: "2 teams", joinAriaLabel: "Join Stretch together" },
  ],
};

it.each([true, false])("renders partner rows with Berries locked set to %s", (berriesLocked) => {
  const join = vi.fn();
  render(<PartnerChallengeList {...partners} berriesLocked={berriesLocked} onJoin={join} />);
  const list = within(screen.getByRole("region", { name: partners.title }));
  expect(list.getByRole("heading").textContent).toBe(partners.title);
  const rows = list.getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  const [walkRow, stretchRow] = rows;
  if (!walkRow || !stretchRow) throw new Error("Missing partner challenge rows");
  const walk = within(walkRow);
  const stretch = within(stretchRow);
  expect(walk.getByText("Walk together")).toBeDefined();
  expect(walk.getByText("Example Club · 3 days · Starts tomorrow")).toBeDefined();
  expect(walk.getByTestId("club-logo")).toBeDefined();
  expect(walk.getByText(/6 teams · Léa is in/)).toBeDefined();
  expect(stretch.getByText("2 teams", { exact: false }).textContent).toBe("50 · 2 teams");
  expect(stretch.getByTestId("gym-logo")).toBeDefined();
  for (const [row, amount, name] of [[walk, "150", "Join Walk together"], [stretch, "50", "Join Stretch together"]] as const) {
    const berries = row.getByText(amount);
    expect(berries.hasAttribute("data-locked")).toBe(berriesLocked);
    expect(within(berries).getByTestId("berry-glyph")).toBeDefined();
    fireEvent.click(row.getByRole("button", { name }));
  }
  expect(join.mock.calls).toEqual([["walk"], ["stretch"]]);
});

it("shows the joined-all message when no partner challenges remain", () => {
  render(<PartnerChallengeList {...partners} challenges={[]} />);
  expect(screen.getByText(partners.emptyLabel)).toBeDefined();
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
