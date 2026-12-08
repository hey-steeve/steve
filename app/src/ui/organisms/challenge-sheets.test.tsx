// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { JoinSheet } from ".";

afterEach(cleanup);

it("labels Join, announces changes and forwards each choice and dismissal", () => {
  const onClose = vi.fn();
  const onChoose = vi.fn();
  const closeRef = createRef<HTMLButtonElement>();
  const props: ComponentProps<typeof JoinSheet> = {
    title: "Steve", subtitle: "Walking challenge", closeLabel: "Close", doneLabel: "See my challenges",
    avatar: <span data-testid="steve-avatar" />, closeRef, onClose, onChoose,
    lines: [{ id: "opening", from: "steve", text: "Solo or as a team?" }],
    choices: [{ id: "team", label: "Find a team" }, { id: "solo", label: "Go solo" }],
  };
  const { container, rerender } = render(<JoinSheet {...props} />);
  const dialog = within(screen.getByRole("dialog", { name: "Steve" }));
  expect(dialog.getByText("Walking challenge")).toBeDefined();
  expect(dialog.getByTestId("steve-avatar")).toBeDefined();
  expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
  expect(dialog.getByRole("list").getAttribute("aria-live")).toBe("polite");
  expect(dialog.getByRole("button", { name: "Close" })).toBe(closeRef.current);
  fireEvent.click(dialog.getByRole("button", { name: "Find a team" }));
  fireEvent.click(dialog.getByRole("button", { name: "Go solo" }));
  expect(onChoose.mock.calls).toEqual([["team"], ["solo"]]);

  rerender(<JoinSheet {...props}
    lines={[...props.lines, { id: "choice", from: "me", text: "Find a team" }]}
    confirmation={{
      badge: "You’re in", title: "Walking challenge", days: "7 days", berries: "30 Berries",
      avatars: <span aria-label="Me and Kai" />, closingLine: "See you tomorrow.",
    }} />);
  expect(dialog.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "Solo or as a team?", "Find a team", "You’re inWalking challenge7 days · 30 Berries", "See you tomorrow.",
  ]);
  expect(dialog.getByLabelText("Me and Kai")).toBeDefined();
  expect(dialog.queryByRole("button", { name: "Find a team" })).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "See my challenges" }));
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  const backdrop = container.querySelector("button[aria-hidden]");
  if (!backdrop) throw new Error("Missing backdrop");
  expect(backdrop.getAttribute("tabindex")).toBe("-1");
  fireEvent.click(backdrop);
  expect(onClose).toHaveBeenCalledTimes(3);
});
