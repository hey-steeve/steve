// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTranslator, LocaleProvider, type Locale } from "../../i18n";
import { getLocale, getT } from "../../i18n/server";
import { resolvePractitionerSelection, searchBookingPractitioners, type BookingPractitioner } from "../../server/booking/practitioners";
import { expectDemoTags } from "../../server/view-models/testing";
import BookingLoading from "./loading";
import BookingPage from "./page";

vi.mock("../../i18n/server", () => ({ getLocale: vi.fn(), getT: vi.fn() }));
vi.mock("./actions", () => ({ bookPractitionerAction: vi.fn() }));
vi.mock("../../server/booking/practitioners", () => ({
  resolvePractitionerSelection: vi.fn(),
  searchBookingPractitioners: vi.fn(),
}));

const search = vi.mocked(searchBookingPractitioners);
const resolve = vi.mocked(resolvePractitionerSelection);
const filters = { specialty: "généraliste", postalCode: "75011" };
const searchHref = "/booking?specialty=g%C3%A9n%C3%A9raliste&postalCode=75011";
const demo: BookingPractitioner = {
  source: "scripted",
  rpps: "10000000001",
  firstName: "Camille",
  lastName: "Lunéval",
  specialtyCode: "SM54",
  specialtyLabel: "Médecine générale",
  conventionnement: "secteur-2-optam",
  address: { line: "1 rue des Nuages Mauves", city: "Paris", postalCode: "75011" },
  phone: "00 00 00 00 01",
};
const live: BookingPractitioner = {
  ...demo, rpps: "10000000002", firstName: "Noé", lastName: "Brumelac", source: "live", distanceKm: 1.5,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getT).mockResolvedValue(createTranslator("fr"));
  vi.mocked(getLocale).mockResolvedValue("fr");
});

afterEach(cleanup);

async function renderBooking(params?: Record<string, string | string[]>, locale: Locale = "fr") {
  vi.mocked(getT).mockResolvedValue(createTranslator(locale));
  vi.mocked(getLocale).mockResolvedValue(locale);
  const children = await BookingPage(params ? { searchParams: Promise.resolve(params) } : {});
  return render(createElement(LocaleProvider, { locale, children }));
}

function expectStep(current: 1 | 2) {
  const progress = screen.getByRole("progressbar");
  expect(progress.getAttribute("aria-valuenow")).toBe(String(current));
  expect(progress.getAttribute("aria-valuemax")).toBe("2");
}

it("starts at step one with a GET form and does not search before submission", async () => {
  await renderBooking();
  expect(screen.getByRole("heading", { name: "Prendre rendez-vous", level: 1 })).toBeDefined();
  expectStep(1);
  const form = screen.getByRole("search");
  expect(form).toBeInstanceOf(HTMLFormElement);
  expect(form.getAttribute("action")).toBe("/booking");
  expect(form.getAttribute("method") ?? "get").toBe("get");
  expect(within(form).getByRole("searchbox", { name: "Spécialité" }).getAttribute("name")).toBe("specialty");
  const postcode = within(form).getByRole("textbox", { name: "Code postal" });
  expect(postcode.getAttribute("name")).toBe("postalCode");
  expect(postcode.getAttribute("pattern")).toBe("[0-9]{5}");
  expect(within(form).getByRole("button", { name: "Rechercher" }).getAttribute("type")).toBe("submit");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(search).not.toHaveBeenCalled();
  expect(resolve).not.toHaveBeenCalled();
});

it("renders result rows with RPPS links, retained search fields, and source-specific Demo tags", async () => {
  search.mockResolvedValue({ kind: "results", practitioners: [demo, live] });
  const { container } = await renderBooking(filters);
  expect(search).toHaveBeenCalledExactlyOnceWith(filters);
  expect(within(screen.getByRole("search")).getByRole("searchbox").getAttribute("value")).toBe(filters.specialty);
  expect(screen.getByRole("textbox", { name: "Code postal" }).getAttribute("value")).toBe(filters.postalCode);
  const results = within(screen.getByRole("list", { name: "Praticiens trouvés" }));
  const rppsLink = (rpps: string) => `/booking?practitioner=${rpps}&specialty=g%C3%A9n%C3%A9raliste&postalCode=75011`;
  expect(results.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    rppsLink(demo.rpps), rppsLink(live.rpps),
  ]);
  expect(results.getByRole("link", { name: /Camille Lunéval/ }).textContent).toContain("Médecine générale · 75011 Paris");
  expect(results.getByRole("link", { name: /Noé Brumelac/ }).textContent).toMatch(/1,5\s+km/);
  expectDemoTags(container, [demo, live].map(({ rpps, source }) => ({ id: rpps, source })));
});

it("suggests another postcode when the search is empty", async () => {
  search.mockResolvedValue({ kind: "empty" });
  await renderBooking(filters);
  expect(screen.getByRole("heading", { name: "Aucun praticien trouvé" })).toBeDefined();
  expect(screen.getByText("Essaie un autre code postal.")).toBeDefined();
  expect(screen.queryByRole("list")).toBeNull();
});

it("shows inline guidance for an unrecognized specialty", async () => {
  search.mockResolvedValue({ kind: "invalid" });
  await renderBooking({ ...filters, specialty: "spécialité inconnue" });
  expect(within(screen.getByRole("search")).getByRole("alert").textContent).toBe(
    "Indique une spécialité de l’annuaire et un code postal à 5 chiffres.",
  );
});

it("shows inline guidance for a malformed postcode without searching", async () => {
  await renderBooking({ ...filters, postalCode: "7501" });
  expect(within(screen.getByRole("search")).getByRole("alert")).toBeDefined();
  expect(search).not.toHaveBeenCalled();
});

it.each([
  ["rate-limited", "L’annuaire reçoit trop de demandes. Réessaie dans une minute."],
  ["unavailable", "L’annuaire est indisponible pour le moment."],
] as const)("shows the %s search error and retries the same search", async (reason, message) => {
  search.mockResolvedValue({ kind: "error", reason });
  const { container } = await renderBooking(filters);
  expect(screen.getByRole("heading", { name: message })).toBeDefined();
  expect(screen.getByRole("link", { name: "Réessayer" }).getAttribute("href")).toBe(searchHref);
  expect(container.textContent).not.toContain(reason);
});

it.each([
  ["fr", demo, "Camille Lunéval", "Secteur 2 avec Optam", "Steve appelle pour toi", "Retour"],
  ["en", live, "Noé Brumelac", "Sector 2 with Optam", "Steve calls for you", "Back"],
] as const)("shows the selected practitioner and call action in %s", async (locale, item, name, sector, call, back) => {
  resolve.mockResolvedValue({ kind: "selected", practitioner: item });
  const fromSearch = locale === "fr" ? filters : {};
  const { container } = await renderBooking({ practitioner: item.rpps, ...fromSearch }, locale);
  expect(resolve).toHaveBeenCalledExactlyOnceWith(item.rpps);
  expect(search).not.toHaveBeenCalled();
  expectStep(2);
  const details = within(screen.getByRole("article"));
  expect(details.getByRole("heading", { name })).toBeDefined();
  expect(details.getByText("Médecine générale")).toBeDefined();
  expect(details.getByText("1 rue des Nuages Mauves, 75011 Paris")).toBeDefined();
  expect(details.getByText(sector)).toBeDefined();
  expect(details.getByText("00 00 00 00 01")).toBeDefined();
  expectDemoTags(container, [{ id: item.rpps, source: item.source }], locale);
  const action = screen.getByRole("button", { name: call });
  expect(action.hasAttribute("disabled")).toBe(false);
  expect(screen.getByRole("link", { name: back }).getAttribute("href")).toBe(locale === "fr" ? searchHref : "/booking");
});

it("renders not-found for an unknown RPPS without substituting a demo practitioner", async () => {
  resolve.mockResolvedValue({ kind: "not-found" });
  await renderBooking({ practitioner: "10000000099", ...filters });
  expect(resolve).toHaveBeenCalledExactlyOnceWith("10000000099");
  expectStep(2);
  expect(screen.getByRole("heading", { name: "Praticien introuvable" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Retour à la recherche" }).getAttribute("href")).toBe(searchHref);
  expect(screen.queryByText("Camille Lunéval")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

it("ignores array query parameters", async () => {
  await renderBooking({ practitioner: [demo.rpps], specialty: [filters.specialty], postalCode: [filters.postalCode] });
  expectStep(1);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(search).not.toHaveBeenCalled();
  expect(resolve).not.toHaveBeenCalled();
});

it.each([
  { specialty: ["généraliste"], postalCode: "75011" },
  { specialty: " ", postalCode: "75011" },
  { specialty: "généraliste", postalCode: "750" },
])("drops invalid carried search parameters from the back link (%j)", async (invalid) => {
  resolve.mockResolvedValue({ kind: "selected", practitioner: demo });
  await renderBooking({ practitioner: demo.rpps, ...invalid });
  expect(screen.getByRole("link", { name: "Retour" }).getAttribute("href")).toBe("/booking");
});

it("retries a failed selection by RPPS without losing the carried search", async () => {
  resolve.mockResolvedValue({ kind: "error", reason: "rate-limited" });
  await renderBooking({ practitioner: demo.rpps, ...filters });
  expectStep(2);
  expect(screen.getByRole("heading", { name: "L’annuaire reçoit trop de demandes. Réessaie dans une minute." })).toBeDefined();
  expect(screen.getByRole("link", { name: "Réessayer" }).getAttribute("href")).toBe(
    "/booking?practitioner=10000000001&specialty=g%C3%A9n%C3%A9raliste&postalCode=75011",
  );
  expect(screen.queryByRole("article")).toBeNull();
});

it("provides an announced loading fallback while the route is pending", async () => {
  render(await BookingLoading());
  expect(screen.getByRole("status").textContent).toBe("Chargement…");
});
