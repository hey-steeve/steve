import type { Agenda, ConfirmedAppointment } from "@steve/agenda";
import type { NotificationService } from "@steve/reminders";
import type { ActionLogWriter, NewActionLogEntry } from "@steve/shared";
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
  | { readonly status: "unknown" }
  | { readonly status: "error"; readonly reason: string };

export type EmailConfirmationDeps = {
  readonly agenda: Agenda;
  readonly actionLog: ActionLogWriter;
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

  async function receiveLocked(event: unknown): Promise<ReceiveEmailConfirmationResult> {
    const record = recordFromEvent(event);
    if (record === undefined) return { status: "rejected", reason: "invalid-event" };
    if (store.get(record.id) !== undefined) return { status: "duplicate" };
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
    const record = store.get(id);
    if (record === undefined) return { status: "unknown" };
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
    const planned = await planFollowUp({ appointmentId, minutesBefore: 60 }, notifications);
    if (!planned.ok && planned.error.code === "CLOCK_FAILURE") throw new TypeError(CLOCK_MESSAGE);
    if (!planned.ok && planned.error.code !== "DUPLICATE_REMINDER") {
      return { status: "error", reason: planned.error.code };
    }
    const { pendingReason: _cleared, ...rest } = record;
    if (!update({ ...rest, status: "validated", appointmentId })) return { status: "error", reason: "store-failed" };
    const logged = await log({
      actor: { kind: "user" },
      action: "email-confirmation-validated",
      outcome: { status: "success", detail: "validated, linked to existing calendar entry" },
      subject: { kind: "email", id },
    }, at);
    if (!logged) {
      if (!update({ ...record, status: "pending", pendingReason: "log-failed" })) return { status: "error", reason: "store-failed" };
      return { status: "error", reason: "log-failed" };
    }
    return { status: "validated", appointmentId, calendar: "existing", notifications: planned.ok ? planned.value : [] };
  }

  return {
    receiveEmailConfirmation: (event: unknown) => runExclusive(LOCK, () => receiveLocked(event)),
    validateEmailConfirmation: (id: string) => runExclusive(LOCK, () => validateLocked(id)),
  };
}
