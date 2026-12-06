// @vitest-environment happy-dom

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AgendaClient from "./agenda-client.js";
import type { AgendaData, AgendaReminder } from "./agenda-data.js";
import AgendaPage from "./page.js";
import * as agendaRead from "../../server/agenda/agenda-read.ts";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const roots: Root[] = [];

const slot = Symbol.for("steve.demo-runtime");
const icsBody = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Camille Lunéval\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
const smsReminder: AgendaReminder = { appointmentId: "appt-demo-1", channel: "sms", remindAt: "2026-12-01T18:00:00+01:00", status: "scheduled" };
const fixture = (reminders: readonly AgendaReminder[] = [smsReminder]): AgendaData => ({
  appointments: [
    {
      id: "appt-demo-1",
      startsAt: "2026-12-02T10:00:00+01:00",
      endsAt: "2026-12-02T10:30:00+01:00",
      practitionerName: "Camille Lunéval",
      location: { kind: "physical", address: "1 rue des Nuages Mauves\n75011 Paris" },
      source: "scripted",
    },
  ],
  reminders,
  initialDay: "2026-12-02",
  calendarSync: { source: "scripted", state: "not-connected" },
});
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(icsBody, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) {
    act(() => {
      root.unmount();
    });
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function mount(data: AgendaData = fixture()): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(createElement(AgendaClient, { data }));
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
  const container = await mount(fixture([]));
  const [textRow, callRow] = container.querySelectorAll(".agenda-watch-list li");

  expect(textRow?.querySelector("strong")?.textContent).toBe("Text the day before");
  expect(textRow?.lastElementChild?.textContent).toBe("Off");
  expect(callRow?.querySelector("strong")?.textContent).toBe("Steve calls you 1 h before");
  expect(callRow?.lastElementChild?.textContent).toBe("Off");
});

const morningReminder: AgendaReminder = { ...smsReminder, remindAt: "2026-12-02T08:00:00+01:00", channel: "call" };

it.each([
  {
    name: "a scheduled call",
    reminders: [morningReminder],
    statuses: ["Off", "On"],
    scheduledRow: { index: 1, label: "Steve calls you 2 h before", staleCopy: ["1 h before"] },
  },
  {
    name: "a scheduled text",
    reminders: [{ ...morningReminder, channel: "sms" }] satisfies AgendaReminder[],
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
  const container = await mount(fixture(reminders));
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

it("exports the .ics payload served by the server route", async () => {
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
  expect(fetchMock).toHaveBeenCalledWith("/api/agenda/appt-demo-1/ics");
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

it.each([
  ["a failing status", () => fetchMock.mockResolvedValue(new Response("", { status: 503 }))],
  ["a network failure", () => fetchMock.mockRejectedValue(new Error("offline"))],
])("shows the export error on %s", async (_name, arrange) => {
  arrange();
  const container = await mount();
  const exportButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Add to calendar"));
  if (!(exportButton instanceof HTMLButtonElement)) throw new Error("Missing export button");
  await act(async () => {
    exportButton.click();
  });
  expect(container.querySelector("[role=alert]")?.textContent).toBe("Can’t create the .ics file right now.");
  expect(container.querySelector(".agenda-ics-preview")).toBeNull();
});

it("labels the empty day shortcut with the initial day", async () => {
  const container = await mount({ ...fixture(), initialDay: "2026-12-02" });
  const dayThree = [...container.querySelectorAll(".agenda-day-btn")].find((button) => button.textContent?.trim() === "3");
  if (!(dayThree instanceof HTMLButtonElement)) throw new Error("Missing day 3 button");
  await act(async () => {
    dayThree.click();
  });
  expect([...container.querySelectorAll("button")].map((button) => button.textContent)).toContain("See 2 December");
});

it("the server page passes the demo runtime data to the client", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agenda-page-"));
  process.env["STEVE_DEMO_DATA_DIR"] = dir;
  Reflect.deleteProperty(globalThis, slot);
  try {
    const element = await AgendaPage();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(element);
    });
    expect(container.textContent).toContain("Dr Synthetic Alpha");
    expect(container.textContent).not.toContain("Camille Lunéval");
  } finally {
    Reflect.deleteProperty(globalThis, slot);
    delete process.env["STEVE_DEMO_DATA_DIR"];
    rmSync(dir, { recursive: true, force: true });
  }
});

it("falls back to the Paris day when the runtime read fails", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T23:30:00Z"));
  vi.spyOn(agendaRead, "readAgendaView").mockRejectedValue(new Error("down"));
  try {
    const element = await AgendaPage();
    expect(element.props.data.initialDay).toBe("2026-12-06");
  } finally {
    vi.useRealTimers();
  }
});

function exportButton(container: HTMLElement): HTMLButtonElement {
  const button = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes("Add to calendar"));
  if (!(button instanceof HTMLButtonElement)) throw new Error("Missing export button");
  return button;
}

function deferredFetch() {
  const pending: ((response: Response) => void)[] = [];
  fetchMock.mockImplementation(() => new Promise<Response>((resolve) => pending.push(resolve)));
  return pending;
}

const twoDays = (): AgendaData => {
  const base = fixture();
  const [first] = base.appointments;
  if (first === undefined) throw new Error("no fixture");
  return { ...base, appointments: [first, { ...first, id: "appt-demo-2", startsAt: "2026-12-03T10:00:00+01:00", endsAt: "2026-12-03T10:30:00+01:00" }] };
};

function dayButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll(".agenda-day-btn")].find((item) => item.textContent?.trim() === label);
  if (!(button instanceof HTMLButtonElement)) throw new Error("Missing day");
  return button;
}

it("ignores an export response that arrives after the day changed", async () => {
  const pending = deferredFetch();
  const createUrl = vi.fn(() => "blob:x");
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }));
  const container = await mount();
  await act(async () => {
    exportButton(container).click();
  });
  await act(async () => {
    dayButton(container, "3").click();
  });
  await act(async () => {
    pending[0]?.(new Response(icsBody, { status: 200 }));
  });
  expect(container.querySelector(".agenda-ics-preview")).toBeNull();
  expect(createUrl).not.toHaveBeenCalled();
});

it("ignores an export response that arrives after the week changed", async () => {
  const pending = deferredFetch();
  const createUrl = vi.fn(() => "blob:x");
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }));
  const container = await mount();
  await act(async () => {
    exportButton(container).click();
  });
  await act(async () => {
    container.querySelector<HTMLButtonElement>("[aria-label='Next week']")?.click();
  });
  await act(async () => {
    pending[0]?.(new Response(icsBody, { status: 200 }));
  });
  expect(container.querySelector(".agenda-ics-preview")).toBeNull();
  expect(createUrl).not.toHaveBeenCalled();
});

it("shows only the latest export when the first resolves after the second started", async () => {
  const pending = deferredFetch();
  const downloads: Blob[] = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => (downloads.push(blob), "blob:x"), revokeObjectURL: vi.fn() }));
  const container = await mount(twoDays());
  await act(async () => {
    exportButton(container).click();
  });
  await act(async () => {
    exportButton(container).click();
  });
  await act(async () => {
    pending[1]?.(new Response("SECOND", { status: 200 }));
  });
  await act(async () => {
    pending[0]?.(new Response("FIRST", { status: 200 }));
  });
  expect(container.querySelector(".agenda-ics-preview")?.textContent).toBe("SECOND");
  expect(downloads).toHaveLength(1);
});

it("does not update state or download when the response arrives after unmount", async () => {
  const pending = deferredFetch();
  const createUrl = vi.fn(() => "blob:x");
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() }));
  const errors = vi.fn();
  vi.stubGlobal("console", { ...Reflect.get(globalThis, "console"), error: errors });
  const container = await mount();
  await act(async () => {
    exportButton(container).click();
  });
  const root = roots.pop();
  await act(async () => {
    root?.unmount();
  });
  await act(async () => {
    pending[0]?.(new Response(icsBody, { status: 200 }));
  });
  expect(createUrl).not.toHaveBeenCalled();
  expect(errors).not.toHaveBeenCalled();
});
