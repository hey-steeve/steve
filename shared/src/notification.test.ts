import { describe, expect, expectTypeOf, it } from "vitest";
import {
  notificationAnswerValues,
  notificationKinds,
  parseNotification,
  parseNotificationAnswer,
} from "./index.js";
import type {
  ContractError,
  DoneQuestion,
  Notification,
  NotificationAnswer,
  ReminderBefore,
} from "./index.js";

const reminder = {
  id: "notif-1",
  appointmentId: "appt-1",
  dueAt: "2026-12-04T08:00:00Z",
  text: "Rappel synthétique",
  kind: "reminder-before",
  state: { status: "sent", sentAt: "2026-12-04T08:00:05Z" },
} satisfies ReminderBefore;

const answeredQuestion = {
  id: "notif-2",
  appointmentId: "appt-1",
  dueAt: "2026-12-04T12:00:00+01:00",
  text: "Question synthétique",
  kind: "done-question",
  state: {
    status: "answered",
    sentAt: "2026-12-04T12:00:05Z",
    answer: { value: "done", answeredAt: "2026-12-04T12:05:00Z" },
  },
} satisfies DoneQuestion;

const answer = {
  value: "not-done",
  answeredAt: "2026-12-04T12:05:00Z",
} satisfies NotificationAnswer;

function paths(result: {
  readonly ok: boolean;
  readonly error?: ContractError;
}): readonly string[] {
  return result.error?.issues.map((issue) => issue.path) ?? [];
}

function patched(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...base, ...patch };
}

function without(
  base: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(base).filter(([k]) => k !== key));
}

describe("parseNotification", () => {
  it("returns a deep-equal copy for a reminder-before", () => {
    const result = parseNotification(reminder);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(reminder);
    expect(result.value).not.toBe(reminder);
    expect(result.value.state).not.toBe(reminder.state);
  });

  it("returns a deep-equal copy for an answered done-question", () => {
    const result = parseNotification(answeredQuestion);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(answeredQuestion);
    expect(result.value).not.toBe(answeredQuestion);
    if (
      result.value.kind === "done-question" &&
      result.value.state.status === "answered"
    ) {
      expect(result.value.state.answer).not.toBe(
        answeredQuestion.state.answer,
      );
    }
  });

  it("accepts pending and sent states for both kinds", () => {
    const states = [
      { status: "pending" },
      { status: "sent", sentAt: "2026-12-04T08:00:05Z" },
    ];
    for (const kind of notificationKinds) {
      for (const state of states) {
        const result = parseNotification(patched(reminder, { kind, state }));
        expect(result.ok).toBe(true);
      }
    }
  });

  it("accepts an answer at the same instant as sentAt", () => {
    const result = parseNotification(
      patched(answeredQuestion, {
        state: {
          status: "answered",
          sentAt: "2026-12-04T12:00:05Z",
          answer: { value: "done", answeredAt: "2026-12-04T12:00:05Z" },
        },
      }),
    );
    expect(result.ok).toBe(true);
  });

  const answeredState = answeredQuestion.state;
  it.each<readonly [string, unknown, string]>([
    ["non-object input", "nope", ""],
    ["null input", null, ""],
    ["array input", [], ""],
    ["missing id", without(reminder, "id"), "id"],
    ["empty id", patched(reminder, { id: "" }), "id"],
    ["wrong type id", patched(reminder, { id: 3 }), "id"],
    [
      "missing appointmentId",
      without(reminder, "appointmentId"),
      "appointmentId",
    ],
    [
      "empty appointmentId",
      patched(reminder, { appointmentId: "" }),
      "appointmentId",
    ],
    ["missing dueAt", without(reminder, "dueAt"), "dueAt"],
    ["date-only dueAt", patched(reminder, { dueAt: "2026-12-04" }), "dueAt"],
    [
      "dueAt without zone",
      patched(reminder, { dueAt: "2026-12-04T08:00:00" }),
      "dueAt",
    ],
    [
      "impossible dueAt",
      patched(reminder, { dueAt: "2026-13-45T08:00:00Z" }),
      "dueAt",
    ],
    [
      "calendar-invalid dueAt",
      patched(reminder, { dueAt: "2026-02-30T09:30:00Z" }),
      "dueAt",
    ],
    [
      "calendar-invalid sentAt",
      patched(reminder, {
        state: { status: "sent", sentAt: "2026-02-30T09:30:00Z" },
      }),
      "state.sentAt",
    ],
    [
      "calendar-invalid sentAt in an answered state",
      patched(answeredQuestion, {
        state: { ...answeredState, sentAt: "2026-02-30T09:30:00Z" },
      }),
      "state.sentAt",
    ],
    [
      "calendar-invalid answeredAt",
      patched(answeredQuestion, {
        state: {
          ...answeredState,
          sentAt: "2026-01-01T00:00:00Z",
          answer: { value: "done", answeredAt: "2026-02-30T09:30:00Z" },
        },
      }),
      "state.answer.answeredAt",
    ],
    [
      "29 Feb in a common year",
      patched(reminder, { dueAt: "2027-02-29T09:30:00Z" }),
      "dueAt",
    ],
    [
      "status __proto__",
      patched(reminder, { state: { status: "__proto__" } }),
      "state.status",
    ],
    [
      "status constructor",
      patched(reminder, { state: { status: "constructor" } }),
      "state.status",
    ],
    [
      "own __proto__ key",
      JSON.parse(
        '{"id":"n","appointmentId":"a","dueAt":"2026-12-04T08:00:00Z","text":"t","kind":"reminder-before","state":{"status":"pending"},"__proto__":{"x":1}}',
      ),
      "__proto__",
    ],
    ["missing text", without(reminder, "text"), "text"],
    ["empty text", patched(reminder, { text: "" }), "text"],
    ["wrong type text", patched(reminder, { text: 1 }), "text"],
    ["missing kind", without(reminder, "kind"), "kind"],
    ["unknown kind", patched(reminder, { kind: "other" }), "kind"],
    ["unknown extra key", patched(reminder, { extra: 1 }), "extra"],
    ["missing state", without(reminder, "state"), "state"],
    ["non-object state", patched(reminder, { state: "sent" }), "state"],
    [
      "unknown status",
      patched(reminder, { state: { status: "lost" } }),
      "state.status",
    ],
    [
      "sent without sentAt",
      patched(reminder, { state: { status: "sent" } }),
      "state.sentAt",
    ],
    [
      "sent with bad sentAt",
      patched(reminder, { state: { status: "sent", sentAt: "yesterday" } }),
      "state.sentAt",
    ],
    [
      "pending with sentAt",
      patched(reminder, {
        state: { status: "pending", sentAt: "2026-12-04T08:00:05Z" },
      }),
      "state.sentAt",
    ],
    [
      "sent with extra key",
      patched(reminder, {
        state: { status: "sent", sentAt: "2026-12-04T08:00:05Z", x: 1 },
      }),
      "state.x",
    ],
    [
      "reminder-before answered",
      patched(reminder, { state: answeredState }),
      "state.status",
    ],
    [
      "answered without answer",
      patched(answeredQuestion, {
        state: without(answeredState, "answer"),
      }),
      "state.answer",
    ],
    [
      "answered without sentAt",
      patched(answeredQuestion, {
        state: without(answeredState, "sentAt"),
      }),
      "state.sentAt",
    ],
    [
      "answered with extra key",
      patched(answeredQuestion, { state: { ...answeredState, x: 1 } }),
      "state.x",
    ],
    [
      "answer not an object",
      patched(answeredQuestion, {
        state: { ...answeredState, answer: "done" },
      }),
      "state.answer",
    ],
    [
      "answer value outside list",
      patched(answeredQuestion, {
        state: {
          ...answeredState,
          answer: { value: "maybe", answeredAt: "2026-12-04T12:05:00Z" },
        },
      }),
      "state.answer.value",
    ],
    [
      "answeredAt before sentAt",
      patched(answeredQuestion, {
        state: {
          ...answeredState,
          answer: { value: "done", answeredAt: "2026-12-04T12:00:04Z" },
        },
      }),
      "state.answer.answeredAt",
    ],
    [
      "answeredAt before sentAt across offsets",
      patched(answeredQuestion, {
        state: {
          ...answeredState,
          sentAt: "2026-12-04T12:00:00Z",
          answer: { value: "done", answeredAt: "2026-12-04T12:30:00+02:00" },
        },
      }),
      "state.answer.answeredAt",
    ],
  ])("rejects %s", (_name, input, path) => {
    const result = parseNotification(input);
    expect(result.ok).toBe(false);
    expect(paths(result)).toEqual([path]);
  });

  it("ignores inherited properties", () => {
    const result = parseNotification(
      Object.create({
        id: "n",
        appointmentId: "a",
        dueAt: "2026-12-04T08:00:00Z",
        text: "t",
        kind: "reminder-before",
        state: { status: "pending" },
      }),
    );
    expect(result.ok).toBe(false);
    expect(paths(result)).toEqual([
      "id",
      "appointmentId",
      "dueAt",
      "text",
      "kind",
    ]);
  });

  it("accepts a leap day", () => {
    const result = parseNotification(
      patched(reminder, { dueAt: "2028-02-29T09:30:00Z" }),
    );
    expect(result.ok).toBe(true);
  });
});

describe("parseNotificationAnswer", () => {
  it("returns a deep-equal copy", () => {
    const result = parseNotificationAnswer(answer);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(answer);
    expect(result.value).not.toBe(answer);
  });

  it("lists the answer values", () => {
    expect(notificationAnswerValues).toEqual(["done", "not-done"]);
  });

  it.each<readonly [string, unknown, string]>([
    ["non-object input", 1, ""],
    ["missing value", without(answer, "value"), "value"],
    ["value outside list", patched(answer, { value: "yes" }), "value"],
    ["missing answeredAt", without(answer, "answeredAt"), "answeredAt"],
    [
      "bad answeredAt",
      patched(answer, { answeredAt: "2026-12-04" }),
      "answeredAt",
    ],
    [
      "calendar-invalid answeredAt",
      patched(answer, { answeredAt: "2026-02-30T09:30:00Z" }),
      "answeredAt",
    ],
    ["unknown extra key", patched(answer, { extra: 1 }), "extra"],
  ])("rejects %s", (_name, input, path) => {
    const result = parseNotificationAnswer(input);
    expect(result.ok).toBe(false);
    expect(paths(result)).toEqual([path]);
  });
});

describe("notification types", () => {
  it("forbids illegal states", () => {
    const badReminder: ReminderBefore = {
      ...reminder,
      // @ts-expect-error a reminder-before cannot be answered
      state: answeredQuestion.state,
    };
    expect(badReminder.kind).toBe("reminder-before");

    const noAnswer: DoneQuestion = {
      ...answeredQuestion,
      // @ts-expect-error an answered state needs an answer
      state: { status: "answered", sentAt: "2026-12-04T12:00:05Z" },
    };
    expect(noAnswer.kind).toBe("done-question");

    // @ts-expect-error a sent state needs sentAt
    const noSentAt: ReminderBefore["state"] = { status: "sent" };
    expect(noSentAt.status).toBe("sent");
  });

  it("narrows on kind and status", () => {
    expectTypeOf<Notification>().toEqualTypeOf<ReminderBefore | DoneQuestion>();
    expectTypeOf<NotificationAnswer["value"]>().toEqualTypeOf<
      "done" | "not-done"
    >();
  });
});
