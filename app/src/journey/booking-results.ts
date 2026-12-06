import { readFileSync } from "node:fs";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";

const failureReasons = ["call-failed", "booking-failed", "calendar-failed", "action-log-failed", "results-unreadable"] as const;
export type FailureReason = (typeof failureReasons)[number];

export type BookPractitionerResult =
  | {
      readonly kind: "confirmed";
      readonly appointmentId: string;
      readonly practitionerId: string;
      readonly practitionerName: string;
      readonly startsAt: string;
      readonly endsAt: string;
      readonly reminder: "planned" | "failed";
    }
  | { readonly kind: "refused" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "failure"; readonly reason: FailureReason };

/** Most recent results kept. The oldest are dropped first. */
export const MAX_BOOKING_RESULTS = 100;

type Stored = { readonly requestId: string; readonly result: BookPractitionerResult };

const corrupt = (): never => {
  throw new TypeError("journey: corrupt booking results");
};
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: Record<string, unknown>, keys: readonly string[]): boolean => keys.every((key) => typeof value[key] === "string");

function parseResult(value: unknown): BookPractitionerResult {
  if (!isObject(value)) return corrupt();
  switch (value["kind"]) {
    case "refused":
      return { kind: "refused" };
    case "unavailable":
      return { kind: "unavailable" };
    case "failure": {
      const reason = failureReasons.find((item) => item === value["reason"]);
      return reason === undefined ? corrupt() : { kind: "failure", reason };
    }
    case "confirmed": {
      const reminder = value["reminder"];
      if (!strings(value, ["appointmentId", "practitionerId", "practitionerName", "startsAt", "endsAt"]) || (reminder !== "planned" && reminder !== "failed")) return corrupt();
      return {
        kind: "confirmed",
        appointmentId: String(value["appointmentId"]),
        practitionerId: String(value["practitionerId"]),
        practitionerName: String(value["practitionerName"]),
        startsAt: String(value["startsAt"]),
        endsAt: String(value["endsAt"]),
        reminder,
      };
    }
    default:
      return corrupt();
  }
}

/** Capped file store. Missing file is empty. A corrupt or unreadable file throws (fail closed). */
export function createBookingResultStore(options: { readonly path: string; readonly max?: number }) {
  const { path } = options;
  const max = options.max === undefined ? MAX_BOOKING_RESULTS : options.max;
  if (!Number.isInteger(max) || max < 1) throw new RangeError("journey: booking results max must be an integer of at least 1");
  function readAll(): Stored[] {
    let raw: string;
    try {
      raw = readFileSync(path, "utf8");
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return [];
      throw error;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > max) return corrupt();
    return parsed.map((item: unknown) => {
      if (!isObject(item) || typeof item["requestId"] !== "string") return corrupt();
      return { requestId: item["requestId"], result: parseResult(item["result"]) };
    });
  }
  return {
    get: (requestId: string): BookPractitionerResult | undefined => readAll().find((item) => item.requestId === requestId)?.result,
    /** Replaces the entry with the same requestId, then drops the oldest above the cap. */
    put(requestId: string, result: BookPractitionerResult): void {
      const kept = readAll().filter((item) => item.requestId !== requestId);
      writeJsonAtomic(path, [...kept, { requestId, result }].slice(-max));
    },
  };
}
