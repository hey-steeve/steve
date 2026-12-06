// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { DocumentSend } from "./index";

afterEach(cleanup);

const labels = {
  title: "Send", recipients: "Recipient", next: "Continue", confirmTitle: "Check", document: "Document", recipient: "To",
  warning: "Health data.", confirm: "Confirm and send", cancel: "Cancel", retry: "Retry",
};
const base: ComponentProps<typeof DocumentSend> = {
  labels, documentName: "report.pdf", recipients: [{ id: "a", label: "Dr Alpha" }], step: "confirm", selectedId: "a",
  pending: false, result: undefined, resultRef: { current: null },
  onSelect: () => undefined, onNext: () => undefined, onConfirm: () => undefined, onCancel: () => undefined, onRetry: () => undefined,
};
const view = (props: Partial<ComponentProps<typeof DocumentSend>> = {}) =>
  render(<LocaleProvider locale="en"><DocumentSend {...base} {...props} /></LocaleProvider>);
const region = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>("[aria-live]");
  if (found === null) throw new Error("no result region");
  return found;
};

it("pending: the region is busy and confirm is disabled", () => {
  view({ pending: true });
  expect(region().getAttribute("aria-busy")).toBe("true");
  expect(screen.getByRole("button", { name: /Confirm and send/ }).hasAttribute("disabled")).toBe(true);
});

it("sent: the Demo tag sits inside the live region", () => {
  view({ step: "done", result: { title: "Document sent", source: "scripted" } });
  expect(within(region()).getByText("Demo")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Confirm and send" })).toBeNull();
});

it("retryable: Retry and Cancel, no confirm", () => {
  const onRetry = vi.fn();
  view({ result: { title: "Not sent", retryable: true }, onRetry });
  expect(screen.queryByRole("button", { name: "Confirm and send" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
});

it("terminal: one Cancel button, no confirm and no retry", () => {
  const onCancel = vi.fn();
  view({ result: { title: "Cannot be sent" }, onCancel });
  expect(screen.queryByRole("button", { name: "Confirm and send" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole("button", { name: "Cancel" })).toHaveLength(1);
});

it("shows the Demo tag only for a scripted result", () => {
  view({ result: { title: "Cannot be sent" } });
  expect(screen.queryByText("Demo")).toBeNull();
  cleanup();
  view({ result: { title: "Not sent", retryable: true } });
  expect(screen.queryByText("Demo")).toBeNull();
  cleanup();
  view({ step: "done", result: { title: "Document sent", source: "scripted" } });
  expect(screen.getAllByText("Demo")).toHaveLength(1);
});
