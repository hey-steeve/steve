// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ConfirmationActions, DayChip, EmptyState, ListRow, SearchField, StatCard } from "./index";

afterEach(cleanup);

const activationKeys = [{ key: "Enter", code: "Enter" }, { key: " ", code: "Space" }];

function activateWithKeyboard(button: HTMLElement, key: { key: string; code: string }) {
  expect(button).toBeInstanceOf(HTMLButtonElement);
  expect(button.tabIndex).toBe(0);
  button.focus();
  expect(document.activeElement).toBe(button);
  // Happy DOM dispatches key events without performing the native activation click.
  expect(fireEvent.keyDown(button, key)).toBe(true);
  if (key.code === "Enter") fireEvent.click(button, { detail: 0 });
  expect(fireEvent.keyUp(button, key)).toBe(true);
  if (key.code === "Space") fireEvent.click(button, { detail: 0 });
}

it("names the day button with both parts and updates its pressed state", () => {
  const onSelect = vi.fn();
  const { rerender } = render(<DayChip weekday="Mon" day="7" onSelect={onSelect} />);
  const button = screen.getByRole("button", { name: "Mon 7", pressed: false });
  expect(button.getAttribute("type")).toBe("button");
  fireEvent.click(button);
  expect(onSelect).toHaveBeenCalledOnce();
  rerender(<DayChip weekday="Mon" day="7" selected onSelect={onSelect} />);
  expect(screen.getByRole("button", { name: "Mon 7", pressed: true })).toBe(button);
});

it.each(activationKeys)("selects the day with $code", (key) => {
  const onSelect = vi.fn();
  render(<DayChip weekday="Mon" day="7" onSelect={onSelect} />);
  activateWithKeyboard(screen.getByRole("button", { name: "Mon 7" }), key);
  expect(onSelect).toHaveBeenCalledOnce();
});

it("leaves a day without a selection handler unchanged on activation", () => {
  const onSubmit = vi.fn();
  render(<form onSubmit={onSubmit}><DayChip weekday="Mon" day="7" /></form>);
  const button = screen.getByRole("button", { name: "Mon 7", pressed: false });
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: "Mon 7", pressed: false })).toBe(button);
  expect(onSubmit).not.toHaveBeenCalled();
});

it.each(["lavender", "peach", "mint"] as const)("shows the stat title and caption on a %s card", (tone) => {
  render(<StatCard icon="folder" tone={tone} title="Documents" caption="3 saved documents" />);
  const card = screen.getByText("Documents").closest(`.ui-stat-card--${tone}`);
  expect(card?.contains(screen.getByText("3 saved documents"))).toBe(true);
  expect(screen.queryByRole("button")).toBeNull();
});

it("makes the entire named list row clickable and hides its chevron from assistive technology", () => {
  const onClick = vi.fn();
  render(<ListRow icon="phone" tone="mint" title="Book an appointment" subtitle="Steve will phone for you" onClick={onClick} />);
  const row = screen.getByRole("button", { name: "Book an appointment Steve will phone for you" });
  expect(row.getAttribute("type")).toBe("button");
  expect(row.lastElementChild).toBeInstanceOf(SVGElement);
  expect(row.lastElementChild?.getAttribute("aria-hidden")).toBe("true");
  fireEvent.click(row);
  expect(onClick).toHaveBeenCalledOnce();
});

it.each(activationKeys)("activates the list row with $code", (key) => {
  const onClick = vi.fn();
  render(<ListRow icon="calendar" tone="lavender" title="Appointments" onClick={onClick} />);
  activateWithKeyboard(screen.getByRole("button", { name: "Appointments" }), key);
  expect(onClick).toHaveBeenCalledOnce();
});

it("shows a plain list row when it has no click handler", () => {
  render(<ListRow icon="calendar" tone="lavender" title="Appointments" />);
  expect(screen.getByText("Appointments")).toBeDefined();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

it("only renders a list row subtitle when it contains text", () => {
  const props = { icon: "calendar", tone: "lavender", title: "Appointments" } as const;
  const { rerender } = render(<ListRow {...props} subtitle="   " />);
  expect(screen.getByText("Appointments").nextElementSibling).toBeNull();
  rerender(<ListRow {...props} subtitle="Upcoming visits" />);
  expect(screen.getByText("Upcoming visits")).toBeDefined();
});

const emptyState = { icon: "folder", title: "No documents", description: "Your documents will appear here." } as const;

it("renders the empty-state heading at the given level, its description, and a working action", () => {
  const onAction = vi.fn();
  render(<EmptyState {...emptyState} level={4} actionLabel="Add a document" onAction={onAction} />);
  expect(screen.getByRole("heading", { level: 4, name: "No documents" })).toBeDefined();
  expect(screen.getByText("Your documents will appear here.")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Add a document" }));
  expect(onAction).toHaveBeenCalledOnce();
});

it.each([
  ["without action props", {}],
  ["without an action label", { onAction: vi.fn() }],
  ["with a blank action label", { actionLabel: " \t ", onAction: vi.fn() }],
  ["without an action handler", { actionLabel: "Add a document" }],
] as const)("shows no empty-state button %s", (_case, actionProps) => {
  render(<EmptyState {...emptyState} {...actionProps} />);
  expect(screen.getByRole("heading", { level: 2, name: "No documents" })).toBeDefined();
  expect(screen.queryByRole("button")).toBeNull();
});

const searchProps = { label: "Find a document", clearLabel: "Clear search" };

it("associates the search label with its controlled input and clears the value", () => {
  const onChange = vi.fn();
  function SearchExample() {
    const [value, setValue] = useState("");
    return (
      <SearchField {...searchProps} value={value} placeholder="Receipt" onChange={(nextValue) => {
        onChange(nextValue);
        setValue(nextValue);
      }} />
    );
  }
  const { container } = render(<SearchExample />);
  const input = screen.getByLabelText("Find a document");
  expect(input).toBe(screen.getByRole("searchbox", { name: "Find a document" }));
  expect(input).toBe(screen.getByPlaceholderText("Receipt"));
  expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

  fireEvent.change(input, { target: { value: "Report" } });
  expect(onChange).toHaveBeenLastCalledWith("Report");
  expect(input).toHaveProperty("value", "Report");
  const clear = screen.getByRole("button", { name: "Clear search" });
  clear.focus();
  fireEvent.click(clear);
  expect(onChange).toHaveBeenLastCalledWith("");
  expect(input).toHaveProperty("value", "");
  expect(document.activeElement).toBe(input);
  expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
});

it("submits on Enter and ignores other keys, repeated Enter, and composition", () => {
  const onSubmit = vi.fn();
  render(<SearchField {...searchProps} value="Report" onChange={vi.fn()} onSubmit={onSubmit} />);
  const input = screen.getByRole("searchbox");
  fireEvent.keyDown(input, { key: "a" });
  expect(fireEvent.keyDown(input, { key: "Enter", repeat: true })).toBe(false);
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(onSubmit).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(onSubmit).toHaveBeenCalledOnce();
});

const confirmationLabels = { confirmLabel: "Accept", declineLabel: "Decline" };

it("only labels the action group when the label contains text", () => {
  const props = { ...confirmationLabels, onConfirm: vi.fn(), onDecline: vi.fn() };
  const { rerender } = render(<ConfirmationActions {...props} label="   " />);
  expect(screen.getByRole("group").hasAttribute("aria-label")).toBe(false);
  rerender(<ConfirmationActions {...props} label="File permissions" />);
  expect(screen.getByRole("group").getAttribute("aria-label")).toBe("File permissions");
});

it("labels the action group and uses the matching handler for each button", () => {
  const onConfirm = vi.fn();
  const onDecline = vi.fn();
  render(<ConfirmationActions {...confirmationLabels} label="File permissions" onConfirm={onConfirm} onDecline={onDecline} />);
  const actions = within(screen.getByRole("group", { name: "File permissions" }));
  fireEvent.click(actions.getByRole("button", { name: "Accept" }));
  expect(onConfirm).toHaveBeenCalledOnce();
  expect(onDecline).not.toHaveBeenCalled();
  fireEvent.click(actions.getByRole("button", { name: "Decline" }));
  expect(onDecline).toHaveBeenCalledOnce();
  expect(onConfirm).toHaveBeenCalledOnce();
});

it.each([
  ["loading", { loading: true }, true],
  ["disabled", { disabled: true }, false],
] as const)("blocks both actions while %s and sets busy only when loading", (_state, props, busy) => {
  const onConfirm = vi.fn();
  const onDecline = vi.fn();
  render(<ConfirmationActions {...confirmationLabels} {...props} onConfirm={onConfirm} onDecline={onDecline} />);
  const group = screen.getByRole("group");
  expect(group.hasAttribute("aria-label")).toBe(false);
  const confirm = within(group).getByRole("button", { name: "Accept", busy });
  const decline = within(group).getByRole("button", { name: "Decline", busy: false });
  fireEvent.click(confirm);
  fireEvent.click(decline);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onDecline).not.toHaveBeenCalled();
  expect(confirm.hasAttribute("disabled")).toBe(true);
  expect(decline.hasAttribute("disabled")).toBe(true);
});
