// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { allowPremiumAction } from "../../community/plan";
import { LocaleProvider } from "../../i18n";
import { BookingCallResult, PractitionerDetail } from "../../ui/organisms";
import { bookPractitionerAction } from "./actions";
import { BookingCall } from "./booking-call";

vi.mock("./actions", () => ({ bookPractitionerAction: vi.fn() }));
vi.mock("../../community/plan", async (original) => ({ ...(await original<object>()), allowPremiumAction: vi.fn() }));
const book = vi.mocked(bookPractitionerAction);
const allow = vi.mocked(allowPremiumAction);
beforeEach(() => { allow.mockReturnValue(true); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const confirmed = {
  kind: "confirmed", appointmentId: "a1", practitionerId: "1", practitionerName: "Noé Brumelac",
  startsAt: "2026-12-08T10:00:00+01:00", endsAt: "2026-12-08T10:30:00+01:00", reminder: "planned",
} as const;
const live = { id: "1", name: "Noé Brumelac", specialty: "Médecine générale", location: "75011 Paris", source: "live" } as const;

function mount(scenario: "confirmed" | "refused" | "unavailable" = "refused") {
  return render(
    <LocaleProvider locale="en">
      <main>
        <PractitionerDetail item={live} sector="Sector 1" />
        <BookingCall rpps="1" practitionerName="Noé Brumelac" scenario={scenario} searchHref="/booking" />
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

it.each([
  [{ kind: "refused" }, "The practice declined the request"],
  [{ kind: "unavailable" }, "No slot available"],
  [{ kind: "failure", reason: "call-failed" }, "The booking did not go through"],
] as const)("tags %j as Demo inside the result, not on the live practitioner", async (outcome, title) => {
  book.mockResolvedValue(outcome);
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Steve calls for you" }));
  await screen.findByRole("heading", { name: title });
  expect(within(screen.getByRole("region", { name: "Booking result" })).getAllByText("Demo").length).toBe(1);
  expect(within(screen.getByRole("article")).queryByText("Demo")).toBeNull();
});

it("shows the locked view and skips the action when the plan is free", async () => {
  allow.mockReturnValue(false);
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Steve calls for you" }));
  await screen.findByRole("heading", { name: /Alan/ });
  expect(allow).toHaveBeenCalledWith("booking-call");
  expect(book).not.toHaveBeenCalled();
});

it("fires one action for a fast double click", async () => {
  let finish: (value: Awaited<ReturnType<typeof bookPractitionerAction>>) => void = () => undefined;
  book.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  mount();
  const button = screen.getByRole("button", { name: "Steve calls for you" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(book).toHaveBeenCalledTimes(1);
  await act(async () => finish(confirmed));
});

it("shows the failure view with a retry when the action rejects", async () => {
  book.mockImplementationOnce(async () => { throw new Error("network"); }).mockResolvedValueOnce(confirmed);
  mount();
  fireEvent.click(screen.getByRole("button", { name: "Steve calls for you" }));
  await screen.findByRole("heading", { name: "The booking did not go through" });
  fireEvent.click(screen.getByRole("button", { name: "Run the booking again" }));
  await screen.findByRole("heading", { name: "Appointment confirmed" });
  expect(book).toHaveBeenCalledTimes(2);
});

it("runs the action once when two clicks land before React commits pending", async () => {
  let finish: (value: Awaited<ReturnType<typeof bookPractitionerAction>>) => void = () => undefined;
  book.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  mount();
  const button = screen.getByRole("button", { name: "Steve calls for you" });
  await act(async () => { fireEvent.click(button); fireEvent.click(button); });
  expect(book).toHaveBeenCalledTimes(1);
  await act(async () => finish(confirmed));
});

const resultView = { title: "Done", icon: "info", items: [], links: [{ href: "/agenda", label: "Open my agenda" }] } as const;
const renderResult = (busy: boolean) => render(
  <LocaleProvider locale="en">
    <BookingCallResult label="Result" timelineLabel="Progress" busy={busy} view={resultView} retryLabel="Again" onRetry={() => undefined} />
  </LocaleProvider>,
);

it("announces the result politely and offers retry and links when idle", () => {
  renderResult(false);
  const region = screen.getByRole("region", { name: "Result" });
  expect(region.getAttribute("aria-live")).toBe("polite");
  expect(region.getAttribute("aria-busy")).toBe("false");
  expect(screen.getByRole("button", { name: "Again" })).toBeDefined();
  expect(screen.getByRole("link", { name: "Open my agenda" })).toBeDefined();
});

it("hides retry and links while busy", () => {
  renderResult(true);
  expect(screen.getByRole("region", { name: "Result" }).getAttribute("aria-busy")).toBe("true");
  expect(screen.queryByRole("button", { name: "Again" })).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});
