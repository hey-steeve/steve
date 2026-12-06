import { notificationAnswerValues } from "@steve/shared";
import type { CatalogKey } from "../../i18n";
import type { FollowUpState, ReminderErrorCode } from "@steve/reminders";

export type NotificationAnswerValue = (typeof notificationAnswerValues)[number];

export type AdvanceOutcome = { readonly status: "dispatched"; readonly sent: number } | { readonly status: "nothing-due" } | { readonly status: "error" };
export type AnswerOutcome = { readonly status: "answered"; readonly followUp: FollowUpState } | { readonly status: "invalid" } | { readonly status: "error" };

const MAX_ID_LENGTH = 200;

export function parseNotificationId(input: unknown): string | undefined {
  return typeof input === "string" && input.length >= 1 && input.length <= MAX_ID_LENGTH ? input : undefined;
}

export function parseAnswerValue(input: unknown): NotificationAnswerValue | undefined {
  return notificationAnswerValues.find((value) => value === input);
}

/** The earliest pending dueAt strictly after now. */
export function nextDueAt(
  notifications: readonly { readonly dueAt: string; readonly state: { readonly status: string } }[],
  now: Date,
): Date | undefined {
  const times = notifications
    .filter((item) => item.state.status === "pending")
    .map((item) => Date.parse(item.dueAt))
    .filter((time) => Number.isFinite(time) && time > now.getTime());
  return times.length === 0 ? undefined : new Date(Math.min(...times));
}

export function dispatchedOutcome(outcomes: readonly { readonly outcome: "sent" | "skipped" | "failed" }[]): AdvanceOutcome {
  return { status: "dispatched", sent: outcomes.filter((item) => item.outcome === "sent").length };
}

const advanceKeys: Record<AdvanceOutcome["status"], CatalogKey> = {
  dispatched: "reminders.advance.dispatched",
  "nothing-due": "reminders.advance.nothing",
  error: "reminders.advance.error",
};

export function advanceMessageKey(outcome: AdvanceOutcome): CatalogKey {
  return advanceKeys[outcome.status];
}

/** Exhaustive over the service error codes. The raw message never leaves the server. */
const failureByCode: Record<ReminderErrorCode, "invalid" | "error"> = {
  INVALID_INPUT: "invalid",
  REMINDER_NOT_FOUND: "invalid",
  INVALID_REMINDER_TIME: "error",
  APPOINTMENT_NOT_FOUND: "error",
  DUPLICATE_REMINDER: "error",
  REMINDER_NOT_CANCELLABLE: "error",
  STORAGE_FULL: "error",
  STORAGE_FAILURE: "error",
  AGENDA_FAILURE: "error",
  CLOCK_FAILURE: "error",
  DEPENDENCY_FAILURE: "error",
};

export function answerFailure(code: ReminderErrorCode): AnswerOutcome {
  return { status: failureByCode[code] };
}
