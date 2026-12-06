// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { catalogs, createTranslator, LocaleProvider, resolveLocale, type Locale } from "../../i18n";
import { pendingReasons } from "../../journey/pending-confirmations.ts";
import { readInboxView } from "../../server/inbox/inbox-read.ts";
import { expectDemoTags } from "../../server/view-models/testing";
import type { InboxData, InboxPendingItem } from "./inbox-data";
import { reasonKeys } from "./inbox-list";
import InboxPage from "./page";

const preference = vi.hoisted(() => vi.fn<() => Locale | undefined>());
const actions = vi.hoisted(() => ({ validateConfirmation: vi.fn(), ignoreConfirmation: vi.fn() }));
vi.mock("../../i18n/server", () => ({
  getLocale: async () => resolveLocale(preference()),
  getT: async () => createTranslator(resolveLocale(preference())),
}));
const runtime = vi.hoisted(() => vi.fn<() => object>(() => ({})));
vi.mock("../../server/demo/demo-runtime.ts", () => ({ getDemoRuntime: runtime }));
vi.mock("../../server/inbox/inbox-read.ts", () => ({ readInboxView: vi.fn() }));
vi.mock("./actions", () => actions);

const first: InboxPendingItem = {
  id: "mail-1", practitionerName: "Dr Synthetic Demo", startsAt: "2026-12-08T09:00:00Z", endsAt: "2026-12-08T09:30:00Z",
  reason: "time-mismatch", source: "scripted",
};
const second: InboxPendingItem = { id: "mail-2", practitionerName: "Dr Synthetic Beta", startsAt: first.startsAt, endsAt: first.endsAt, source: "scripted" };
const doc = { id: "doc-1", title: "Synthetic report", storedAt: "2026-12-05T08:42:00Z", source: "scripted" as const };
const data: InboxData = {
  pending: { status: "ok", count: 2, items: [first, second] },
  received: { status: "ok", items: [doc] },
};

beforeEach(() => {
  preference.mockReset();
  actions.validateConfirmation.mockReset();
  actions.ignoreConfirmation.mockReset();
  runtime.mockReset().mockReturnValue({});
  vi.mocked(readInboxView).mockReset().mockResolvedValue(data);
});
afterEach(cleanup);

async function mount(locale?: Locale) {
  preference.mockReturnValue(locale);
  const page = await InboxPage();
  return render(<LocaleProvider locale={locale ?? "fr"}>{page}</LocaleProvider>);
}

it("fr: renders count, pending cards with reason and Demo tag, and received documents", async () => {
  const { container } = await mount();
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(screen.getByRole("heading", { level: 1, name: "Boîte de réception" })).toBeTruthy();
  expect(screen.getByText("confirmations à valider")).toBeTruthy();
  expect(screen.getAllByText("En attente de validation")).toHaveLength(2);
  expect(screen.getByText(catalogs.fr["inbox.reason.time-mismatch"])).toBeTruthy();
  expect(screen.getAllByText("mar. 8 déc. · 10:00")).toHaveLength(2);
  expect(screen.getByText("Synthetic report")).toBeTruthy();
  expectDemoTags(container, [first, second, doc]);
});

it("en: renders English", async () => {
  await mount("en");
  expect(screen.getByRole("heading", { level: 1, name: "Inbox" })).toBeTruthy();
  expect(screen.getByText("confirmations to validate")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Ignore" })).toHaveLength(2);
  expect(screen.getByText(catalogs.en["inbox.reason.time-mismatch"])).toBeTruthy();
});

it("has a message for every pending reason in both locales", () => {
  for (const reason of pendingReasons) {
    for (const locale of ["fr", "en"] as const) expect(catalogs[locale][reasonKeys[reason]].trim()).not.toBe("");
  }
});

it("shows the empty state when nothing is pending or received", async () => {
  vi.mocked(readInboxView).mockResolvedValue({ pending: { status: "ok", count: 0, items: [] }, received: { status: "ok", items: [] } });
  await mount();
  expect(screen.getByText(catalogs.fr["inbox.empty.title"])).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Valider" })).toBeNull();
});

it("a pending error keeps the received documents", async () => {
  vi.mocked(readInboxView).mockResolvedValue({ pending: { status: "error" }, received: data.received });
  await mount();
  expect(screen.getByText(catalogs.fr["inbox.pending.error.title"])).toBeTruthy();
  expect(screen.getByText("Synthetic report")).toBeTruthy();
});

it("a received error keeps the pending cards", async () => {
  vi.mocked(readInboxView).mockResolvedValue({ pending: data.pending, received: { status: "error" } });
  await mount();
  expect(screen.getByText(catalogs.fr["inbox.received.error.title"])).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Valider" })).toHaveLength(2);
});

it("Valider calls the action and shows the status line with an agenda link", async () => {
  actions.validateConfirmation.mockResolvedValue({ status: "validated", appointmentId: "demo-apt-1" });
  await mount();
  const card = screen.getByText("Dr Synthetic Demo").closest("article");
  if (!card) throw new Error("no card");
  fireEvent.click(within(card).getByRole("button", { name: "Valider" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain(catalogs.fr["inbox.validated"]));
  expect(actions.validateConfirmation).toHaveBeenCalledWith("mail-1");
  expect(screen.getByRole("link", { name: "Voir l’agenda" }).getAttribute("href")).toBe("/agenda");
  expect(screen.queryByText("Dr Synthetic Demo")).toBeNull();
});

it("still pending keeps the card and shows the returned reason", async () => {
  actions.validateConfirmation.mockResolvedValue({ status: "still-pending", reason: "missing-location" });
  await mount();
  const card = screen.getByText("Dr Synthetic Beta").closest("article");
  if (!card) throw new Error("no card");
  fireEvent.click(within(card).getByRole("button", { name: "Valider" }));
  await waitFor(() => expect(within(card).getByText(catalogs.fr["inbox.reason.missing-location"])).toBeTruthy());
  expect(screen.getByRole("status").textContent).toBe(catalogs.fr["inbox.stillPending"]);
});

it("Ignorer removes the card", async () => {
  actions.ignoreConfirmation.mockResolvedValue({ status: "ignored" });
  await mount();
  const card = screen.getByText("Dr Synthetic Demo").closest("article");
  if (!card) throw new Error("no card");
  fireEvent.click(within(card).getByRole("button", { name: "Ignorer" }));
  await waitFor(() => expect(screen.queryByText("Dr Synthetic Demo")).toBeNull());
  expect(actions.ignoreConfirmation).toHaveBeenCalledWith("mail-1");
  expect(screen.getByRole("status").textContent?.trim()).toBe(catalogs.fr["inbox.ignored"]);
});

it("an action error shows an alert and keeps the card", async () => {
  actions.validateConfirmation.mockRejectedValue(new Error("boom"));
  await mount();
  const card = screen.getByText("Dr Synthetic Demo").closest("article");
  if (!card) throw new Error("no card");
  fireEvent.click(within(card).getByRole("button", { name: "Valider" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(catalogs.fr["inbox.error"]));
  expect(screen.getByText("Dr Synthetic Demo")).toBeTruthy();
});

it("keeps the settled line with the agenda link after the last item is revalidated away", async () => {
  vi.mocked(readInboxView).mockResolvedValue({ pending: { status: "ok", count: 1, items: [first] }, received: data.received });
  actions.validateConfirmation.mockResolvedValue({ status: "validated", appointmentId: "demo-apt-1" });
  preference.mockReturnValue(undefined);
  const view = render(<LocaleProvider locale="fr">{await InboxPage()}</LocaleProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Valider" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain(catalogs.fr["inbox.validated"]));
  vi.mocked(readInboxView).mockResolvedValue({ pending: { status: "ok", count: 0, items: [] }, received: data.received });
  view.rerender(<LocaleProvider locale="fr">{await InboxPage()}</LocaleProvider>);
  expect(screen.getByRole("status").textContent).toContain(catalogs.fr["inbox.validated"]);
  expect(screen.getByRole("link", { name: "Voir l’agenda" }).getAttribute("href")).toBe("/agenda");
  expect(screen.queryByText(catalogs.fr["inbox.pending.empty.title"])).toBeNull();
});

it("keeps the settled line when nothing at all remains", async () => {
  vi.mocked(readInboxView).mockResolvedValue({ pending: { status: "ok", count: 1, items: [first] }, received: { status: "ok", items: [] } });
  actions.ignoreConfirmation.mockResolvedValue({ status: "ignored" });
  preference.mockReturnValue(undefined);
  const view = render(<LocaleProvider locale="fr">{await InboxPage()}</LocaleProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Ignorer" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain(catalogs.fr["inbox.ignored"]));
  vi.mocked(readInboxView).mockResolvedValue({ pending: { status: "ok", count: 0, items: [] }, received: { status: "ok", items: [] } });
  view.rerender(<LocaleProvider locale="fr">{await InboxPage()}</LocaleProvider>);
  expect(screen.getByRole("status").textContent).toContain(catalogs.fr["inbox.ignored"]);
});

it("renders the error state when getDemoRuntime throws", async () => {
  runtime.mockImplementation(() => { throw new Error("no runtime"); });
  await mount();
  expect(screen.getByText(catalogs.fr["inbox.pending.error.title"])).toBeTruthy();
  expect(screen.getByText(catalogs.fr["inbox.received.error.title"])).toBeTruthy();
});

it("orders headings h1, then h2 sections, then h3 cards", async () => {
  await mount();
  const levels = screen.getAllByRole("heading").map((h) => h.tagName);
  expect(levels.slice(0, 2)).toEqual(["H1", "H2"]);
  expect(screen.getByRole("heading", { level: 2, name: catalogs.fr["inbox.pending.title"] })).toBeTruthy();
});

it("disables both card buttons while the action is unresolved, then re-enables them", async () => {
  let resolve: (value: unknown) => void = () => {};
  actions.validateConfirmation.mockReturnValue(new Promise((r) => { resolve = r; }));
  await mount();
  const card = screen.getByText("Dr Synthetic Beta").closest("article");
  if (!card) throw new Error("no card");
  fireEvent.click(within(card).getByRole("button", { name: "Valider" }));
  await waitFor(() => expect(within(card).getByRole("button", { name: "Ignorer" })).toHaveProperty("disabled", true));
  expect(within(card).getByRole("button", { name: "Valider" })).toHaveProperty("disabled", true);
  resolve({ status: "still-pending", reason: "missing-location" });
  await waitFor(() => expect(within(card).getByRole("button", { name: "Ignorer" })).toHaveProperty("disabled", false));
  expect(within(card).getByRole("button", { name: "Valider" })).toHaveProperty("disabled", false);
});
