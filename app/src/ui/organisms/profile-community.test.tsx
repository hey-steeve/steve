// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProfileChallenges } from "./profile-challenges";
import { ProfileInvite } from "./profile-invite";

afterEach(cleanup);

it.each([
  { berries: 200, label: "Berries", value: "200", locked: false },
  { berries: null, label: "Berries with Alan", value: "—", locked: true },
])("renders the three stats and challenge rows with locked=$locked", ({ berries, label, value, locked }) => {
  render(
    <ProfileChallenges
      title="My challenges" completed={3} streak="12 d" berries={berries}
      labels={{ completed: "completed", streak: "streak", berries: label, ongoing: "Ongoing" }}
      ongoing={[
        { id: "sleep", title: "Sleep 7 × 7", team: "with Léa and Inès" },
        { id: "water", title: "Water break", team: "solo" },
      ]}
      history={[{ id: "walk", title: "10,000 steps", team: "team of 4", berries: 150 }]}
    />,
  );
  const card = within(screen.getByRole("region", { name: "My challenges" }));
  expect(card.getByRole("heading", { name: "My challenges", level: 2 })).toBeDefined();
  const [stats, challenges] = card.getAllByRole("list");
  if (!stats || !challenges) throw new Error("Expected stats and challenge lists");
  const tiles = within(stats).getAllByRole("listitem");
  expect(tiles.map((tile) => tile.querySelector("strong")?.textContent)).toEqual(["3", "12 d", value]);
  expect(tiles.map((tile) => tile.querySelector(".ui-text")?.textContent)).toEqual(["completed", "streak", label]);
  expect(tiles.map((tile) => tile.hasAttribute("data-locked"))).toEqual([false, false, locked]);
  expect(Boolean(tiles[2]?.querySelector('strong > svg[aria-hidden="true"]'))).toBe(locked);
  expect(Boolean(tiles[2]?.querySelector('.ui-profile-challenges__berry[aria-hidden="true"]'))).toBe(!locked);
  const rows = within(challenges).getAllByRole("listitem");
  expect(rows.map((row) => row.querySelector(".ui-text")?.textContent)).toEqual([
    "Sleep 7 × 7 · with Léa and Inès", "Water break · solo", "10,000 steps · team of 4",
  ]);
  expect(within(challenges).getAllByText("Ongoing")).toHaveLength(2);
  expect(within(challenges).getByText("+150").hasAttribute("data-locked")).toBe(locked);
});

it("renders invite details, forwards share clicks and announces the result", () => {
  const onShare = vi.fn();
  const props = {
    title: "Invite someone close",
    description: "You each earn 50 Berries.",
    code: "STEVE-7X7",
    shareLabel: "Share",
    summary: "2 people invited · 1 already finished a challenge",
    onShare,
  };
  const { rerender } = render(<ProfileInvite {...props} status={null} />);
  const invite = within(screen.getByRole("region", { name: props.title }));
  expect(invite.getByRole("heading", { name: props.title, level: 2 })).toBeDefined();
  expect(invite.getByText(props.description)).toBeDefined();
  expect(invite.getByText(props.code)).toBeDefined();
  expect(invite.getByText(props.summary)).toBeDefined();
  expect(invite.queryByRole("status")).toBeNull();

  const button = invite.getByRole("button", { name: "Share" });
  expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  fireEvent.click(button);
  expect(onShare).toHaveBeenCalledTimes(1);

  rerender(<ProfileInvite {...props} status="Invite ready to send." />);
  expect(invite.getByRole("status").textContent).toBe("Invite ready to send.");
});
