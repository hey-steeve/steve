// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { CreateSheet, JoinSheet } from ".";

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

it("renders Create with a named dialog, controlled fields, toggle groups, and an error", () => {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  const onSelect = vi.fn();
  const onNameChange = vi.fn();
  const onGoalChange = vi.fn();
  const nameRef = createRef<HTMLInputElement>();
  const props: ComponentProps<typeof CreateSheet> = {
    title: "Create a challenge", closeLabel: "Close", nameRef, onClose, onSubmit, submitLabel: "Create",
    name: { label: "Name", placeholder: "Lunchtime walk", value: "", maxLength: 40, onChange: onNameChange },
    goal: { label: "Goal", placeholder: "Walk after lunch", value: "", maxLength: 60, onChange: onGoalChange },
    groups: [{ id: "duration", label: "Duration", options: [
      { id: 7, label: "7 days", pressed: true, onSelect },
      { id: 14, label: "14 days", pressed: false, onSelect },
    ] }],
    note: "Private challenge.",
  };
  const { container, rerender } = render(<CreateSheet {...props} />);
  const dialog = within(screen.getByRole("dialog", { name: props.title }));
  expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
  const name = dialog.getByRole<HTMLInputElement>("textbox", { name: "Name" });
  expect(name).toBe(nameRef.current);
  expect(name.closest("label")).not.toBeNull();
  expect(name.maxLength).toBe(40);
  expect(name.placeholder).toBe("Lunchtime walk");
  const goal = dialog.getByRole<HTMLInputElement>("textbox", { name: "Goal" });
  expect(goal.closest("label")).not.toBeNull();
  expect(goal.maxLength).toBe(60);
  expect(goal.placeholder).toBe("Walk after lunch");
  fireEvent.change(name, { target: { value: "Walk" } });
  fireEvent.change(goal, { target: { value: "Around the park" } });
  expect(onNameChange).toHaveBeenCalledWith("Walk");
  expect(onGoalChange).toHaveBeenCalledWith("Around the park");
  const group = dialog.getByRole("group", { name: "Duration" });
  expect(group.tagName).toBe("FIELDSET");
  expect(group.querySelector("legend")?.textContent).toBe("Duration");
  const duration = within(group);
  expect(duration.getByRole("button", { name: "7 days", pressed: true })).toBeDefined();
  fireEvent.click(duration.getByRole("button", { name: "14 days", pressed: false }));
  expect(onSelect).toHaveBeenCalledOnce();
  expect(onSubmit).not.toHaveBeenCalled();
  const buttons = dialog.getAllByRole("button");
  expect(buttons).toHaveLength(4);
  for (const label of ["Close", "7 days", "14 days", "Create"]) {
    expect(dialog.getAllByRole("button", { name: label })).toHaveLength(1);
  }
  expect(dialog.getByText(props.note)).toBeDefined();
  expect(dialog.queryByRole("alert")).toBeNull();

  fireEvent.click(dialog.getByRole("button", { name: "Create" }));
  expect(onSubmit).toHaveBeenCalledOnce();
  rerender(<CreateSheet {...props} error="Give the challenge a name." />);
  expect(dialog.getByRole("alert").textContent).toBe("Give the challenge a name.");
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);
  expect(onClose).toHaveBeenCalledOnce();
  const backdrop = container.querySelector("button[aria-hidden]");
  if (!backdrop) throw new Error("Missing backdrop");
  fireEvent.click(backdrop);
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("keeps Create option pills distinct in both pressed states", () => {
  const css = readFileSync("app/src/ui/organisms/organisms.css", "utf8");
  const selector = ".ui-create-sheet__options button.ui-button";
  const base = css.split(`\n${selector} {`)[1]?.split("}")[0] ?? "";
  const pressed = css.split(`\n${selector}[aria-pressed="true"] {`)[1]?.split("}")[0] ?? "";
  expect(base).toContain("background: var(--color-canvas);");
  expect(base).toContain("solid var(--color-border);");
  expect(pressed).toContain("background: var(--color-indigo-50);");
  expect(pressed).toContain("border-color: var(--color-primary);");
  expect(pressed).toContain("font-weight: var(--type-scale-weight-heading);");
});

it("prevents the default Create form submission and calls onSubmit once", () => {
  const onSubmit = vi.fn();
  render(<CreateSheet
    title="Create a challenge"
    closeLabel="Close"
    onClose={vi.fn()}
    name={{ label: "Name", placeholder: "Lunchtime walk", value: "Walk", maxLength: 40, onChange: vi.fn() }}
    goal={{ label: "Goal", placeholder: "Walk after lunch", value: "Walk daily", maxLength: 60, onChange: vi.fn() }}
    groups={[]}
    note="Private challenge."
    submitLabel="Create"
    onSubmit={onSubmit}
  />);

  const form = screen.getByRole<HTMLButtonElement>("button", { name: "Create" }).form;
  if (!form) throw new Error("Missing Create form");
  const submit = new Event("submit", { bubbles: true, cancelable: true });
  fireEvent(form, submit);
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(submit.defaultPrevented).toBe(true);
});
