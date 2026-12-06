import { bookingScenarios } from "../../server/booking/book-practitioner";

export type BookingScenario = (typeof bookingScenarios)[number];

/** Demo only: anything outside the known scenarios is the confirmed call. */
export function parseScenario(value: string | string[] | undefined): BookingScenario {
  return bookingScenarios.find((item) => item === value) ?? "confirmed";
}
