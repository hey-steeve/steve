// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTranslator, LocaleProvider, resolveLocale, type Locale } from "../../i18n";
import { readRemindersView } from "../../server/reminders/reminders-read.ts";
import type { ReminderItem } from "../../server/reminders/reminders-read.ts";
import { expectDemoTags } from "../../server/view-models/testing";
import RemindersPage from "./page";

const preference = vi.hoisted(() => vi.fn<() => Locale | undefined>());
const actions = vi.hoisted(() => ({ answerFollowUp: vi.fn(), advanceDemoClock: vi.fn() }));
vi.mock("../../i18n/server", () => ({
  getLocale: async () => resolveLocale(preference()),
  getT: async () => createTranslator(resolveLocale(preference())),
}));
vi.mock("../../server/demo/demo-runtime.ts", () => ({ getDemoRuntime: () => ({}) }));
vi.mock("../../server/reminders/reminders-read.ts", () => ({ readRemindersView: vi.fn() }));
vi.mock("./actions", () => actions);

const base = {
  source: "scripted" as const,
  practitionerName: "Dr Synthetic Alpha",
  startsAt: "2026-12-08T10:00:00+01:00",
  endsAt: "2026-12-08T10:30:00+01:00",
  reminder: { notificationId: "n-r", dueAt: "2026-12-08T09:00:00+01:00", channel: "sms" as const, status: "scheduled" as const },
};
const upcoming: ReminderItem = { ...base, appointmentId: "demo-apt-1", followUp: "upcoming", doneQuestion: { notificationId: "n-q", dueAt: base.endsAt, state: "pending" } };
const awaiting: ReminderItem = { ...base, appointmentId: "demo-apt-2", followUp: "awaiting-answer", doneQuestion: { notificationId: "n-q2", dueAt: base.endsAt, state: "sent" } };
const answered: ReminderItem = { ...base, appointmentId: "demo-apt-3", followUp: "done", doneQuestion: { notificationId: "n-q3", dueAt: base.endsAt, state: "answered", answer: "done" } };

beforeEach(() => {
  preference.mockReturnValue(undefined);
  actions.answerFollowUp.mockReset();
  actions.advanceDemoClock.mockReset();
});
afterEach(cleanup);

async function renderPage(items: readonly ReminderItem[], locale: Locale = "fr") {
  vi.mocked(readRemindersView).mockResolvedValue({ status: "ok", now: "2026-12-06T10:00:00Z", items });
  preference.mockReturnValue(locale);
  const ui = await RemindersPage();
  const wrap = (node: ReactElement) => <LocaleProvider locale={locale}>{node}</LocaleProvider>;
  return render(wrap(ui));
}

it("renders the French items with Demo tags, one h1, status and follow-up lines", async () => {
  const { container } = await renderPage([upcoming, awaiting, answered]);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Rappels");
  expect(screen.getAllByText(/Rappel par SMS · Programmé/)).toHaveLength(3);
  expect(screen.getByText("Je te demanderai après le rendez-vous.")).toBeDefined();
  expect(screen.getByText("Tu as répondu : c’est fait.")).toBeDefined();
  expectDemoTags(container, [upcoming, awaiting, answered].map((item) => ({ id: item.appointmentId, source: item.source })));
  expectDemoTags(container, [{ id: "advance-clock", source: "scripted" }, { id: "follow-up-demo-apt-1", source: "scripted" }]);
  expect(screen.getByRole("link", { name: "Retour à l’agenda" }).getAttribute("href")).toBe("/agenda");
});

it("renders English strings", async () => {
  await renderPage([upcoming], "en");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Reminders");
  expect(screen.getByText(/Text reminder · Scheduled/)).toBeDefined();
  expect(screen.getByText("I will ask you after the appointment.")).toBeDefined();
  expect(screen.getByRole("button", { name: "Skip ahead" })).toBeDefined();
});

it("renders the empty and error states", async () => {
  await renderPage([]);
  expect(screen.getByText("Aucun rappel pour l’instant")).toBeDefined();
  cleanup();
  vi.mocked(readRemindersView).mockResolvedValue({ status: "error" });
  render(await RemindersPage());
  expect(screen.getByText("Impossible d’afficher tes rappels")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Avancer le temps" })).toBeNull();
});

it("answers the follow-up in one tap and shows the recorded answer", async () => {
  actions.answerFollowUp.mockResolvedValue({ status: "answered", followUp: "done" });
  await renderPage([awaiting]);
  expect(screen.getByText("C’est fait ?")).toBeDefined();
  expect(screen.getByRole("button", { name: "Pas encore" })).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Oui, c’est fait" }));
  await waitFor(() => expect(screen.getByText("Tu as répondu : c’est fait.")).toBeDefined());
  expect(actions.answerFollowUp).toHaveBeenCalledWith("n-q2", "done");
  expect(screen.queryByRole("button", { name: "Oui, c’est fait" })).toBeNull();
});

it("shows an alert when the answer fails", async () => {
  actions.answerFollowUp.mockResolvedValue({ status: "error" });
  await renderPage([awaiting]);
  fireEvent.click(screen.getByRole("button", { name: "Pas encore" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Impossible d’enregistrer ta réponse."));
});

it.each([
  [{ status: "dispatched", sent: 1 }, "status", "Le temps avance, les rappels dus sont envoyés."],
  [{ status: "nothing-due" }, "status", "Rien à envoyer pour le moment."],
  [{ status: "error" }, "alert", "Impossible d’avancer le temps."],
] as const)("shows the advance result %j", async (outcome, role, text) => {
  actions.advanceDemoClock.mockResolvedValue(outcome);
  await renderPage([upcoming]);
  fireEvent.click(screen.getByRole("button", { name: "Avancer le temps" }));
  await waitFor(() => expect(within(document.body).getByRole(role).textContent).toBe(text));
});

it("shows the reminder controls only for a scheduled reminder, and the clock only with items", async () => {
  const sent: ReminderItem = { ...answered, reminder: { ...base.reminder, status: "sent" } };
  await renderPage([upcoming, sent]);
  expect(screen.getAllByRole("button", { name: "Modifier le rappel" })).toHaveLength(1);
  cleanup();
  await renderPage([]);
  expect(screen.queryByRole("button", { name: "Avancer le temps" })).toBeNull();
});

it("labels a sent reminder Envoyé, not Programmé", async () => {
  const sent: ReminderItem = { ...answered, reminder: { ...base.reminder, status: "sent" } };
  await renderPage([sent]);
  expect(screen.getByText(/Rappel par SMS · Envoyé/)).toBeDefined();
  expect(screen.queryByText(/Programmé/)).toBeNull();
});

it("shows the recorded not-done answer from the action outcome", async () => {
  actions.answerFollowUp.mockResolvedValue({ status: "answered", followUp: "not-done" });
  await renderPage([awaiting]);
  fireEvent.click(screen.getByRole("button", { name: "Pas encore" }));
  await waitFor(() => expect(screen.getByText("Tu as répondu : pas encore.")).toBeDefined());
});
