// @vitest-environment happy-dom

import type { Reminder } from "@steve/reminders";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import * as demoSchedule from "./demo-reminder-schedule.js";
import AgendaPage from "./page.js";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function mount(): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(AgendaPage));
  });
  return container;
}

it("renders the confirmed appointment for December 2 and week calendar", async () => {
  const container = await mount();
  expect(container.querySelector("h1")?.textContent).toBe("My calendar");
  expect(container.querySelector(".agenda-month-label")?.textContent?.toLowerCase()).toBe(
    "december 2026",
  );
  expect(container.textContent).toContain("Next appointment");
  expect(container.textContent).toContain("Confirmed");
  expect(container.textContent).toContain("Camille Lunéval");
  expect(container.textContent).toContain("Wednesday 2 December · 10:00");
  expect(container.textContent).toContain("1 rue des Nuages Mauves");
  expect(container.textContent).toContain("75011 Paris");
  const textRow = container.querySelector(".agenda-watch-list li");
  expect(textRow?.querySelector("strong")?.textContent).toBe("Text the day before");
  expect(textRow?.textContent).toContain("Tuesday 1 December, 6 pm");
  expect(textRow?.lastElementChild?.textContent).toBe("On");
});

it("shows both reminders as Off when nothing is scheduled", async () => {
  vi.spyOn(demoSchedule, "listDemoReminders").mockResolvedValue([]);

  const container = await mount();
  const [textRow, callRow] = container.querySelectorAll(".agenda-watch-list li");

  expect(textRow?.querySelector("strong")?.textContent).toBe("Text the day before");
  expect(textRow?.lastElementChild?.textContent).toBe("Off");
  expect(callRow?.querySelector("strong")?.textContent).toBe("Steve calls you 1 h before");
  expect(callRow?.lastElementChild?.textContent).toBe("Off");
});

const morningReminder: Reminder = {
  id: "rem-test-1",
  appointmentId: "appt-demo-1",
  remindAt: "2026-12-02T08:00:00+01:00",
  channel: "call",
  details: { type: "appointment" },
  createdAt: "2026-11-27T10:00:00.000Z",
  attemptCount: 0,
  status: "scheduled",
};

it.each([
  {
    name: "a scheduled call",
    reminders: [morningReminder],
    statuses: ["Off", "On"],
    scheduledRow: { index: 1, label: "Steve calls you 2 h before", staleCopy: ["1 h before"] },
  },
  {
    name: "a scheduled text",
    reminders: [{ ...morningReminder, channel: "sms" }] satisfies Reminder[],
    statuses: ["On", "Off"],
    scheduledRow: { index: 0, label: "Text 2 h before", staleCopy: ["6 pm", "the day before"] },
  },
  {
    name: "no scheduled reminders",
    reminders: [],
    statuses: ["Off", "Off"],
    scheduledRow: null,
  },
])("shows the reminder schedule for $name", async ({ reminders, statuses, scheduledRow }) => {
  vi.spyOn(demoSchedule, "listDemoReminders").mockResolvedValue(reminders);

  const container = await mount();
  const rows = [...container.querySelectorAll(".agenda-watch-list li")];
  expect(rows.map((row) => row.lastElementChild?.textContent)).toEqual(statuses);

  if (scheduledRow !== null) {
    const row = rows[scheduledRow.index];
    expect(row?.querySelector("strong")?.textContent).toBe(scheduledRow.label);
    expect(row?.textContent).toContain("8 am");
    for (const staleCopy of scheduledRow.staleCopy) {
      expect(row?.textContent).not.toContain(staleCopy);
    }
  }
});

it("exports a valid VCALENDAR .ics payload via @steve/agenda", async () => {
  const container = await mount();
  const exportButton = [...container.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Add to calendar"),
  );
  if (!(exportButton instanceof HTMLButtonElement)) {
    throw new Error("Missing export button");
  }
  await act(async () => {
    exportButton.click();
  });
  const preview = container.querySelector(".agenda-ics-preview")?.textContent ?? "";
  expect(preview).toContain("BEGIN:VCALENDAR");
  expect(preview).toContain("BEGIN:VEVENT");
  expect(preview).toContain("Camille Lunéval");
  expect(preview).toContain("END:VCALENDAR");
});

it("shows the empty day state when another day is selected and jumps back to Dec 2", async () => {
  const container = await mount();
  const dayThree = [...container.querySelectorAll(".agenda-day-btn")].find(
    (button) => button.textContent?.trim() === "3",
  );
  if (!(dayThree instanceof HTMLButtonElement)) {
    throw new Error("Missing day 3 button");
  }
  await act(async () => {
    dayThree.click();
  });
  expect(container.textContent).toContain("No confirmed appointment that day");
  const backToDec2 = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "See 2 December",
  );
  if (!(backToDec2 instanceof HTMLButtonElement)) {
    throw new Error("Missing return to Dec 2 button");
  }
  await act(async () => {
    backToDec2.click();
  });
  expect(container.textContent).toContain("Camille Lunéval");
});
