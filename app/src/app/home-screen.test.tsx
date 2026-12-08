// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createTranslator, LocaleProvider, type Locale } from "../i18n";
import type { HomeData } from "./home-data";
import { HomeScreen } from "./home-screen";
import { homeAppointment, homeFixture, homeStyles, homeTestProps } from "./home-test-fixture";

afterEach(cleanup);

function renderHome(data: HomeData = homeFixture, locale: Locale = "fr") {
  return render(<LocaleProvider locale={locale}>
    <HomeScreen data={data} locale={locale} firstName=" Peter " t={createTranslator(locale)} />
  </LocaleProvider>);
}

it.each([
  ["fr", "Bonjour Peter", "Lundi 7 décembre"],
  ["en", "Hello Peter", "Monday, December 7"],
] as const)("shows the named greeting and the Paris date in %s", (locale, greeting, date) => {
  renderHome(homeFixture, locale);
  const main = within(screen.getByRole("main"));
  expect(main.getByRole("heading", { level: 1 }).textContent).toBe(greeting);
  expect(main.getByText(date)).toBeDefined();
});

it.each([
  ["fr", undefined, "Bonjour"], ["en", undefined, "Hello"],
  ["fr", "", "Bonjour"], ["en", " \n\t ", "Hello"],
] as const)("uses the simple %s greeting when the name is %j", (locale, firstName, greeting) => {
  render(<HomeScreen
    data={homeFixture} locale={locale} t={createTranslator(locale)}
    {...(firstName !== undefined && { firstName })}
  />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(greeting);
});

it.each([
  ["fr", 0, "rendez-vous cette semaine"], ["fr", 1, "rendez-vous cette semaine"], ["fr", 2, "rendez-vous cette semaine"],
  ["en", 0, "appointments this week"], ["en", 1, "appointment this week"], ["en", 2, "appointments this week"],
] as const)("shows the %s week count %i with its caption", (locale, count, caption) => {
  renderHome({ ...homeFixture, week: { status: "ok", count } }, locale);
  const number = within(screen.getByRole("figure", { name: caption }));
  expect(number.getByText(String(count))).toBeDefined();
  expect(number.getByText(caption)).toBeDefined();
});

it("keeps the agenda action and next appointment when the week read fails", () => {
  renderHome({ ...homeFixture, week: { status: "error" } });
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.getByText("Nombre de rendez-vous indisponible")).toBeDefined();
  expect(screen.getByRole("link", { name: "Voir l’agenda" }).getAttribute("href")).toBe("/agenda");
  expect(screen.getByRole("heading", { name: homeAppointment.practitionerName })).toBeDefined();
});

it.each([
  ["fr", "Prochain rendez-vous", "Mar. 8 déc.", "09:30", "Démo"],
  ["en", "Next appointment", "Tue, Dec 8", "9:30 AM", "Demo"],
] as const)("shows a sourced next appointment and its Paris time in %s", (locale, title, day, time, demo) => {
  renderHome(homeFixture, locale);
  const next = within(screen.getByRole("region", { name: title }));
  expect(next.getByRole("heading", { level: 2, name: title })).toBeDefined();
  const card = within(next.getByRole("article"));
  expect(card.getByRole("heading", { level: 3, name: homeAppointment.practitionerName })).toBeDefined();
  expect(card.getByText(homeAppointment.location.address)).toBeDefined();
  expect(card.getByText(day).closest(".ui-time-pill--soft")).toBe(card.getByText(time).closest(".ui-time-pill--soft"));
  expect(card.getByText(demo).hasAttribute("data-demo-tag")).toBe(true);
});

it("describes an unlabeled remote appointment without a Demo tag when the source is live", () => {
  renderHome({ ...homeFixture, next: { status: "ok", appointment: {
    ...homeAppointment, source: "live", location: { kind: "remote" }, startsAt: "2026-12-07T23:30:00Z",
  } } });
  const card = within(screen.getByRole("article"));
  expect(card.getByText("À distance")).toBeDefined();
  expect(card.getByText("Mar. 8 déc.")).toBeDefined();
  expect(card.getByText("00:30")).toBeDefined();
  expect(card.queryByText("Démo")).toBeNull();
});

it.each([
  [{ status: "ok", appointment: null }, "Aucun rendez-vous à venir"],
  [{ status: "error" }, "Impossible d’afficher le prochain rendez-vous"],
] as const)("keeps the heading and booking action for next appointment state %j", (next, message) => {
  renderHome({ ...homeFixture, next });
  const section = within(screen.getByRole("region", { name: "Prochain rendez-vous" }));
  expect(section.getByRole("heading", { name: message, level: 3 })).toBeDefined();
  expect(section.getAllByRole("heading")).toHaveLength(2);
  expect(section.queryByRole("article")).toBeNull();
  expect(screen.getByRole("link", { name: "Prendre rendez-vous Steve appelle pour toi" }).getAttribute("href")).toBe("/booking");
  expect(within(screen.getByRole("figure")).getByText("2")).toBeDefined();
});

it("orders the hero, next visit, shortcuts, booking and merged navigation in one main", () => {
  const { container } = render(<HomeScreen {...homeTestProps} />);
  const main = screen.getByRole("main");
  expect(container.firstElementChild).toBe(main);
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const hero = main.querySelector("header");
  expect(hero?.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
  const profile = screen.getByRole("link", { name: "Profil" });
  expect(profile.getAttribute("href")).toBe("/profile");
  expect(profile.querySelector("img")?.getAttribute("src")).toBe("/mascot/pfp-lavender-profile.webp");
  expect(hero?.contains(profile)).toBe(true);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Fermer" })).toBeNull();

  const nav = within(screen.getByRole("navigation", { name: "Navigation principale" }));
  expect(nav.getAllByRole("link").map((link) => link.getAttribute("aria-label") ?? link.textContent)).toEqual([
    "Accueil", "Agenda", "Steve", "Documents", "Défis",
  ]);
  expect(nav.getByRole("link", { name: "Accueil", current: "page" }).getAttribute("href")).toBe("/");
  expect(nav.getByRole("link", { name: "Steve" }).getAttribute("href")).toBe("/chat?from=home");
  const links = within(main).getAllByRole("link");
  expect(links.slice(0, 7).map((link) => link.getAttribute("href"))).toEqual([
    "/profile", "/agenda", "/documents", "/inbox", "/booking", "/reminders", "/health",
  ]);
  const next = screen.getByRole("region", { name: "Prochain rendez-vous" });
  if (!hero) throw new Error("missing hero header");
  expect(hero.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(next.compareDocumentPosition(screen.getByRole("link", { name: "Documents 3 documents" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it.each([
  ["fr", "Santé Poids, pas et énergie active"],
  ["en", "Health Weight, steps and active energy"],
] as const)("links from Home to the Health detail in %s", (locale, name) => {
  renderHome(homeFixture, locale);
  expect(screen.getByRole("link", { name }).getAttribute("href")).toBe("/health");
});

it.each([
  ["fr", 1, "Documents 1 document", "Boîte de réception 1 confirmation à valider", "1 confirmation à valider"],
  ["fr", 2, "Documents 2 documents", "Boîte de réception 2 confirmations à valider", "2 confirmations à valider"],
  ["en", 2, "Documents 2 documents received", "Inbox 2 confirmations to review", "2 confirmations to review"],
] as const)("gives the %s cards the correct names and pending badge for %i", (locale, count, documents, inbox, badge) => {
  const result = { status: "ok", count } as const;
  renderHome({ ...homeFixture, documents: result, inbox: result }, locale);
  const documentsLink = screen.getByRole("link", { name: documents });
  const inboxLink = screen.getByRole("link", { name: inbox });
  expect(documentsLink.getAttribute("href")).toBe("/documents");
  expect(inboxLink.getAttribute("href")).toBe("/inbox");
  expect(within(inboxLink).getByRole("img", { name: badge }).textContent).toBe(String(count));
  expect(within(documentsLink).queryByRole("img")).toBeNull();
});

it.each([
  [{ status: "ok", count: 0 }, { status: "ok", count: 0 }, "Aucun document", "Rien à valider", false],
  [{ status: "error" }, homeFixture.inbox, "Nombre de documents indisponible", "1 confirmation à valider", true],
  [homeFixture.documents, { status: "error" }, "3 documents", "Nombre de confirmations indisponible", false],
] as const)("keeps documents %j and inbox %j independent and linked", (documents, inbox, docsCopy, inboxCopy, hasBadge) => {
  renderHome({ ...homeFixture, documents, inbox });
  const documentsLink = screen.getByRole("link", { name: `Documents ${docsCopy}` });
  const inboxLink = screen.getByRole("link", { name: `Boîte de réception ${inboxCopy}` });
  expect(documentsLink.getAttribute("href")).toBe("/documents");
  expect(inboxLink.getAttribute("href")).toBe("/inbox");
  expect(Boolean(within(inboxLink).queryByRole("img"))).toBe(hasBadge);
  expect(screen.getByRole("article")).toBeDefined();
});

it("keeps the original mascot decorative beside the summary and before the sheet", () => {
  const { container } = render(<HomeScreen {...homeTestProps} />);
  const mascot = container.querySelector(".ui-hero-header__mascot img");
  const summary = screen.getByRole("figure").closest(".ui-hero-header__summary");
  expect(summary?.nextElementSibling).toBe(mascot?.parentElement);
  expect(mascot?.closest(".ui-hero-header")?.nextElementSibling?.classList.contains("ui-sheet")).toBe(true);
  expect(mascot?.getAttribute("src")).toBe("/mascot/bubbles-hd.webp");
  expect(mascot?.getAttribute("alt")).toBe("");
  expect(mascot?.getAttribute("width")).toBe("1459");
  expect(mascot?.getAttribute("height")).toBe("1078");
  expect(mascot?.closest('[aria-hidden="true"]')).not.toBeNull();
});

it("keeps the mascot inert, unfloated and shadow-free in the hero rule", () => {
  const start = homeStyles.indexOf(".ui-hero-header__mascot {");
  const rule = homeStyles.slice(start, homeStyles.indexOf("}", start));
  const imgStart = homeStyles.indexOf(".ui-hero-header__mascot img {");
  const imgRule = homeStyles.slice(imgStart, homeStyles.indexOf("}", imgStart));
  expect(start).toBeGreaterThanOrEqual(0);
  expect(imgStart).toBeGreaterThanOrEqual(0);
  expect({
    inert: rule.includes("pointer-events: none;"),
    float: rule.includes("float"),
    fit: imgRule.includes("block-size: auto;"),
    shadow: `${rule}${imgRule}`.includes("filter:") || `${rule}${imgRule}`.includes("box-shadow"),
  }).toEqual({ inert: true, float: false, fit: true, shadow: false });
});
