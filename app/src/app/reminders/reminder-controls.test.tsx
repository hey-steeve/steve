// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { allowPremiumAction } from "../../community/plan";
import { ReminderControls } from "./reminder-controls";
import { reminderSlots } from "./reminder-schedule";

vi.mock("../../community/plan", () => ({ allowPremiumAction: vi.fn(() => false) }));
vi.mock("./actions", () => ({}));
const gate = vi.hoisted((): { held: Promise<void> | undefined } => ({ held: undefined }));
vi.mock("./reminder-schedule", async (importOriginal) => {
  const original = await importOriginal<typeof import("./reminder-schedule")>();
  return {
    ...original,
    createDemoReminderSchedule: async (...args: Parameters<typeof original.createDemoReminderSchedule>) => {
      const made = await original.createDemoReminderSchedule(...args);
      const cancel = made.service.cancel.bind(made.service);
      made.service.cancel = async (id) => {
        await gate.held;
        return cancel(id);
      };
      return made;
    },
  };
});

afterEach(cleanup);

const props = {
  appointmentId: "demo-apt-1",
  practitionerName: "Dr Synthetic Alpha",
  startsAt: "2026-12-08T10:00:00+01:00",
  remindAt: "2026-12-08T09:00:00+01:00",
  now: "2026-12-06T10:00:00Z",
};

async function open() {
  render(<LocaleProvider locale="fr"><ReminderControls {...props} /></LocaleProvider>);
  await waitFor(() => expect(screen.getByText(/Rappel le mardi 8 décembre à 09:00 · Par SMS/)).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Modifier le rappel" }));
}

it("computes the Paris slots from the appointment start", () => {
  expect(reminderSlots(props.startsAt, props.now)).toEqual([
    { id: "eve18", remindAt: "2026-12-07T17:00:00.000Z" },
    { id: "eve20", remindAt: "2026-12-07T19:00:00.000Z" },
    { id: "morning8", remindAt: "2026-12-08T07:00:00.000Z" },
  ]);
  expect(reminderSlots("2026-07-08T10:00:00+02:00", "2026-07-01T00:00:00Z")[2]?.remindAt).toBe("2026-07-08T06:00:00.000Z");
  expect(reminderSlots(props.startsAt, "2026-12-07T18:00:00Z").map((slot) => slot.id)).toEqual(["eve20", "morning8"]);
});

it("updates the channel and time through the reminder service", async () => {
  vi.mocked(allowPremiumAction).mockReturnValue(true);
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Par téléphone" }));
  fireEvent.click(screen.getByRole("button", { name: "Le jour même · 8 h" }));
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Rappel mis à jour."));
  expect(screen.getByText(/Rappel le mardi 8 décembre à 08:00 · Par téléphone/)).toBeDefined();
});

it("blocks the call channel without the premium plan", async () => {
  vi.mocked(allowPremiumAction).mockReturnValue(false);
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Par téléphone" }));
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Les rappels par téléphone sont réservés aux membres Alan."));
  expect(screen.getByText(/Rappel le mardi 8 décembre à 09:00 · Par SMS/)).toBeDefined();
});

it("disables Enregistrer while a save is in flight", async () => {
  vi.mocked(allowPremiumAction).mockReturnValue(true);
  let release: () => void = () => {};
  gate.held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Par téléphone" }));
  fireEvent.click(screen.getByRole("button", { name: "Le jour même · 8 h" }));
  expect(screen.getByRole("button", { name: "Enregistrer" }).hasAttribute("disabled")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Enregistrer" }).hasAttribute("disabled")).toBe(true));
  release();
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Rappel mis à jour."));
  expect(screen.getByRole("button", { name: "Modifier le rappel" })).toBeDefined();
  gate.held = undefined;
});
