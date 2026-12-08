// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../../i18n";
import type { SendOutcome } from "./send-outcome";

const send = vi.hoisted(() => vi.fn<(input: unknown) => Promise<SendOutcome>>());
vi.mock("./actions", () => ({ sendDocumentAction: send }));

import { DocumentSendFlow } from "./document-send";

const recipients = [{ id: "a", label: "Dr Alpha" }, { id: "b", label: "Dr Beta" }];
const sentAt = "2026-12-01T10:30:00.000Z";
let uuid = 0;
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
beforeEach(() => {
  uuid = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++uuid).padStart(12, "0")}`);
  send.mockResolvedValue({ status: "sent", deduplicated: false, sentAt });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); send.mockReset(); });

const view = (documentId = "doc-1") => render(
  <LocaleProvider locale="en"><DocumentSendFlow documentId={documentId} documentName="report.pdf" recipients={recipients} /></LocaleProvider>,
);
const pick = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const next = () => fireEvent.click(screen.getByRole("button", { name: "Continue" }));
const confirm = () => fireEvent.click(screen.getByRole("button", { name: "Confirm and send" }));
const region = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>("[aria-live]");
  if (found === null) throw new Error("no result region");
  return found;
};
const settled = () => waitFor(() => expect(region().getAttribute("aria-busy")).toBe("false"));

it("sends nothing before the confirm click and names document, recipient and a health warning", () => {
  view();
  expect(screen.queryByRole("textbox")).toBeNull();
  pick("Dr Alpha");
  next();
  expect(screen.getByText("report.pdf")).toBeTruthy();
  expect(screen.getByText("Dr Alpha")).toBeTruthy();
  expect(screen.getByRole("note").textContent).toContain("health information");
  expect(send).not.toHaveBeenCalled();
});

it("cancel goes back to the recipient step", () => {
  view();
  pick("Dr Alpha"); next();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  expect(send).not.toHaveBeenCalled();
});

it("shows the Demo tag only inside the result region, focuses the heading, and offers no second send", async () => {
  view();
  expect(region().getAttribute("aria-busy")).toBe("false");
  expect(document.body.textContent).not.toContain("Demo");
  pick("Dr Alpha"); next(); confirm();
  await waitFor(() => expect(within(region()).getByText("Document sent")).toBeTruthy());
  await settled();
  expect(send).toHaveBeenCalledWith({ requestId: uid(1), documentId: "doc-1", recipientId: "a", confirmed: true });
  expect(within(region()).getByText("Demo")).toBeTruthy();
  expect(document.body.textContent?.match(/Demo/g)).toHaveLength(1);
  expect(region().textContent).toContain("Dec 1, 2026, 11:30");
  expect(document.activeElement).toBe(region().querySelector("[tabindex='-1']"));
  expect(screen.queryByRole("button", { name: "Confirm and send" })).toBeNull();
});

it("says already sent when deduplicated", async () => {
  send.mockResolvedValue({ status: "sent", deduplicated: true, sentAt });
  view();
  pick("Dr Alpha"); next(); confirm();
  await waitFor(() => expect(region().textContent).toContain("already sent"));
});

it("retries with the same request id on a retryable error only", async () => {
  send.mockResolvedValueOnce({ status: "retryable" });
  view();
  pick("Dr Alpha"); next(); confirm();
  const retry = await screen.findByRole("button", { name: "Try again" });
  await settled();
  fireEvent.click(retry);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[0]?.[0]).toMatchObject({ requestId: uid(1) });
  expect(send.mock.calls[1]?.[0]).toMatchObject({ requestId: uid(1) });
  expect(uuid).toBe(1);
});

it("offers no retry on a terminal error", async () => {
  send.mockResolvedValue({ status: "terminal" });
  view();
  pick("Dr Alpha"); next(); confirm();
  await screen.findByText("This document cannot be sent.");
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("a new recipient or a cancel makes a new request id", async () => {
  send.mockResolvedValue({ status: "retryable" });
  view();
  pick("Dr Alpha"); next(); confirm();
  await screen.findByRole("button", { name: "Try again" });
  await settled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  pick("Dr Beta"); next(); confirm();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls[1]?.[0]).toMatchObject({ requestId: uid(2), recipientId: "b" });
});

it("a double click sends once", async () => {
  let release: (value: SendOutcome) => void = () => undefined;
  send.mockReturnValue(new Promise((resolve) => { release = resolve; }));
  view();
  pick("Dr Alpha"); next();
  const button = screen.getByRole("button", { name: "Confirm and send" });
  fireEvent.click(button); fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(1);
  await act(async () => release({ status: "sent", deduplicated: false, sentAt }));
});

it("two clicks in one batch send once, even before React disables the button", async () => {
  let release: (value: SendOutcome) => void = () => undefined;
  send.mockReturnValue(new Promise((resolve) => { release = resolve; }));
  view();
  pick("Dr Alpha"); next();
  const button = screen.getByRole("button", { name: "Confirm and send" });
  act(() => { button.click(); button.click(); });
  expect(send).toHaveBeenCalledTimes(1);
  await act(async () => release({ status: "sent", deduplicated: false, sentAt }));
});

it("after a sent result the confirmation panel is gone and the result heading stays", async () => {
  view();
  pick("Dr Alpha"); next();
  expect(screen.getByRole("note")).toBeTruthy();
  confirm();
  await waitFor(() => expect(within(region()).getByRole("heading", { name: "Document sent" })).toBeTruthy());
  await settled();
  expect(screen.queryByRole("note")).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm and send" })).toBeNull();
  expect(screen.queryAllByRole("radio")).toHaveLength(0);
});

it("resets when the document changes", () => {
  const { rerender } = view();
  pick("Dr Alpha"); next();
  rerender(<LocaleProvider locale="en"><DocumentSendFlow documentId="doc-2" documentName="b.pdf" recipients={recipients} /></LocaleProvider>);
  expect(screen.getAllByRole("radio")).toHaveLength(2);
});

it("a randomUUID failure gives a terminal outcome and does not lock the flow", async () => {
  vi.spyOn(crypto, "randomUUID").mockImplementationOnce(() => { throw new Error("no crypto"); });
  view();
  pick("Dr Alpha"); next(); confirm();
  await waitFor(() => expect(within(region()).getByText("This document cannot be sent.")).toBeTruthy());
  expect(send).not.toHaveBeenCalled();
});
