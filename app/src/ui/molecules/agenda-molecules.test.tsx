// @vitest-environment happy-dom

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LocaleProvider } from "../../i18n";
import { AppointmentCard, DayChip, ReminderLine, type AppointmentCardProps } from "./index";

afterEach(cleanup);

it.each([
  ["Rappel", "Aujourd’hui à 18:00"],
  ["Reminder", "Today at 6:00 PM"],
])("renders the %s label, time, and decorative bell", (label, when) => {
  const { container } = render(<ReminderLine label={` ${label} `} when={` ${when} `} />);
  expect(screen.getByText(label, { selector: "strong" })).toBeDefined();
  expect(container.textContent).toBe(`${label} · ${when}`);
  expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
});

it("omits a blank reminder and leaves out the separator for a blank label", () => {
  const { container, rerender } = render(<ReminderLine label="Reminder" when={" \t "} />);
  expect(container.firstChild).toBeNull();
  rerender(<ReminderLine label={" \t "} when="Tomorrow" />);
  expect(container.textContent).toBe("Tomorrow");
  expect(container.querySelector("strong")).toBeNull();
});

const appointment = {
  id: "synthetic-visit", title: "Synthetic consultation", time: "09:30",
} as const;

it("shows a named appointment heading, time, address, and reminder inside the item article", () => {
  render(
    <LocaleProvider locale="en">
      <AppointmentCard {...appointment} source="live" subtitle="General practitioner" detail="12 Example Street"
        reminder={{ label: "Reminder", when: "Today at 6:00 PM" }} />
    </LocaleProvider>,
  );
  const article = screen.getByRole("article");
  expect(article.getAttribute("data-item-id")).toBe(appointment.id);
  const card = within(article);
  expect(card.getByRole("heading", { name: appointment.title, level: 3 })).toBeDefined();
  expect(card.getByText(appointment.time)).toBeDefined();
  expect(card.getByText("General practitioner")).toBeDefined();
  expect(card.getByText("12 Example Street")).toBeDefined();
  expect(card.getByText("Reminder")).toBeDefined();
  expect(card.getByText("· Today at 6:00 PM")).toBeDefined();
});

it("leaves blank title, caption, address, time and reminder text out of the card", () => {
  const blank = " \t\n ";
  render(
    <LocaleProvider locale="en">
      <AppointmentCard {...appointment} source="live" title={blank} subtitle={blank} detail={blank} time={blank}
        reminder={{ label: "Reminder", when: blank }} />
    </LocaleProvider>,
  );
  const article = screen.getByRole("article");
  expect(within(article).queryByRole("heading")).toBeNull();
  expect(article.textContent).toBe("");
  expect(article.querySelectorAll("svg")).toHaveLength(1);
});

const demoLabels = [["fr", "Démo"], ["en", "Demo"]] as const;

it.each(demoLabels)("adds the %s tag when the same card changes from live to scripted", (locale, label) => {
  const card = (source: AppointmentCardProps["source"]) => (
    <LocaleProvider locale={locale}><AppointmentCard {...appointment} source={source} /></LocaleProvider>
  );
  const { rerender } = render(card("live"));
  const article = screen.getByRole("article");
  expect(article.querySelector(".ui-tag--demo")).toBeNull();
  rerender(card("scripted"));
  expect(screen.getByRole("article")).toBe(article);
  expect(article.querySelectorAll(".ui-tag--demo")).toHaveLength(1);
  expect(article.querySelector(".ui-tag--demo")?.textContent).toBe(label);
});

it.each(demoLabels)("shows the %s tag for an unknown runtime source", (locale, label) => {
  const source: unknown = "unexpected";
  render(
    <LocaleProvider locale={locale}>
      {/* @ts-expect-error Exercise an invalid runtime source. */}
      <AppointmentCard {...appointment} source={source} />
    </LocaleProvider>,
  );
  expect(screen.getByRole("article").querySelector(".ui-tag--demo")?.textContent).toBe(label);
});

it("keeps the day-chip name and appearance by default and ignores a blank name override", () => {
  const props = { weekday: "Mon", day: "7" };
  const { rerender } = render(<DayChip {...props} />);
  const button = screen.getByRole("button", { name: "Mon 7", pressed: false });
  expect(button.hasAttribute("aria-label")).toBe(false);
  expect(button.querySelector(".ui-day-chip__dot")).toBeNull();
  rerender(<DayChip {...props} label={" \t "} />);
  expect(button.hasAttribute("aria-label")).toBe(false);
  expect(screen.getByRole("button", { name: "Mon 7" })).toBe(button);
});

it("names a marked day with its appointment count and hides the decorative dot", () => {
  render(<DayChip weekday="Mar." day="8" label=" Mardi 8 décembre, 1 rendez-vous " marked selected />);
  const button = screen.getByRole("button", { name: "Mardi 8 décembre, 1 rendez-vous", pressed: true });
  expect(button.getAttribute("aria-label")).toBe("Mardi 8 décembre, 1 rendez-vous");
  expect(button.querySelector(".ui-day-chip__dot")?.getAttribute("aria-hidden")).toBe("true");
});
