// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { PractitionerDetail } from "../../ui/organisms";
import { bookPractitionerAction } from "./actions";
import { BookingCall } from "./booking-call";

vi.mock("./actions", () => ({ bookPractitionerAction: vi.fn() }));
const book = vi.mocked(bookPractitionerAction);
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const confirmed = {
  kind: "confirmed", appointmentId: "a1", practitionerId: "1", practitionerName: "Noé Brumelac",
  startsAt: "2026-12-08T10:00:00+01:00", endsAt: "2026-12-08T10:30:00+01:00", reminder: "planned",
} as const;
const live = { id: "1", name: "Noé Brumelac", specialty: "Médecine générale", location: "75011 Paris", source: "live" } as const;

function mount() {
  return render(
    <LocaleProvider locale="en">
      <main>
        <PractitionerDetail item={live} sector="Sector 1" />
        <BookingCall rpps="1" practitionerName="Noé Brumelac" scenario="refused" searchHref="/booking" />
      </main>
    </LocaleProvider>,
  );
}

it("disables the button and shows Demo progress while pending, then the confirmed result", async () => {
  let finish: (value: Awaited<ReturnType<typeof bookPractitionerAction>>) => void = () => undefined;
  book.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Steve calls for you" }));
  expect(book).toHaveBeenCalledExactlyOnceWith({ practitioner: "1", scenario: "refused" });
  const button = await screen.findByRole("button", { name: /Steve calls for you/ });
  expect(button.hasAttribute("disabled")).toBe(true);
  const region = screen.getByRole("region", { name: "Booking result" });
  expect(region.getAttribute("aria-busy")).toBe("true");
  expect(within(region).getByText("Steve calls the practice")).toBeDefined();
  expect(within(region).getAllByText("Demo").length).toBe(2);
  expect(within(screen.getByRole("article")).queryByText("Demo")).toBeNull();
  await act(async () => finish(confirmed));
  expect(screen.getByRole("heading", { name: "Appointment confirmed" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Open my agenda" }).getAttribute("href")).toBe("/agenda?week=2026-12-08");
  expect(screen.queryByRole("button", { name: "Steve calls for you" })).toBeNull();
  expect(screen.getAllByText("Demo").length).toBe(4);
});

it("retries a refused call and hides the raw reason on failure", async () => {
  book.mockResolvedValueOnce({ kind: "failure", reason: "calendar-failed" }).mockResolvedValueOnce(confirmed);
  const { container } = mount();
  fireEvent.click(screen.getByRole("button", { name: "Steve calls for you" }));
  await screen.findByRole("heading", { name: "The booking did not go through" });
  expect(container.textContent).not.toContain("calendar-failed");
  fireEvent.click(screen.getByRole("button", { name: "Run the booking again" }));
  await screen.findByRole("heading", { name: "Appointment confirmed" });
  expect(book).toHaveBeenCalledTimes(2);
});
