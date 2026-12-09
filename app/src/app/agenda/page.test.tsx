// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTranslator, LocaleProvider, resolveLocale, type Locale } from "../../i18n";
import { readAgendaView } from "../../server/agenda/agenda-read.ts";
import { expectDemoTags } from "../../server/view-models/testing";
import type { AgendaAppointment, AgendaData, AgendaReminder } from "./agenda-data";
import AgendaPage from "./page";

const now = vi.hoisted(() => vi.fn<() => Promise<Date>>());
const preference = vi.hoisted(() => vi.fn<() => Locale | undefined>());
vi.mock("../../i18n/server", () => ({
  getLocale: async () => resolveLocale(preference()),
  getT: async () => createTranslator(resolveLocale(preference())),
}));
vi.mock("../../server/demo/demo-runtime.ts", () => ({ getDemoRuntime: () => ({ now }) }));
vi.mock("../../server/agenda/agenda-read.ts", async (original) => ({
  ...await original<typeof import("../../server/agenda/agenda-read.ts")>(),
  readAgendaView: vi.fn(),
}));

const alpha: AgendaAppointment = {
  id: "demo:alpha",
  practitionerName: "Dr Synthetic Alpha",
  specialty: "Médecine générale",
  startsAt: "2026-12-08T08:30:00Z",
  endsAt: "2026-12-08T09:00:00Z",
  location: { kind: "physical", address: "12 rue Synthétique\n75011 Paris" },
  source: "scripted",
};
const beta: AgendaAppointment = {
  id: "live-beta",
  practitionerName: "Dr Synthetic Beta",
  startsAt: "2026-12-09T23:30:00Z",
  endsAt: "2026-12-10T00:00:00Z",
  location: { kind: "remote" },
  source: "live",
};
const gamma: AgendaAppointment = {
  ...alpha,
  id: "next-week",
  practitionerName: "Dr Synthetic Gamma",
  startsAt: "2026-12-14T11:00:00Z",
  endsAt: "2026-12-14T11:30:00Z",
};
const sms: AgendaReminder = { appointmentId: alpha.id, channel: "sms", status: "scheduled", remindAt: "2026-12-07T17:00:00Z" };
const call: AgendaReminder = { appointmentId: beta.id, channel: "call", status: "scheduled", remindAt: "2026-12-08T08:00:00Z" };
const data: AgendaData = {
  appointments: [alpha, beta, gamma],
  reminders: [call, { ...sms, status: "sent", remindAt: "2026-12-06T09:00:00Z" }, sms],
  initialDay: "2026-12-07",
  calendarSync: { source: "scripted", state: "not-connected" },
};

const icsBody = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Synthetic visit\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
const fetchMock = vi.fn<typeof fetch>();
const createUrl = vi.fn<typeof URL.createObjectURL>();
const revokeUrl = vi.fn<typeof URL.revokeObjectURL>();
const downloads: { href: string; filename: string }[] = [];

beforeEach(() => {
  now.mockResolvedValue(new Date("2026-12-07T08:00:00+01:00"));
  preference.mockReset();
  vi.mocked(readAgendaView).mockReset().mockResolvedValue(data);
  fetchMock.mockReset().mockImplementation(async () => new Response(icsBody));
  createUrl.mockClear().mockReturnValue("blob:calendar");
  revokeUrl.mockClear();
  downloads.length = 0;
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(URL, "createObjectURL").mockImplementation(createUrl);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(revokeUrl);
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ href: this.href, filename: this.download });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mount(locale?: Locale, week?: string) {
  preference.mockReturnValue(locale);
  const page = await AgendaPage({ searchParams: Promise.resolve(week ? { week } : {}) });
  return render(<LocaleProvider locale={locale ?? "fr"}>{page}</LocaleProvider>);
}

function card(name: string) {
  const article = screen.getAllByRole("article").find((item) => within(item).queryByRole("heading", { name }));
  if (!article) throw new Error(`Missing appointment for ${name}`);
  return within(article);
}

function openExports() {
  fireEvent.click(screen.getByText("Ajouter au calendrier", { selector: "summary" }));
}

function exportButton(appointment = alpha) {
  return screen.getByRole("button", { name: `Ajouter au calendrier · ${appointment.practitionerName}` });
}

it("composes the French week, with Paris groups, the booking link, and one five-slot navigation", async () => {
  await mount();
  expect(readAgendaView).toHaveBeenCalledExactlyOnceWith({ now });
  expect(screen.getByRole("main").querySelectorAll("h1")).toHaveLength(1);
  expect(screen.getByRole("heading", { level: 1, name: "Agenda" })).toBeDefined();
  expect(screen.getByText(/^7.*13 décembre 2026$/)).toBeDefined();
  expect(screen.getByRole("figure", { name: "rendez-vous" }).textContent).toBe("2rendez-vous");
  const sheet = within(screen.getByRole("region", { name: "Rendez-vous de la semaine" }));
  expect(sheet.getByRole("heading", { level: 2, name: "Rendez-vous de la semaine" })).toBeDefined();
  expect(sheet.getAllByRole("heading", { level: 3 }).map((node) => node.textContent)).toEqual([
    "Mardi 8 décembre", "Jeudi 10 décembre",
  ]);
  expect(card(alpha.practitionerName).getByRole("heading", { level: 4, name: alpha.practitionerName })).toBeDefined();
  expect(card(alpha.practitionerName).getByText("12 rue Synthétique 75011 Paris")).toBeDefined();
  expect(card(alpha.practitionerName).getByText("09:30")).toBeDefined();
  expect(card(beta.practitionerName).getByText("00:30")).toBeDefined();
  expect(card(beta.practitionerName).getByText("Consultation en vidéo")).toBeDefined();
  expect(sheet.getByRole("link", { name: "Prendre rendez-vous Steve appelle pour toi" }).getAttribute("href")).toBe("/booking");
  expect(sheet.getByRole("link", { name: /Rappels et suivi/ }).getAttribute("href")).toBe("/reminders");
  expect(sheet.getByText("Synchronisation du calendrier · non connectée")).toBeDefined();
  const nav = within(screen.getByRole("navigation"));
  expect(nav.getAllByRole("link")).toHaveLength(5);
  expect(nav.getByRole("link", { name: "Agenda", current: "page" }).getAttribute("href")).toBe("/agenda");
  expect(nav.getByRole("link", { name: "Steve" }).getAttribute("href")).toBe("/chat?from=agenda");
});

it("marks appointment days and keeps the full list when selecting a populated or empty day", async () => {
  await mount();
  const week = within(screen.getByRole("list", { name: "Jours de la semaine" }));
  const buttons = week.getAllByRole("button");
  expect(buttons).toHaveLength(7);
  expect(buttons.filter((button) => button.querySelector(".ui-day-chip__dot"))).toEqual([
    week.getByRole("button", { name: "Mardi 8 décembre, 1 rendez-vous" }),
    week.getByRole("button", { name: "Jeudi 10 décembre, 1 rendez-vous" }),
  ]);
  expect(week.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("Lundi 7 décembre, aucun rendez-vous");
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  fireEvent.click(week.getByRole("button", { name: "Mardi 8 décembre, 1 rendez-vous" }));
  expect(week.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("Mardi 8 décembre, 1 rendez-vous");
  expect(scroll.mock.contexts[0]).toBe(screen.getAllByRole("article")[0]);
  fireEvent.click(week.getByRole("button", { name: "Mercredi 9 décembre, aucun rendez-vous" }));
  expect(week.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("Mercredi 9 décembre, aucun rendez-vous");
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.queryByRole("heading", { name: "Aucun rendez-vous cette semaine" })).toBeNull();
});

it("renders only the corresponding scheduled SMS and call reminders", async () => {
  await mount();
  expect(card(alpha.practitionerName).getByText("Rappel").parentElement?.textContent).toBe("Rappel · Aujourd’hui à 18:00");
  expect(card(beta.practitionerName).getByText("Rappel").parentElement?.textContent).toBe("Rappel · Demain à 09:00");
  expect(screen.getAllByText("Rappel")).toHaveLength(2);
});

it("omits a reminder line for sent reminders, other appointments, and missing reminders", async () => {
  vi.mocked(readAgendaView).mockResolvedValue({
    ...data,
    reminders: [{ ...sms, status: "sent" }, { ...call, appointmentId: gamma.id }],
  });
  await mount();
  expect(screen.queryByText("Rappel")).toBeNull();
});

it.each(["scripted", "live"] as const)("tags only the scripted appointment with %s calendar sync according to provenance", async (source) => {
  const calendarSync = { ...data.calendarSync, source };
  vi.mocked(readAgendaView).mockResolvedValue({ ...data, calendarSync });
  const { container } = await mount();
  expectDemoTags(container, [alpha, beta, { id: "calendar-sync", ...calendarSync }]);
  expect(container.querySelectorAll("[data-demo-tag]")).toHaveLength(source === "scripted" ? 2 : 1);
});

it("uses the English catalog and locale for dates, times, and provenance", async () => {
  await mount("en");
  expect(screen.getByRole("heading", { level: 1, name: "Calendar" })).toBeDefined();
  expect(screen.getByText(/^7.*13 December 2026$/)).toBeDefined();
  expect(screen.getByRole("heading", { level: 3, name: "Thursday 10 December" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Tuesday 8 December, 1 appointment" }).textContent?.trim()).toBe("Tue 8");
  expect(card(alpha.practitionerName).getByText("Reminder").parentElement?.textContent).toBe("Reminder · Today at 18:00");
  expect(card(beta.practitionerName).getByText("Reminder").parentElement?.textContent).toBe("Reminder · Tomorrow at 09:00");
  expect(card(beta.practitionerName).getByText("Video consultation")).toBeDefined();
  expect(screen.getAllByText("Demo")).toHaveLength(2);
});

it.each([
  ["fr", "Consultation en vidéo"],
  ["en", "Video consultation"],
] as const)("shows the directory specialty under the practitioner in %s and omits the line when missing", async (locale, remoteLabel) => {
  await mount(locale);
  const alphaHeading = card(alpha.practitionerName).getByRole("heading", { name: alpha.practitionerName });
  expect(alphaHeading.nextElementSibling?.textContent).toBe("Médecine générale");
  expect(alphaHeading.nextElementSibling?.nextElementSibling?.textContent).toBe("12 rue Synthétique\n75011 Paris");

  const betaHeading = card(beta.practitionerName).getByRole("heading", { name: beta.practitionerName });
  expect(betaHeading.nextElementSibling?.textContent).toBe(remoteLabel);
  expect(betaHeading.nextElementSibling?.nextElementSibling).toBeNull();
});

it("links to adjacent weeks and renders the requested week with its own count and appointments", async () => {
  const { unmount } = await mount();
  expect(screen.getByRole("link", { name: "Semaine précédente" }).getAttribute("href")).toBe("/agenda?week=2026-11-30");
  expect(screen.getByRole("link", { name: "Semaine suivante" }).getAttribute("href")).toBe("/agenda?week=2026-12-14");
  unmount();
  await mount("en", "2026-12-14");
  expect(screen.getByText(/^14.*20 December 2026$/)).toBeDefined();
  expect(screen.getByRole("figure", { name: "appointment" }).textContent).toBe("1appointment");
  expect(screen.getByRole("article").textContent).toContain(gamma.practitionerName);
  expect(screen.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("Monday 14 December, 1 appointment");
});

it("renders EmptyState and the booking link in an empty week", async () => {
  await mount("fr", "2026-11-30");
  expect(screen.getByRole("heading", { level: 3, name: "Aucun rendez-vous cette semaine" }).closest(".ui-empty-state")).not.toBeNull();
  expect(screen.getByRole("link", { name: /Prendre rendez-vous/ }).getAttribute("href")).toBe("/booking");
  expect(screen.queryByRole("article")).toBeNull();
  expect(screen.queryByText("Ajouter au calendrier", { selector: "summary" })).toBeNull();
});

it("falls back to the current Paris day and an empty week after a runtime read failure", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-06T23:30:00Z"));
  vi.mocked(readAgendaView).mockRejectedValue(new Error("down"));
  await mount();
  expect(screen.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("Lundi 7 décembre, aucun rendez-vous");
  expect(screen.getByRole("heading", { name: "Aucun rendez-vous cette semaine" })).toBeDefined();
  expect(screen.getByRole("link", { name: /Prendre rendez-vous/ })).toBeDefined();
});

it("downloads the exact ICS response for the encoded appointment id", async () => {
  await mount();
  openExports();
  expect(exportButton(beta)).toBeDefined();
  await act(async () => fireEvent.click(exportButton()));
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/agenda/demo%3Aalpha/ics");
  expect(downloads).toEqual([{ href: "blob:calendar", filename: "demo:alpha.ics" }]);
  const blob = createUrl.mock.calls[0]?.[0];
  if (!(blob instanceof Blob)) throw new Error("Missing calendar blob");
  expect(blob.type).toBe("text/calendar;charset=utf-8");
  expect(await blob.text()).toBe(icsBody);
  expect(revokeUrl).toHaveBeenCalledExactlyOnceWith("blob:calendar");
});

it.each([201, 503, "offline"])("announces an export error for %s without downloading", async (result) => {
  if (typeof result === "number") fetchMock.mockResolvedValue(new Response(icsBody, { status: result }));
  else fetchMock.mockRejectedValue(new Error(result));
  await mount();
  openExports();
  await act(async () => fireEvent.click(exportButton()));
  expect(screen.getByRole("alert").textContent).toBe("Impossible de créer le fichier .ics pour le moment.");
  expect(createUrl).not.toHaveBeenCalled();
});

function deferExports() {
  const pending: ((response: Response) => void)[] = [];
  fetchMock.mockImplementation(() => new Promise<Response>((resolve) => pending.push(resolve)));
  return async (index: number, response: Response) => {
    const resolve = pending[index];
    if (!resolve) throw new Error("No pending ICS request");
    await act(async () => resolve(response));
  };
}

it.each(["day selection", "week navigation", "unmount"])("ignores an export response after %s", async (transition) => {
  const reply = deferExports();
  const { unmount } = await mount();
  openExports();
  fireEvent.click(exportButton());
  if (transition === "day selection") {
    fireEvent.click(screen.getByRole("button", { name: "Mercredi 9 décembre, aucun rendez-vous" }));
  } else if (transition === "week navigation") {
    const next = screen.getByRole("link", { name: "Semaine suivante" });
    next.addEventListener("click", (event) => event.preventDefault(), { once: true });
    fireEvent.click(next);
  } else {
    unmount();
  }
  await reply(0, new Response(icsBody));
  expect(createUrl).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["Semaine précédente", "Semaine suivante"])("keeps a pending export on modified clicks of %s", async (name) => {
  const reply = deferExports();
  await mount();
  openExports();
  fireEvent.click(exportButton());
  const link = screen.getByRole("link", { name });
  link.addEventListener("click", (event) => event.preventDefault());
  for (const click of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    fireEvent.click(link, click);
  }
  await reply(0, new Response(icsBody));
  expect(downloads).toHaveLength(1);
});

it("only downloads the latest export when two responses resolve out of order", async () => {
  const reply = deferExports();
  await mount();
  openExports();
  fireEvent.click(exportButton());
  fireEvent.click(exportButton(beta));
  await reply(1, new Response("second"));
  await reply(0, new Response("first"));
  expect(downloads).toEqual([{ href: "blob:calendar", filename: "live-beta.ics" }]);
  expect(createUrl).toHaveBeenCalledTimes(1);
});

it("ignores a stale export error after a newer export succeeds", async () => {
  const reply = deferExports();
  await mount();
  openExports();
  fireEvent.click(exportButton());
  fireEvent.click(exportButton(beta));
  await reply(1, new Response(icsBody));
  await reply(0, new Response("", { status: 503 }));
  expect(downloads).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});
