// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { live, scripted } from "../../server/view-models";
import { expectDemoTags } from "../../server/view-models/testing";
import { AppointmentList, HeroHeader, WeekStrip } from "./index";

afterEach(cleanup);

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((weekday, index) => {
  const day = String(index + 7);
  const hasAppointments = index === 1 || index === 3;
  return {
    id: `day-${day}`, weekday: weekday.slice(0, 3), day, hasAppointments,
    label: `${weekday}, December ${day}, ${hasAppointments ? "1 appointment" : "no appointments"}`,
  };
});

it("shows seven named day buttons, selects one, marks appointment days, and selects by id", () => {
  const onSelect = vi.fn();
  render(<WeekStrip days={days} selectedId="day-8" label=" Week of December 7 " onSelect={onSelect} />);
  const list = screen.getByRole("list", { name: "Week of December 7" });
  const week = within(list);
  expect(week.getAllByRole("listitem")).toHaveLength(7);
  const buttons = days.map((day) => week.getByRole("button", { name: day.label }));
  expect(week.getAllByRole("button")).toEqual(buttons);
  const selectedButton = week.getByRole("button", { name: "Tuesday, December 8, 1 appointment", pressed: true });
  const otherButton = week.getByRole("button", { name: "Thursday, December 10, 1 appointment", pressed: false });
  expect(week.getAllByRole("button", { pressed: true })).toEqual([selectedButton]);
  expect(buttons.filter((button) => button.querySelector(".ui-day-chip__dot"))).toEqual([selectedButton, otherButton]);
  fireEvent.click(otherButton);
  expect(onSelect).toHaveBeenCalledExactlyOnceWith("day-10");
});

it("ignores a blank list label and leaves all days unselected when no id is given", () => {
  render(<WeekStrip days={days} label={" \t\n "} />);
  const list = screen.getByRole("list");
  expect(list.hasAttribute("aria-label")).toBe(false);
  expect(within(list).getAllByRole("button", { pressed: false })).toHaveLength(7);
});

const emptyGroup = { id: "wed", heading: "Wednesday", appointments: [] };
const empty = { icon: "calendar", title: "No appointments", description: "Upcoming visits appear here." } as const;
const first = live({ id: "first", title: "First visit", time: "4:00 PM" });
const second = live({ id: "second", title: "Second visit", time: "9:00 AM" });
const third = live({ id: "third", title: "Third visit", time: "10:00 AM" });

it("keeps the supplied group and card order, skipping empty groups and the empty state", () => {
  render(
    <LocaleProvider locale="en">
      <AppointmentList headingLevel={2} label=" Appointments " empty={empty} groups={[
        { id: "thu", heading: " Thursday ", appointments: [first, second] },
        emptyGroup,
        { id: "tue", heading: "Tuesday", appointments: [third] },
      ]} />
    </LocaleProvider>,
  );
  const list = within(screen.getByRole("region", { name: "Appointments" }));
  expect(list.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
    "Thursday", "First visit", "Second visit", "Tuesday", "Third visit",
  ]);
  expect(list.getByRole("heading", { level: 2, name: "Thursday" })).toBeDefined();
  expect(list.queryByRole("heading", { name: empty.title })).toBeNull();
});

it.each<{ listLevel: 4 | 6; cardLevel: number }>([
  { listLevel: 4, cardLevel: 5 },
  { listLevel: 6, cardLevel: 6 },
])("derives card heading levels from a level $listLevel date heading and preserves overrides", ({ listLevel, cardLevel }) => {
  render(
    <LocaleProvider locale="en">
      <AppointmentList headingLevel={listLevel} groups={[
        { id: "thu", heading: "Thursday", appointments: [first, { ...second, headingLevel: 4 }] },
      ]} />
    </LocaleProvider>,
  );
  expect(screen.getByRole("heading", { name: first.title, level: cardLevel })).toBeDefined();
  expect(screen.getByRole("heading", { name: second.title, level: 4 })).toBeDefined();
});

it("leaves out a blank heading on a populated date", () => {
  render(
    <LocaleProvider locale="en">
      <AppointmentList label={" \t "} groups={[{ id: "thu", heading: " \t ", appointments: [first] }]} />
    </LocaleProvider>,
  );
  expect(screen.queryByRole("region")).toBeNull();
  expect(screen.getAllByRole("heading")).toEqual([screen.getByRole("heading", { name: first.title })]);
});

it.each([
  { state: "no groups", groups: [] },
  { state: "an empty group", groups: [emptyGroup] },
])("renders the supplied empty state with $state and nothing when omitted", ({ groups }) => {
  const { container, rerender } = render(<AppointmentList groups={groups} empty={empty} headingLevel={3} />);
  expect(screen.getByRole("heading", { name: empty.title, level: 3 })).toBeDefined();
  expect(screen.getByText(empty.description)).toBeDefined();
  expect(screen.queryByRole("heading", { name: emptyGroup.heading })).toBeNull();
  expect(screen.queryByRole("article")).toBeNull();
  rerender(<AppointmentList groups={groups} />);
  expect(container.firstChild).toBeNull();
});

it("leaves blank empty-state copy out", () => {
  const { container } = render(<AppointmentList groups={[]} empty={{ ...empty, title: " \t ", description: " \n " }} />);
  expect(screen.queryByRole("heading")).toBeNull();
  expect(container.textContent).toBe("");
});

const locales = [["fr", "Démo"], ["en", "Demo"]] as const;

function demoTags(card: HTMLElement) {
  return Array.from(card.querySelectorAll(".ui-tag--demo"), (tag) => tag.textContent);
}

it.each(locales)("tags each scripted card exactly once in a mixed %s list", (locale, tag) => {
  const preview = scripted({ id: "preview", title: "Preview visit", time: "09:30" });
  const followup = scripted({ id: "followup", title: "Preview follow-up", time: "12:30" });
  const items = [preview, first, followup];
  const { container } = render(
    <LocaleProvider locale={locale}>
      <AppointmentList groups={[
        { id: "tue", heading: "Tuesday", appointments: [preview, first] },
        { id: "thu", heading: "Thursday", appointments: [followup] },
      ]} />
    </LocaleProvider>,
  );
  const articles = screen.getAllByRole("article");
  expect(articles.map((article) => article.getAttribute("data-item-id"))).toEqual(items.map((item) => item.id));
  expect(articles.map(demoTags)).toEqual([[tag], [], [tag]]);
  expect(demoTags(container)).toHaveLength(2);
  expectDemoTags(container, items, locale);
});

it.each(locales)("counts actual tags when a live %s title or subtitle contains the tag word", (locale, tag) => {
  const item = live({ id: "coincidental-label", title: `${tag} Clinic`, subtitle: `${tag} office`, time: "09:30" });
  const { container } = render(
    <LocaleProvider locale={locale}>
      <AppointmentList groups={[{ id: "tue", heading: "Tuesday", appointments: [item] }]} />
    </LocaleProvider>,
  );
  const article = screen.getByRole("article");
  expect(within(article).getByRole("heading", { name: item.title })).toBeDefined();
  expect(within(article).getByText(item.subtitle)).toBeDefined();
  expect(demoTags(article)).toEqual([]);
  expect(() => expectDemoTags(container, [item], locale)).toThrow(/is live but shows/);
});

it("renders the hero children after the summary and omits the slot when absent", () => {
  const props = { title: "Calendar", bigNumber: { value: "2", caption: "Appointments" } };
  const { rerender } = render(
    <HeroHeader {...props}><WeekStrip days={days} label="Week of December 7" /></HeroHeader>,
  );
  const header = screen.getByRole("banner");
  const hero = within(header);
  const summary = hero.getByRole("figure", { name: "Appointments" });
  const week = hero.getByRole("list", { name: "Week of December 7" });
  expect(summary.compareDocumentPosition(week) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  rerender(<HeroHeader {...props} />);
  expect(hero.queryByRole("list")).toBeNull();
  expect(header.childElementCount).toBe(2);
  expect(header.lastElementChild?.contains(summary)).toBe(true);
});
