// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, expectTypeOf, it } from "vitest";
import { LocaleProvider, locales } from "../../i18n";
import { expectDemoTags } from "../../server/view-models/testing";
import { CardGrid, CardGridItem, DeviceTrends, HeroHeader, PillNav, Sheet } from "./index";

afterEach(cleanup);

it("renders the headline, date, labelled number and all hero slots", () => {
  render(
    <HeroHeader title="  Hello Camille  " date="  Monday, December 7  "
      bigNumber={{ value: "2", caption: "  Appointments this week  " }}
      action={<a href="/sample">View schedule</a>}
      mascot={<img src="/mascot/bubbles-hd.webp" alt="Bubbles" />}
      trailing={<img src="/sample-avatar.webp" alt="Your profile" />}
    />,
  );
  const header = screen.getByRole("banner");
  const hero = within(header);
  expect(hero.getByRole("heading", { level: 1, name: "Hello Camille" }).textContent).toBe("Hello Camille");
  expect(hero.getByText("Monday, December 7").textContent).toBe("Monday, December 7");
  const figure = hero.getByRole("figure", { name: "Appointments this week" });
  expect(within(figure).getByText("2")).toBeDefined();
  expect(within(figure).getByText("Appointments this week").textContent).toBe("Appointments this week");
  expect(hero.getByRole("link", { name: "View schedule" }).getAttribute("href")).toBe("/sample");
  expect(hero.getByRole("img", { name: "Your profile" })).toBeDefined();
  expect(header.querySelector('img[alt="Bubbles"]')?.closest('[aria-hidden="true"]')).toBeTruthy();
  expect(hero.queryByRole("img", { name: "Bubbles" })).toBeNull();
});

it("leaves blank hero text out while retaining the number", () => {
  const blank = " \t\n ";
  render(<HeroHeader title={blank} date={blank} bigNumber={{ value: "2", caption: blank }} />);

  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.getByRole("banner").textContent).toBe("2");
  expect(screen.getByRole("figure").querySelector("figcaption")).toBeNull();
});

it("shows a title-only hero at the requested heading level without empty elements", () => {
  render(<HeroHeader title="Today" headingLevel={3} />);
  const header = screen.getByRole("banner");
  expect(within(header).getByRole("heading", { level: 3, name: "Today" })).toBeDefined();
  expect(header.textContent).toBe("Today");
  expect(Array.from(header.querySelectorAll("*")).filter((element) => !element.hasChildNodes())).toEqual([]);
});

it("makes a labelled sheet a named region containing its children", () => {
  render(<Sheet label="  Upcoming care  "><a href="/sample">See appointments</a></Sheet>);
  const region = screen.getByRole("region", { name: "Upcoming care" });
  expect(region.getAttribute("aria-label")).toBe("Upcoming care");
  expect(within(region).getByRole("link", { name: "See appointments" })).toBeDefined();
});

it.each([["missing", {}], ["blank", { label: " \t\n " }]] as const)("renders sheet content without a region for a %s label", (_state, props) => {
  render(<Sheet {...props}><a href="/sample">See appointments</a></Sheet>);
  const content = screen.getByRole("link", { name: "See appointments" });
  expect(screen.queryByRole("region")).toBeNull();
  expect(content.parentElement?.tagName).toBe("DIV");
  expect(content.parentElement?.hasAttribute("aria-label")).toBe(false);
});

const items = [
  { id: "home", href: "/sample/home", icon: "home" },
  { id: "agenda", href: "/sample/agenda", icon: "calendar" },
  { id: "documents", href: "/sample/documents", icon: "folder" },
  { id: "challenges", href: "/sample/challenges", icon: "trophy" },
] as const;
const center = { href: "/sample/ask-steve" };

// @ts-expect-error The four tab IDs occupy distinct slots.
expectTypeOf<[typeof items[0], typeof items[1], typeof items[2], typeof items[2]]>().toExtend<ComponentProps<typeof PillNav>["items"]>();

it.each([
  ["fr", "Navigation principale", ["Accueil", "Agenda", "Steve", "Documents", "Défis"]],
  ["en", "Main navigation", ["Home", "Calendar", "Steve", "Documents", "Challenges"]],
] as const)("shows the five named links in order with the caller's hrefs in %s", (locale, name, labels) => {
  render(<LocaleProvider locale={locale}><PillNav items={items} center={center} active={undefined} /></LocaleProvider>);
  const nav = within(screen.getByRole("navigation", { name }));
  expect(nav.queryByRole("link", { name: /^(Profil|Profile)$/ })).toBeNull();
  const links = labels.map((label) => nav.getByRole("link", { name: label }));
  expect(nav.getAllByRole("link")).toEqual(links);
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    items[0].href, items[1].href, center.href, items[2].href, items[3].href,
  ]);

  const steve = nav.getByRole("link", { name: labels[2] });
  expect(steve.tabIndex).toBe(0);
  steve.focus();
  expect(document.activeElement).toBe(steve);
  expect(steve.querySelector("img")?.getAttribute("src")).toBe("/mascot/pfp-lavender-profile.webp");

  for (const label of [labels[0], labels[1], labels[3], labels[4]]) {
    const tab = nav.getByRole("link", { name: label });
    expect(tab.textContent).toBe(label);
    expect(tab.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  }
});

it.each([
  ["home", "Accueil"], ["agenda", "Agenda"], ["steve", "Steve"],
  ["documents", "Documents"], ["challenges", "Défis"], [undefined, undefined],
] as const)("sets aria-current for active state %s", (active, label) => {
  render(<LocaleProvider locale="fr"><PillNav items={items} center={center} active={active} /></LocaleProvider>);
  const nav = within(screen.getByRole("navigation", { name: "Navigation principale" }));
  const currentLinks = nav.getAllByRole("link").filter((link) => link.hasAttribute("aria-current"));
  expect(currentLinks).toEqual(label ? [nav.getByRole("link", { name: label, current: "page" })] : []);
});

it("keeps cards in order and lets the last row span both columns", () => {
  const { container } = render(
    <CardGrid>
      <a href="#documents">Documents</a>
      <a href="#messages">Inbox</a>
      <CardGridItem span="full"><button type="button">Book an appointment</button></CardGridItem>
    </CardGrid>,
  );
  const grid = container.firstElementChild;
  const documents = screen.getByRole("link", { name: "Documents" });
  const inbox = screen.getByRole("link", { name: "Inbox" });
  const fullRow = screen.getByRole("button", { name: "Book an appointment" }).parentElement;
  expect(grid?.classList.contains("ui-card-grid")).toBe(true);
  expect(fullRow?.classList.contains("ui-card-grid__full")).toBe(true);
  expect(Array.from(grid?.children ?? [])).toEqual([documents, inbox, fullRow]);
});

it("renders linked cards followed by full-width linked rows from props", () => {
  const cards = [
    { href: "/documents", icon: "folder", tone: "lavender", title: "Documents", caption: "2 files" },
    { href: "/inbox", icon: "mail", tone: "peach", title: "Inbox", caption: "1 message" },
  ] as const;
  const rows = [
    { href: "/booking", icon: "phone", tone: "mint", title: "Booking", subtitle: "Find an appointment" },
    { href: "/health", icon: "clock", tone: "lavender", title: "Health", subtitle: "Device trends" },
  ] as const;
  const { container } = render(<CardGrid cards={cards} rows={rows} />);
  const grid = container.firstElementChild;
  const cardLinks = cards.map(({ title, caption }) => screen.getByRole("link", { name: `${title} ${caption}` }));
  const rowLinks = rows.map(({ title, subtitle }) => screen.getByRole("link", { name: `${title} ${subtitle}` }));
  expect([...cardLinks, ...rowLinks].map((link) => link.getAttribute("href"))).toEqual(
    [...cards, ...rows].map(({ href }) => href),
  );
  const rowWrappers = rowLinks.map((link) => link.parentElement);
  expect(rowWrappers.every((wrapper) => wrapper?.classList.contains("ui-card-grid__full"))).toBe(true);
  expect(Array.from(grid?.children ?? [])).toEqual([...cardLinks, ...rowWrappers]);
});

it("renders device trends with children when export info is omitted", () => {
  render(<DeviceTrends title="Device trends"><p>One reading</p></DeviceTrends>);
  const region = screen.getByRole("region", { name: "Device trends" });
  expect(within(region).getByRole("heading", { level: 2, name: "Device trends" })).toBeDefined();
  expect(Array.from(region.children).map((child) => child.textContent)).toEqual(["Device trends", "One reading"]);
});

it.each(locales)("tags only scripted device exports in %s", (locale) => {
  const exports = [
    { id: "live-export", source: "live", caption: "Live export" },
    { id: "scripted-export", source: "scripted", caption: "Synthetic export" },
  ] as const;
  const { container } = render(
    <LocaleProvider locale={locale}>
      {exports.map((info) => (
        <div key={info.id} data-item-id={info.id}>
          <DeviceTrends title={info.id} exportInfo={info} />
        </div>
      ))}
    </LocaleProvider>,
  );
  for (const { id, caption } of exports) {
    expect(within(screen.getByRole("region", { name: id })).getByText(caption)).toBeDefined();
  }
  expectDemoTags(container, exports, locale);
});
