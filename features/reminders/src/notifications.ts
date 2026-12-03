import { notificationAnswerValues, parseNotification } from "@steve/shared";
import type {
  ActionLogWriter,
  Notification,
  NotificationKind,
} from "@steve/shared";
import { reminderLimits } from "./contracts.ts";
import type {
  AgendaAppointment,
  AgendaSource,
  ReminderError,
  ReminderResult,
} from "./contracts.ts";
import { compareNotifications } from "./notification-storage.ts";
import type { NotificationStorage } from "./notification-storage.ts";
import { parseTimestamp, validIdentifier, validateAppointment } from "./validation.ts";

export type PlanForAppointmentInput = {
  readonly appointmentId: string;
  readonly minutesBefore: number;
};

export type FollowUpState = "upcoming" | "awaiting-answer" | "done" | "not-done";

export type AnswerNotificationInput = {
  readonly notificationId: string;
  readonly value: (typeof notificationAnswerValues)[number];
};

export type AnswerNotificationOutput = {
  readonly followUp: FollowUpState;
  readonly notification: Notification;
};

/** Follow-up state of ONE appointment, read from its done-question. No question: upcoming. */
export function followUpState(notifications: readonly Notification[]): FollowUpState {
  let awaiting = false;
  for (const item of notifications) {
    if (item.kind !== "done-question") continue;
    if (item.state.status === "answered") {
      return item.state.answer.value === "done" ? "done" : "not-done";
    }
    if (item.state.status === "sent") awaiting = true;
  }
  return awaiting ? "awaiting-answer" : "upcoming";
}

export type NotificationDispatchOutcome =
  | { readonly notificationId: string; readonly outcome: "sent" }
  | {
      readonly notificationId: string;
      readonly outcome: "skipped";
      readonly reason:
        | "appointment-missing"
        | "agenda-unavailable"
        | "state-changed"
        | "rescheduled";
    }
  | {
      readonly notificationId: string;
      readonly outcome: "failed";
      readonly reason: "log-failed" | "storage-failed";
    };

export type NotificationDispatchReport = {
  readonly dispatchedAt: string;
  readonly outcomes: readonly NotificationDispatchOutcome[];
};

export type NotificationServiceDependencies = {
  readonly agendaSource: AgendaSource;
  readonly storage: NotificationStorage;
  readonly actionLog: ActionLogWriter;
  readonly now: () => Date;
};

export interface NotificationService {
  planForAppointment(
    input: PlanForAppointmentInput,
  ): Promise<ReminderResult<readonly Notification[]>>;
  dispatchDue(): Promise<ReminderResult<NotificationDispatchReport>>;
  list(): Promise<ReminderResult<readonly Notification[]>>;
  answer(input: AnswerNotificationInput): Promise<ReminderResult<AnswerNotificationOutput>>;
}

function failure<T>(
  code: ReminderError["code"],
  message: string,
  field?: string,
): ReminderResult<T> {
  return {
    ok: false,
    error: field === undefined ? { code, message } : { code, message, field },
  };
}

function readClock(now: () => Date): ReminderResult<{ iso: string; epoch: number }> {
  try {
    const value = now();
    const epoch = value.valueOf();
    if (!(value instanceof Date) || !Number.isFinite(epoch)) throw new Error();
    return { ok: true, value: { iso: value.toISOString(), epoch } };
  } catch {
    return failure("CLOCK_FAILURE", "Notification clock failed.");
  }
}

function snapshotAppointment(
  appointment: AgendaAppointment,
  appointmentId: string,
): ReminderResult<{ startAt: string; endAt: string | undefined }> {
  let id: unknown;
  let startAt: unknown;
  let endAt: unknown;
  try {
    id = appointment.id;
    startAt = appointment.startAt;
    endAt = appointment.endAt;
  } catch {
    return failure("AGENDA_FAILURE", "Agenda returned invalid appointment data.");
  }
  if (typeof id !== "string" || typeof startAt !== "string") {
    return failure("AGENDA_FAILURE", "Agenda returned invalid appointment data.");
  }
  const valid = validateAppointment({ id, startAt }, appointmentId);
  if (!valid.ok) return valid;
  if (endAt === undefined) return { ok: true, value: { startAt, endAt } };
  const start = parseTimestamp(startAt, "startAt");
  const end = parseTimestamp(endAt, "endAt");
  if (!start.ok || !end.ok || end.value.epoch <= start.value.epoch) {
    return failure("INVALID_INPUT", "endAt must be after startAt.", "endAt");
  }
  return { ok: true, value: { startAt, endAt: end.value.iso } };
}

function notificationText(kind: NotificationKind, startAt: string): string {
  return kind === "reminder-before"
    ? `Reminder: your appointment starts at ${startAt}.`
    : `Did your appointment of ${startAt} take place? Answer done or not done.`;
}

const START_SENTINEL = "\u0000";

/** Start time embedded in a stored text, or undefined when the text does not match the template. */
function embeddedStartEpoch(kind: NotificationKind, text: string): number | undefined {
  const parts = notificationText(kind, START_SENTINEL).split(START_SENTINEL);
  const [prefix, suffix] = parts;
  if (parts.length !== 2 || prefix === undefined || suffix === undefined) return undefined;
  if (
    text.length < prefix.length + suffix.length ||
    !text.startsWith(prefix) ||
    !text.endsWith(suffix)
  ) {
    return undefined;
  }
  const slice = text.slice(prefix.length, text.length - suffix.length);
  const parsed = parseTimestamp(slice, "startAt");
  return parsed.ok ? parsed.value.epoch : undefined;
}

function build(
  appointmentId: string,
  kind: NotificationKind,
  dueAt: string,
  startAt: string,
): ReminderResult<Notification> {
  const text = notificationText(kind, startAt);
  const parsed = parseNotification({
    id: `${appointmentId}:${kind}`,
    appointmentId,
    dueAt,
    text,
    kind,
    state: { status: "pending" },
  });
  return parsed.ok
    ? { ok: true, value: parsed.value }
    : failure("INVALID_INPUT", "Notification is invalid.");
}

export function createNotificationService(
  deps: NotificationServiceDependencies,
): NotificationService {
  const { agendaSource, storage, actionLog, now } = deps;

  async function listValid(): Promise<ReminderResult<Notification[]>> {
    try {
      const raw: unknown = await storage.list();
      if (!Array.isArray(raw) || raw.length > reminderLimits.storedReminders) {
        throw new Error();
      }
      const entries: readonly unknown[] = raw;
      const items: Notification[] = [];
      for (const entry of entries) {
        const parsed = parseNotification(entry);
        if (!parsed.ok) throw new Error();
        items.push(parsed.value);
      }
      return { ok: true, value: items.sort(compareNotifications) };
    } catch {
      return failure("STORAGE_FAILURE", "Notification storage failed.");
    }
  }

  const chains = new Map<string, Promise<void>>();

  // Per-id exclusive queue. One service instance only: not shared across instances.
  function runExclusive<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = chains.get(id) ?? Promise.resolve();
    const run = previous.then(task, task);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    chains.set(id, tail);
    void tail.then(() => {
      if (chains.get(id) === tail) chains.delete(id);
    });
    return run;
  }

  async function answerLocked(
    id: string,
    value: (typeof notificationAnswerValues)[number],
    clock: { iso: string; epoch: number },
  ): Promise<ReminderResult<AnswerNotificationOutput>> {
  let original: Notification;
  try {
    const raw: unknown = await storage.get(id);
    if (raw === null) {
      return failure("REMINDER_NOT_FOUND", "Notification was not found.", "notificationId");
    }
    const parsed = parseNotification(raw);
    if (!parsed.ok || parsed.value.id !== id) throw new Error();
    original = parsed.value;
  } catch {
    return failure("STORAGE_FAILURE", "Notification storage failed.");
  }
  if (original.kind !== "done-question") {
    return failure("INVALID_INPUT", "Only a done-question can be answered.", "notificationId");
  }
  const state = original.state;
  if (state.status === "pending") {
    return failure("INVALID_INPUT", "Notification was not sent yet.", "notificationId");
  }
  if (state.status === "answered") {
    return failure("INVALID_INPUT", "Notification was already answered.", "notificationId");
  }
  if (clock.epoch < Date.parse(state.sentAt)) {
    return failure("CLOCK_FAILURE", "Notification clock failed.");
  }
  const checked = parseNotification({
    ...original,
    state: {
      status: "answered",
      sentAt: state.sentAt,
      answer: { value, answeredAt: clock.iso },
    },
  });
  if (!checked.ok) return failure("CLOCK_FAILURE", "Notification clock failed.");
  const answered = checked.value;
  try {
    const replaced = await storage.replace(id, "sent", answered);
    if (replaced === "not-found") {
      return failure("REMINDER_NOT_FOUND", "Notification was not found.", "notificationId");
    }
    if (replaced === "state-conflict") {
      return failure("INVALID_INPUT", "Notification state conflict.", "notificationId");
    }
    if (replaced !== "updated") throw new Error();
  } catch {
    return failure("STORAGE_FAILURE", "Notification storage failed.");
  }
  let logged = false;
  try {
    const result = await actionLog.append({
      actor: { kind: "user" },
      action: "answer",
      at: clock.iso,
      subject: { kind: "answer", id },
      outcome: { status: "success", detail: `answer=${value}` },
    });
    logged = result.ok === true;
  } catch {
    logged = false;
  }
  if (!logged) {
    let restored = "";
    try {
      restored = await storage.replace(id, "answered", original);
    } catch {
      // restored stays empty: reported as a storage failure.
    }
    return restored === "updated"
      ? failure("DEPENDENCY_FAILURE", "Answer was not logged.")
      : failure("STORAGE_FAILURE", "Answer is stored but was not logged.");
  }
  return {
    ok: true,
    value: { followUp: followUpState([answered]), notification: structuredClone(answered) },
  };
  }

  async function dispatchOne(
    item: Notification,
    iso: string,
  ): Promise<NotificationDispatchOutcome> {
    const notificationId = item.id;
    try {
      const stored: unknown = await storage.get(notificationId);
      if (stored !== null) {
        const current = parseNotification(stored);
        if (!current.ok || current.value.state.status !== "pending") {
          return { notificationId, outcome: "skipped", reason: "state-changed" };
        }
      }
      let appointment: AgendaAppointment | null | undefined;
      try {
        appointment = await agendaSource.getAppointment(item.appointmentId);
      } catch {
        appointment = undefined;
      }
      if (appointment === null || appointment === undefined) {
        const reason = appointment === null ? "appointment-missing" : "agenda-unavailable";
        return { notificationId, outcome: "skipped", reason };
      }
      const snapshot = snapshotAppointment(appointment, item.appointmentId);
      if (!snapshot.ok) {
        const reason = snapshot.error.field === "endAt" ? "rescheduled" : "agenda-unavailable";
        return { notificationId, outcome: "skipped", reason };
      }
      const currentStart = parseTimestamp(snapshot.value.startAt, "startAt");
      const storedStart = embeddedStartEpoch(item.kind, item.text);
      const endMatches =
        item.kind !== "done-question" ||
        (snapshot.value.endAt !== undefined &&
          Date.parse(snapshot.value.endAt) === Date.parse(item.dueAt));
      if (!currentStart.ok || storedStart !== currentStart.value.epoch || !endMatches) {
        return { notificationId, outcome: "skipped", reason: "rescheduled" };
      }
      const sent: Notification = { ...item, state: { status: "sent", sentAt: iso } };
      const replaced = await storage.replace(notificationId, "pending", sent);
      if (replaced !== "updated") {
        return { notificationId, outcome: "skipped", reason: "state-changed" };
      }
      let logged = false;
      try {
        const result = await actionLog.append({
          actor: { kind: "steve" },
          action: "notification-sent",
          at: iso,
          subject: { kind: "notification", id: notificationId },
          outcome: { status: "success", detail: `kind=${item.kind}` },
        });
        logged = result.ok === true;
      } catch {
        logged = false;
      }
      if (logged) {
        return { notificationId, outcome: "sent" };
      }
      let restored = "";
      try {
        restored = await storage.replace(notificationId, "sent", item);
      } catch {
        // restored stays empty: reported as storage-failed.
      }
      return {
        notificationId,
        outcome: "failed",
        reason: restored === "updated" ? "log-failed" : "storage-failed",
      };
    } catch {
      return { notificationId, outcome: "failed", reason: "storage-failed" };
    }
  }

  return {
    async answer(input) {
      let rawId: unknown;
      let rawValue: unknown;
      try {
        rawId = input.notificationId;
        rawValue = input.value;
      } catch {
        return failure("INVALID_INPUT", "Answer input is invalid.");
      }
      const value = notificationAnswerValues.find((item) => item === rawValue);
      if (value === undefined) {
        return failure("INVALID_INPUT", "value must be done or not-done.", "value");
      }
      if (typeof rawId !== "string" || rawId === "") {
        return failure("INVALID_INPUT", "notificationId is invalid.", "notificationId");
      }
      const clock0 = readClock(now);
      if (!clock0.ok) return clock0;
      return runExclusive(rawId, async () => {
        const clock = readClock(now);
        if (!clock.ok) return clock;
        return answerLocked(rawId, value, clock.value);
      });
    },

    async planForAppointment(input) {
      let rawId: unknown;
      let rawMinutes: unknown;
      try {
        rawId = input.appointmentId;
        rawMinutes = input.minutesBefore;
      } catch {
        return failure("INVALID_INPUT", "Plan input is invalid.");
      }
      const id = validIdentifier(rawId, "appointmentId");
      if (!id.ok || id.value !== rawId) {
        return failure("INVALID_INPUT", "appointmentId is invalid.", "appointmentId");
      }
      if (
        typeof rawMinutes !== "number" ||
        !Number.isInteger(rawMinutes) ||
        rawMinutes < 1 ||
        rawMinutes > reminderLimits.appointmentPlanMinutesBefore
      ) {
        return failure("INVALID_INPUT", "minutesBefore is invalid.", "minutesBefore");
      }
      const appointmentId = id.value;
      let appointment: AgendaAppointment | null;
      try {
        appointment = await agendaSource.getAppointment(appointmentId);
      } catch {
        return failure("AGENDA_FAILURE", "Agenda lookup failed.");
      }
      if (appointment === null) {
        return failure("APPOINTMENT_NOT_FOUND", "Appointment was not found in Agenda.");
      }
      const snapshot = snapshotAppointment(appointment, appointmentId);
      if (!snapshot.ok) return snapshot;
      const clock = readClock(now);
      if (!clock.ok) return clock;
      const { startAt, endAt } = snapshot.value;
      const start = parseTimestamp(startAt, "startAt");
      if (!start.ok) return failure("AGENDA_FAILURE", "Agenda returned invalid appointment data.");
      const remindAt = start.value.epoch - rawMinutes * 60_000;
      if (remindAt <= clock.value.epoch) {
        return failure(
          "INVALID_REMINDER_TIME",
          "The reminder time must be in the future.",
          "minutesBefore",
        );
      }
      const built = [
        build(appointmentId, "reminder-before", new Date(remindAt).toISOString(), startAt),
        ...(endAt === undefined ? [] : [build(appointmentId, "done-question", endAt, startAt)]),
      ];
      const notifications: Notification[] = [];
      for (const item of built) {
        if (!item.ok) return item;
        notifications.push(item.value);
      }
      try {
        for (const item of notifications) {
          if ((await storage.get(item.id)) !== null) {
            return failure("DUPLICATE_REMINDER", "Notifications are already planned.");
          }
        }
        for (const item of notifications) {
          const created = await storage.create(item);
          if (created === "duplicate") {
            return failure("DUPLICATE_REMINDER", "Notifications are already planned.");
          }
          if (created === "full") {
            return failure("STORAGE_FULL", "Notification storage is full.");
          }
          if (created !== "created") throw new Error();
        }
      } catch {
        return failure("STORAGE_FAILURE", "Notification storage failed.");
      }
      return { ok: true, value: structuredClone(notifications) };
    },

    async dispatchDue() {
      const clock = readClock(now);
      if (!clock.ok) return clock;
      const { iso, epoch } = clock.value;
      const all = await listValid();
      if (!all.ok) return all;
      const due = all.value.filter(
        (item) => item.state.status === "pending" && Date.parse(item.dueAt) <= epoch,
      );
      const outcomes: NotificationDispatchOutcome[] = [];
      for (const item of due) {
        outcomes.push(await runExclusive(item.id, () => dispatchOne(item, iso)));
      }
      return { ok: true, value: { dispatchedAt: iso, outcomes } };
    },

    async list() {
      return listValid();
    },
  };
}
