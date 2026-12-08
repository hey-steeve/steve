// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ChallengeFriends } from ".";

afterEach(cleanup);

const props: ComponentProps<typeof ChallengeFriends> = {
  title: "My friends · 2", adding: false, query: "", openId: null,
  labels: {
    openSearch: "+ Add", close: "Close", search: "Search for a person", placeholder: "Name or city",
    add: "Add", noMatch: "No match.", empty: "Add friends to see their challenges.", joined: "Joined", join: "Join them",
  },
  people: [
    { id: "maya", name: "Maya", city: "Lyon", avatar: <span data-testid="maya-avatar" />, addLabel: "Add Maya" },
    { id: "kai", name: "Kai", city: "Paris", avatar: <span />, addLabel: "Add Kai" },
  ],
  friends: [],
  onToggleAdd: () => {}, onQueryChange: () => {}, onAdd: () => {}, onToggleFriend: () => {}, onRemove: () => {},
};

it("toggles the search, shows named results and reports query changes, add actions and no matches", () => {
  const onToggleAdd = vi.fn();
  const onQueryChange = vi.fn();
  const onAdd = vi.fn();
  const input = { ...props, onToggleAdd, onQueryChange, onAdd };
  const { rerender } = render(<ChallengeFriends {...input} />);
  const card = within(screen.getByRole("region", { name: props.title }));
  expect(card.getByRole("heading", { name: props.title })).toBeDefined();
  expect(card.queryByRole("textbox")).toBeNull();
  const addToggle = card.getByRole("button", { name: "+ Add", expanded: false });
  expect(addToggle.hasAttribute("aria-controls")).toBe(false);
  fireEvent.click(addToggle);

  rerender(<ChallengeFriends {...input} adding />);
  const field = card.getByRole<HTMLInputElement>("textbox", { name: "Search for a person" });
  expect(field.placeholder).toBe("Name or city");
  expect(card.getByTestId("maya-avatar").parentElement?.getAttribute("aria-hidden")).toBe("true");
  const closeToggle = card.getByRole("button", { name: "Close", expanded: true });
  expect(document.getElementById(closeToggle.getAttribute("aria-controls") ?? "")?.contains(field)).toBe(true);
  expect(card.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["MayaLyonAdd", "KaiParisAdd"]);
  for (const name of ["Maya", "Kai"]) {
    const add = card.getByRole("button", { name: `Add ${name}` });
    expect(add.textContent).toBe("Add");
    fireEvent.click(add);
  }
  expect(onAdd.mock.calls).toEqual([["maya"], ["kai"]]);
  fireEvent.change(field, { target: { value: "zzz" } });
  expect(onQueryChange).toHaveBeenCalledWith("zzz");
  rerender(<ChallengeFriends {...input} adding people={[]} query="zzz" />);
  expect(card.getByRole<HTMLInputElement>("textbox").value).toBe("zzz");
  expect(card.queryByRole("list")).toBeNull();
  expect(card.getByText("No match.")).toBeDefined();
  fireEvent.click(closeToggle);
  expect(onToggleAdd).toHaveBeenCalledTimes(2);
});

it("renders an empty line in place of the friends list", () => {
  render(<ChallengeFriends {...props} title="My friends · 0" />);
  expect(screen.getByText(props.labels.empty)).toBeDefined();
  expect(screen.queryByRole("list")).toBeNull();
});

it("expands one friend, distinguishes joined and available challenges, and reports friend actions", () => {
  const onToggleFriend = vi.fn();
  const onRemove = vi.fn();
  const onJoinWalk = vi.fn();
  const onJoinRead = vi.fn();
  const friends = [
    { id: "lea", name: "Léa", avatar: <span data-testid="lea-avatar" />, summary: "3 challenges · 1 ongoing · 6 completed",
      removeLabel: "Remove Léa from my friends", challenges: [
        { id: "walk", title: "Walk together", detail: "Walk at lunch · with Maya and Kai", status: "Ongoing", ongoing: true,
          join: { label: "Join them: Walk together with Léa", onClick: onJoinWalk } },
        { id: "read", title: "Read a book", detail: "Read after lunch", status: "Starts tomorrow", ongoing: false,
          join: { label: "Join them: Read a book with Léa", onClick: onJoinRead } },
        { id: "draw", title: "Draw together", detail: "Draw after lunch", status: "Starts tomorrow", ongoing: false },
      ] },
    { id: "marc", name: "Marc", avatar: <span />, summary: "No challenge right now · 9 completed",
      removeLabel: "Remove Marc from my friends", challenges: [] },
  ];
  const input = { ...props, friends, onToggleFriend, onRemove };
  const { rerender } = render(<ChallengeFriends {...input} />);
  const lea = screen.getByRole("button", { name: /^Léa/, expanded: false });
  expect(lea.hasAttribute("aria-controls")).toBe(false);
  expect(within(lea).getByTestId("lea-avatar")).toBeDefined();
  expect(lea.textContent).toContain(friends[0]?.summary);
  expect(screen.queryByText("Walk together")).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove Léa from my friends" })).toBeNull();
  fireEvent.click(lea);

  rerender(<ChallengeFriends {...input} openId="lea" />);
  expect(screen.getByRole("button", { name: /^Léa/, expanded: true })).toBe(lea);
  const removeLea = screen.getByRole("button", { name: "Remove Léa from my friends" });
  expect(document.getElementById(lea.getAttribute("aria-controls") ?? "")?.contains(removeLea)).toBe(true);
  expect(screen.getByText("Ongoing").classList.contains("ui-tag--peach")).toBe(true);
  expect(screen.getAllByText("Starts tomorrow").every((tag) => tag.classList.contains("ui-tag--lavender"))).toBe(true);
  expect(screen.getByText("Walk at lunch · with Maya and Kai")).toBeDefined();
  expect(screen.getByText("Joined")).toBeDefined();
  expect(screen.getAllByRole("button", { name: /^Join them:/ })).toHaveLength(2);
  for (const title of ["Walk together", "Read a book"]) {
    const join = screen.getByRole("button", { name: `Join them: ${title} with Léa` });
    expect(join.textContent).toBe("Join them");
    fireEvent.click(join);
  }
  expect(onJoinWalk).toHaveBeenCalledOnce();
  expect(onJoinRead).toHaveBeenCalledOnce();
  fireEvent.click(removeLea);
  fireEvent.click(screen.getByRole("button", { name: /^Marc/, expanded: false }));

  rerender(<ChallengeFriends {...input} openId="marc" />);
  expect(screen.getByRole("button", { name: /^Marc/, expanded: true }).textContent).toContain(friends[1]?.summary);
  expect(screen.queryByText("Walk together")).toBeNull();
  expect(screen.queryByText("Joined")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove Marc from my friends" }));
  expect(onToggleFriend.mock.calls).toEqual([["lea"], ["marc"]]);
  expect(onRemove.mock.calls).toEqual([["lea"], ["marc"]]);
});
