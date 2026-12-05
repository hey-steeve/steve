import type { ActionLog } from "@steve/action-log";
import type { Agenda, ConfirmedAppointment } from "@steve/agenda";
import type { NotificationService, ReminderError } from "@steve/reminders";
import type { NewActionLogEntry } from "@steve/shared";
import { planFollowUp } from "./follow-up.ts";
import type { PendingConfirmation, PendingConfirmationStore, PendingReason } from "./pending-confirmations.ts";
import { parsePendingConfirmation, PendingConfirmationsFullError } from "./pending-confirmations.ts";

type Planned = Extract<Awaited<ReturnType<NotificationService["planForAppointment"]>>, { ok: true }>["value"];

export type ReceiveEmailConfirmationResult =
  | { readonly status: "pending"; readonly confirmation: PendingConfirmation }
  | { readonly status: "duplicate" }
  | { readonly status: "rejected"; readonly reason: "invalid-event" }
  | { readonly status: "error"; readonly reason: "store-full" | "store-failed" | "log-failed" };

export type ValidateEmailConfirmationResult =
  | { readonly status: "validated"; readonly appointmentId: string; readonly calendar: "existing"; readonly notifications: Planned }
  | { readonly status: "already-validated"; readonly appointmentId: string }
  | { readonly status: "pending"; readonly reason: Exclude<PendingReason, "log-failed"> }
  | { readonly status: "ignored" }
  | { readonly status: "unknown" }
  | { readonly status: "error"; readonly reason: string };

/** A "validation-unfinished" record must be finished with validate (it reconciles), not ignored. */
export type IgnoreEmailConfirmationResult =
  | { readonly status: "ignored" }
  | { readonly status: "already-ignored" }
  | { readonly status: "already-validated"; readonly appointmentId: string }
  | { readonly status: "unknown" }
  | { readonly status: "error"; readonly reason: "store-failed" | "log-failed" | "validation-unfinished" };

export type EmailConfirmationDeps = {
  readonly agenda: Agenda;
  readonly actionLog: Pick<ActionLog, "read" | "append">;
  readonly notifications: NotificationService;
  readonly store: PendingConfirmationStore;
  readonly runExclusive: <T>(id: string, task: () => Promise<T>) => Promise<T>;
  readonly now: () => Date;
};

const LOCK = "pending-confirmations";
const CLOCK_MESSAGE = "journey: invalid clock";

type Decision =
  | { readonly kind: "same"; readonly match: ConfirmedAppointment }
  | { readonly kind: "pending"; readonly reason: Exclude<PendingReason, "log-failed"> };

/**
 * Match rule. Same reference is the same appointment. Practitioner and time alone is ambiguous.
 * No match: the email has no location, so it stays pending. Never a default location.
 */
export function decide(record: PendingConfirmation, entries: readonly ConfirmedAppointment[]): Decision {
  const { reference, startsAt, endsAt, practitionerName } = record.confirmation;
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  const matches = entries.filter((e) => e.confirmation.reference === reference);
  if (matches.length > 1) return { kind: "pending", reason: "ambiguous-reference" };
  const match = matches[0];
  if (match !== undefined) {
    if (Date.parse(match.startsAt) !== start || Date.parse(match.endsAt) !== end) {
      return { kind: "pending", reason: "time-mismatch" };
    }
    if (practitionerName !== undefined && practitionerName !== match.practitioner.name) {
      return { kind: "pending", reason: "practitioner-mismatch" };
    }
    return { kind: "same", match };
  }
  if (
    practitionerName !== undefined &&
    entries.some(
      (e) => e.practitioner.name === practitionerName && Date.parse(e.startsAt) === start && Date.parse(e.endsAt) === end,
    )
  ) {
    return { kind: "pending", reason: "ambiguous-practitioner-time" };
  }
  return { kind: "pending", reason: practitionerName === undefined ? "missing-practitioner" : "missing-location" };
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/**
 * The event is already structured by the inbox. Each field is read once; the store parser checks shapes, limits and dates.
 * Only `provenance.providerMessageId` is kept, as the record id. The other provenance fields are ignored.
 * A document event or a missing owner validation flag is rejected.
 */
function recordFromEvent(event: unknown): PendingConfirmation | undefined {
  const type = field(event, "type");
  const requiresOwnerValidation = field(event, "requiresOwnerValidation");
  const provenance = field(event, "provenance");
  const confirmation = field(event, "confirmation");
  if (type !== "appointment-confirmation-received" || requiresOwnerValidation !== true) return undefined;
  const id = field(provenance, "providerMessageId");
  if (typeof provenance !== "object" || provenance === null) return undefined;
  try {
    return parsePendingConfirmation({ id, confirmation, status: "pending" });
  } catch {
    return undefined;
  }
}

export function createEmailConfirmation(deps: EmailConfirmationDeps) {
  const { agenda, actionLog, notifications, store, runExclusive, now } = deps;

  const clock = (): string => {
    const value = now();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new TypeError(CLOCK_MESSAGE);
    return value.toISOString();
  };

  async function log(entry: Omit<NewActionLogEntry, "at">, at: string): Promise<boolean> {
    try {
      const result = await actionLog.append({ ...entry, at });
      return result.ok;
    } catch {
      return false;
    }
  }

  const update = (record: PendingConfirmation): boolean => {
    try {
      store.update(record);
      return true;
    } catch {
      return false;
    }
  };

  async function existingReminders(
    appointmentId: string,
  ): Promise<{ readonly ok: true; readonly value: Planned } | { readonly ok: false; readonly code: ReminderError["code"] }> {
    try {
      const listed = await notifications.list();
      if (!listed.ok) return { ok: false, code: listed.error.code };
      return { ok: true, value: listed.value.filter((n) => n.appointmentId === appointmentId) };
    } catch {
      return { ok: false, code: "STORAGE_FAILURE" };
    }
  }

  async function receiveLocked(event: unknown): Promise<ReceiveEmailConfirmationResult> {
    const record = recordFromEvent(event);
    if (record === undefined) return { status: "rejected", reason: "invalid-event" };
    try {
      if (store.get(record.id) !== undefined) return { status: "duplicate" };
    } catch {
      return { status: "error", reason: "store-failed" };
    }
    const at = clock();
    try {
      if (store.add(record) === "exists") return { status: "duplicate" };
    } catch (error) {
      if (error instanceof PendingConfirmationsFullError) return { status: "error", reason: "store-full" };
      return { status: "error", reason: "store-failed" };
    }
    const logged = await log({
      actor: { kind: "steve" },
      action: "email-confirmation-received",
      outcome: { status: "success", detail: "stored as pending" },
      subject: { kind: "email", id: record.id },
    }, at);
    if (!logged) {
      try {
        store.remove(record.id);
      } catch {
        return { status: "error", reason: "store-failed" };
      }
      return { status: "error", reason: "log-failed" };
    }
    return { status: "pending", confirmation: structuredClone(record) };
  }

  async function validateLocked(id: string): Promise<ValidateEmailConfirmationResult> {
    let record: PendingConfirmation | undefined;
    try {
      record = store.get(id);
    } catch {
      return { status: "error", reason: "store-failed" };
    }
    if (record === undefined) return { status: "unknown" };
    if (record.status === "ignored") return { status: "ignored" };
    if (record.status === "validated" && record.appointmentId !== undefined) {
      return { status: "already-validated", appointmentId: record.appointmentId };
    }
    let listed: ReturnType<Agenda["list"]>;
    try {
      listed = agenda.list();
    } catch {
      return { status: "error", reason: "calendar-unavailable" };
    }
    if (listed.status === "error") return { status: "error", reason: "calendar-unavailable" };

    const decision = decide(record, listed.value);
    if (decision.kind === "pending") {
      if (!update({ ...record, status: "pending", pendingReason: decision.reason })) return { status: "error", reason: "store-failed" };
      return { status: "pending", reason: decision.reason };
    }
    const appointmentId = decision.match.id;
    const at = clock();
    // Past the cutoff the planner cannot plan: accept only reminders already planned, and log nothing otherwise.
    let preExisting: Planned | undefined;
    if (Date.parse(decision.match.startsAt) - 60 * 60_000 <= Date.parse(at)) {
      const found = await existingReminders(appointmentId);
      if (!found.ok) return { status: "error", reason: found.code };
      if (found.value.length === 0) return { status: "error", reason: "INVALID_REMINDER_TIME" };
      preExisting = found.value;
    }
    // Reconcile reminders first. Log success and store update only follow a resolved reminders step.
    let reminders: Planned = [];
    if (preExisting !== undefined) {
      reminders = preExisting;
    } else {
      const planned = await planFollowUp({ appointmentId, minutesBefore: 60 }, notifications);
      if (planned.ok) {
        reminders = planned.value;
      } else if (planned.error.code === "CLOCK_FAILURE") {
        throw new TypeError(CLOCK_MESSAGE);
      } else if (planned.error.code === "INVALID_REMINDER_TIME") {
        // Clock moved past the cutoff during planning: accept only reminders already planned.
        const found = await existingReminders(appointmentId);
        if (!found.ok) return { status: "error", reason: found.code };
        if (found.value.length === 0) return { status: "error", reason: planned.error.code };
        reminders = found.value;
      } else if (planned.error.code !== "DUPLICATE_REMINDER") {
        return { status: "error", reason: planned.error.code };
      }
    }
    const pendingLogFailed = (): ValidateEmailConfirmationResult =>
      update({ ...record, status: "pending", pendingReason: "log-failed" })
        ? { status: "error", reason: "log-failed" }
        : { status: "error", reason: "store-failed" };
    let alreadyLogged: boolean;
    try {
      const entries = await actionLog.read({ subject: { kind: "email", id } });
      alreadyLogged = entries.some((e) => e.action === "email-confirmation-validated" && e.outcome.status === "success");
    } catch {
      return pendingLogFailed();
    }
    if (
      !alreadyLogged &&
      !(await log({
        actor: { kind: "user" },
        action: "email-confirmation-validated",
        outcome: { status: "success", detail: "validated, linked to existing calendar entry" },
        subject: { kind: "email", id },
      }, at))
    ) {
      return pendingLogFailed();
    }
    const { pendingReason: _cleared, ...rest } = record;
    if (!update({ ...rest, status: "validated", appointmentId })) return { status: "error", reason: "store-failed" };
    return { status: "validated", appointmentId, calendar: "existing", notifications: reminders };
  }

  async function ignoreLocked(id: unknown): Promise<IgnoreEmailConfirmationResult> {
    if (typeof id !== "string" || id === "") return { status: "unknown" };
    try {
      const record = store.get(id);
      if (record === undefined) return { status: "unknown" };
      if (record.status === "ignored") return { status: "already-ignored" };
      if (record.status === "validated" && record.appointmentId !== undefined) {
        return { status: "already-validated", appointmentId: record.appointmentId };
      }
      if (record.pendingReason === "log-failed") return { status: "error", reason: "validation-unfinished" };
      try {
        const entries = await actionLog.read({ subject: { kind: "email", id } });
        if (entries.some((e) => e.action === "email-confirmation-validated" && e.outcome.status === "success")) {
          return { status: "error", reason: "validation-unfinished" };
        }
      } catch {
        return { status: "error", reason: "log-failed" };
      }
      const { pendingReason: _dropped, ...rest } = record;
      return store.update({ ...rest, status: "ignored" }) === "updated" ? { status: "ignored" } : { status: "unknown" };
    } catch {
      return { status: "error", reason: "store-failed" };
    }
  }

  return {
    ignoreEmailConfirmation: (id: string) => runExclusive(LOCK, () => ignoreLocked(id)),
    /** Throws when the store is corrupt: the return type is an array, so it has no error branch. */
    listPendingConfirmations: (): Promise<readonly PendingConfirmation[]> =>
      runExclusive(LOCK, () => Promise.resolve(store.list().filter((r) => r.status === "pending").map((r) => structuredClone(r)))),
    receiveEmailConfirmation: (event: unknown) => runExclusive(LOCK, () => receiveLocked(event)),
    validateEmailConfirmation: (id: string) => runExclusive(LOCK, () => validateLocked(id)),
  };
}
