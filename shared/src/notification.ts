import { finish, readObject } from "./contract-error.ts";
import type {
  ContractIssue,
  FieldReader,
  ParseResult,
} from "./contract-error.ts";

export const notificationKinds = ["reminder-before", "done-question"] as const;
export const notificationAnswerValues = ["done", "not-done"] as const;

export type NotificationKind = (typeof notificationKinds)[number];

export type NotificationAnswer = {
  readonly value: (typeof notificationAnswerValues)[number];
  readonly answeredAt: string;
};

type NotificationBase = {
  readonly id: string;
  readonly appointmentId: string;
  readonly dueAt: string;
  readonly text: string;
};

export type ReminderBefore = NotificationBase & {
  readonly kind: "reminder-before";
  readonly state:
    | { readonly status: "pending" }
    | { readonly status: "sent"; readonly sentAt: string };
};

export type DoneQuestion = NotificationBase & {
  readonly kind: "done-question";
  readonly state:
    | { readonly status: "pending" }
    | { readonly status: "sent"; readonly sentAt: string }
    | {
        readonly status: "answered";
        readonly sentAt: string;
        readonly answer: NotificationAnswer;
      };
};

export type Notification = ReminderBefore | DoneQuestion;

type State = ReminderBefore["state"] | DoneQuestion["state"];

const stateKeys = {
  pending: ["status"],
  sent: ["status", "sentAt"],
  answered: ["status", "sentAt", "answer"],
};
const stateStatuses = ["pending", "sent", "answered"] as const;

function parseAnswerAt(
  input: unknown,
  path: string,
  issues: ContractIssue[],
): NotificationAnswer | undefined {
  const r = readObject(input, path, issues, ["value", "answeredAt"]);
  const value = r?.oneOf("value", notificationAnswerValues, "unknown answer value");
  const answeredAt = r?.timestamp("answeredAt");
  if (value === undefined || answeredAt === undefined) return undefined;
  return { value, answeredAt };
}

function parseState(
  kind: NotificationKind,
  input: unknown,
  path: string,
  issues: ContractIssue[],
): State | undefined {
  const status = readObject(input, "", [], ["status"])?.raw("status");
  const known = stateStatuses.find((item) => item === status);
  const statusIssue =
    known === undefined
      ? "unknown notification status"
      : known === "answered" && kind !== "done-question"
        ? "only a done-question can be answered"
        : undefined;
  const r = readObject(
    input,
    path,
    issues,
    stateKeys[known ?? "answered"],
  );
  if (r !== undefined && statusIssue !== undefined) {
    r.fail("status", statusIssue);
    return undefined;
  }
  if (r === undefined || known === undefined || known === "pending") {
    return known === "pending" ? { status: known } : undefined;
  }
  const sentAt = r.timestamp("sentAt");
  if (known === "sent") {
    return sentAt === undefined ? undefined : { status: known, sentAt };
  }
  if (r.raw("answer") === undefined) {
    r.fail("answer", "required when answered");
    return undefined;
  }
  const answer = r.object("answer", parseAnswerAt);
  if (sentAt === undefined || answer === undefined) return undefined;
  if (Date.parse(answer.answeredAt) < Date.parse(sentAt)) {
    r.fail("answer.answeredAt", "must not be before sentAt");
    return undefined;
  }
  return { status: known, sentAt, answer };
}

export function parseNotificationAnswer(
  input: unknown,
): ParseResult<NotificationAnswer> {
  const issues: ContractIssue[] = [];
  return finish(issues, parseAnswerAt(input, "", issues));
}

function readNotification(
  r: FieldReader,
  issues: ContractIssue[],
): Notification | undefined {
  const id = r.string("id");
  const appointmentId = r.string("appointmentId");
  const dueAt = r.timestamp("dueAt");
  const text = r.string("text");
  const kind = r.oneOf("kind", notificationKinds, "unknown notification kind");
  const state =
    kind && parseState(kind, r.raw("state"), "state", issues);
  if (
    id === undefined ||
    appointmentId === undefined ||
    dueAt === undefined ||
    text === undefined ||
    kind === undefined ||
    state === undefined
  ) {
    return undefined;
  }
  const base = { id, appointmentId, dueAt, text };
  if (kind === "reminder-before") {
    return state.status === "answered"
      ? undefined
      : { ...base, kind, state };
  }
  return { ...base, kind, state };
}

export function parseNotification(input: unknown): ParseResult<Notification> {
  const issues: ContractIssue[] = [];
  const r = readObject(input, "", issues, [
    "id",
    "appointmentId",
    "dueAt",
    "text",
    "kind",
    "state",
  ]);
  return finish(issues, r && readNotification(r, issues));
}
