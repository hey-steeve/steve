import { expect, it } from "vitest";
import { advanceMessageKey, answerFailure, dispatchedOutcome, nextDueAt, parseAnswerValue, parseNotificationId } from "./outcome";

it.each([["n-1", "n-1"], ["", undefined], ["x".repeat(201), undefined], ["x".repeat(200), "x".repeat(200)], [1, undefined], [null, undefined], [{}, undefined]])(
  "validates the notification id %j", (input, expected) => {
    expect(parseNotificationId(input)).toBe(expected);
  },
);

it.each([["done", "done"], ["not-done", "not-done"], ["Done", undefined], ["", undefined], [true, undefined], [undefined, undefined]])(
  "validates the answer value %j", (input, expected) => {
    expect(parseAnswerValue(input)).toBe(expected);
  },
);

it("picks the earliest pending dueAt strictly after now", () => {
  const now = new Date("2026-12-05T10:00:00Z");
  const items = [
    { dueAt: "2026-12-05T10:00:00Z", state: { status: "pending" } },
    { dueAt: "2026-12-06T10:00:00Z", state: { status: "pending" } },
    { dueAt: "2026-12-05T12:00:00Z", state: { status: "pending" } },
    { dueAt: "2026-12-05T11:00:00Z", state: { status: "sent" } },
  ];
  expect(nextDueAt(items, now)?.toISOString()).toBe("2026-12-05T12:00:00.000Z");
  expect(nextDueAt(items.slice(3), now)).toBeUndefined();
  expect(nextDueAt([], now)).toBeUndefined();
});

it("counts only sent outcomes", () => {
  expect(dispatchedOutcome([{ outcome: "sent" }, { outcome: "skipped" }, { outcome: "sent" }, { outcome: "failed" }])).toEqual({ status: "dispatched", sent: 2 });
});

it("maps every advance status to its key and every error code to a safe outcome", () => {
  expect(advanceMessageKey({ status: "dispatched", sent: 1 })).toBe("reminders.advance.dispatched");
  expect(advanceMessageKey({ status: "nothing-due" })).toBe("reminders.advance.nothing");
  expect(advanceMessageKey({ status: "error" })).toBe("reminders.advance.error");
  expect(answerFailure("REMINDER_NOT_FOUND")).toEqual({ status: "invalid" });
  expect(answerFailure("INVALID_INPUT")).toEqual({ status: "invalid" });
  expect(answerFailure("STORAGE_FAILURE")).toEqual({ status: "error" });
});
