import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createActionLog } from "@steve/action-log";
import type { ActionLog } from "@steve/action-log";
import { createAgenda } from "@steve/agenda";
import type { Agenda, AppointmentLocation } from "@steve/agenda";
import { bookAppointment } from "@steve/booking";
import type { AppointmentRequest, BookingResult, PracticeCaller, PractitionerCandidate } from "@steve/booking";
import type { Inbox } from "@steve/inbox";
import { createNotificationService } from "@steve/reminders";
import type { NotificationService } from "@steve/reminders";
import { parseObservation } from "@steve/shared";
import type { ActionActor, ActionLogWriter } from "@steve/shared";
import type { Vault, VaultDocumentListItem } from "@steve/vault";
import { createFileActionLogStorage } from "../server/persistence/action-log-file.ts";
import { createFileAppointmentStorage } from "../server/persistence/appointment-file.ts";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";
import { createFileNotificationStorage } from "../server/persistence/notification-file.ts";
import { createEmailConfirmation } from "./email-confirmation.ts";
import type {
  IgnoreEmailConfirmationResult,
  ReceiveEmailConfirmationResult,
  ValidateEmailConfirmationResult,
} from "./email-confirmation.ts";
import type { PendingConfirmation } from "./pending-confirmations.ts";
import { createFilePendingConfirmationStore } from "./pending-confirmations.ts";
import { createAgendaNotificationSource, planFollowUp } from "./follow-up.ts";
import { createFileReceivedDocumentStore } from "./received-document-store.ts";
import { createReceivedDocuments } from "./received-documents.ts";
import type { ReceiveInboundMessageResult } from "./received-documents.ts";
import { createSendDocument } from "./send-document.ts";
import { createRecipientDirectory, syntheticSendRecipients } from "./send-recipients.ts";
import type { SendRecipient } from "./send-recipients.ts";
import type { SendStoredDocumentResult } from "./send-document.ts";
import { createBookingResultStore } from "./booking-results.ts";
import type { BookPractitionerResult } from "./booking-results.ts";
import { registerConfirmedBooking } from "./register-booking.ts";
import type { RegisterBookingResult } from "./register-booking.ts";

/** Fixed, informative text. No diagnosis, no value reading, no advice. */
export const proposalText = "A result is outside its reference range. Book a check-up?";

/** Minutes before the appointment for the reminder. */
const REMINDER_MINUTES_BEFORE = 60;

export type Proposal = {
  readonly id: string;
  readonly observationId: string;
  readonly action: "booking";
  readonly text: string;
};

export type JourneyStep = "observation" | "proposal" | "acceptance" | "booking" | "calendar" | "notifications";

export type JourneyError = { readonly kind: "error"; readonly step: JourneyStep; readonly reason: string };

export type ProposeResult = { readonly kind: "proposal"; readonly proposal: Proposal } | { readonly kind: "none" } | JourneyError;

export type AcceptInput = {
  readonly proposalId: string;
  readonly request: AppointmentRequest;
  readonly candidates: readonly PractitionerCandidate[];
  readonly caller: PracticeCaller;
  readonly location: AppointmentLocation;
};

type Planned = Extract<Awaited<ReturnType<NotificationService["planForAppointment"]>>, { ok: true }>["value"];

export type AcceptResult =
  | {
      readonly kind: "accepted";
      readonly proposalId: string;
      readonly booking: BookingResult;
      readonly calendar: "registered" | "skipped";
      readonly notifications: Planned;
    }
  | JourneyError;

export type BookPractitionerInput = {
  readonly requestId: string;
  readonly requestedWindow: AppointmentRequest["requestedWindow"];
  /** The one selected practitioner: the call, the result and the agenda entry carry it. */
  readonly practitioner: PractitionerCandidate;
  readonly caller: PracticeCaller;
  readonly location: AppointmentLocation;
};

export type ReceivedItem = {
  readonly documentId: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly storedAt: string;
  readonly title?: string;
  readonly sourceId: string;
};

export type PendingConfirmationsView = { readonly items: readonly PendingConfirmation[]; readonly count: number };

export type ReceivedDocumentsResult =
  | { readonly status: "ok"; readonly items: readonly ReceivedItem[] }
  | { readonly status: "error"; readonly reason: "dependency-unavailable" | "vault-failure" };

export type ReadDocumentResult =
  | {
      readonly status: "ok";
      readonly document: ReceivedItem & { readonly text: string };
      readonly summary: { readonly status: "ok"; readonly assertions: readonly string[] } | { readonly status: "unavailable" };
    }
  | { readonly status: "not-found" }
  | { readonly status: "error"; readonly reason: "dependency-unavailable" | "vault-failure" };

export type JourneyRuntime = {
  readonly actionLog: ActionLog;
  readonly notifications: NotificationService;
  readonly agenda: Agenda;
  sendStoredDocument(input: unknown): Promise<SendStoredDocumentResult>;
  listSendRecipients(): readonly { id: string; label: string }[];
  propose(observation: unknown): Promise<ProposeResult>;
  acceptProposal(input: AcceptInput): Promise<AcceptResult>;
  /** Calls the practice, registers a confirmed booking and plans its reminder. Persists the result. */
  bookPractitioner(input: BookPractitionerInput): Promise<BookPractitionerResult>;
  receiveEmailConfirmation(event: unknown): Promise<ReceiveEmailConfirmationResult>;
  validateEmailConfirmation(id: string): Promise<ValidateEmailConfirmationResult>;
  ignoreEmailConfirmation(id: string): Promise<IgnoreEmailConfirmationResult>;
  /** Single source for Inbox and the Home badge. */
  pendingConfirmations(): Promise<PendingConfirmationsView>;
  receivedDocuments(): Promise<ReceivedDocumentsResult>;
  /** One received document with its text and factual summary. Not-found outside inbox attachments. */
  readDocument(id: string): Promise<ReadDocumentResult>;
  receiveInboundMessage(message: unknown): Promise<ReceiveInboundMessageResult>;
};

export type JourneyRuntimeOptions = {
  readonly dataDir: string;
  readonly now: () => Date;
  readonly vault?: Pick<Vault, "get" | "store" | "summarize" | "list">;
  readonly inbox?: Pick<Inbox, "ingestMessage" | "sendDocument">;
  readonly sendRecipients?: readonly SendRecipient[];
};

const hasFunctions = (value: unknown, keys: readonly string[]): boolean =>
  typeof value === "object" && value !== null && keys.every((key) => typeof Reflect.get(value, key) === "function");

const CLOCK_MESSAGE = "journey: invalid clock";
const isInvalidClock = (error: unknown): boolean => error instanceof TypeError && error.message === CLOCK_MESSAGE;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const toReceivedItem = (d: VaultDocumentListItem): ReceivedItem => ({
  documentId: d.id,
  fileName: d.fileName,
  mimeType: d.mimeType,
  sizeBytes: d.sizeBytes,
  storedAt: d.storedAt,
  ...(d.metadata.title === undefined ? {} : { title: d.metadata.title }),
  sourceId: d.provenance.sourceId,
});

const fail = (step: JourneyStep, reason: string): JourneyError => ({ kind: "error", step, reason });

/** Server only: uses node:crypto, node:path and the file adapters. */
export function createJourneyRuntime(options: JourneyRuntimeOptions): JourneyRuntime {
  const { dataDir, now, vault, inbox } = options;
  if (
    typeof dataDir !== "string" ||
    dataDir.trim() === "" ||
    dataDir.includes("\0") ||
    typeof now !== "function" ||
    (vault !== undefined && !hasFunctions(vault, ["get", "store", "summarize", "list"])) ||
    (inbox !== undefined && !hasFunctions(inbox, ["ingestMessage", "sendDocument"]))
  ) {
    throw new TypeError("journey: invalid options");
  }
  let recipients: ReturnType<typeof createRecipientDirectory>;
  try {
    recipients = createRecipientDirectory(options.sendRecipients === undefined ? syntheticSendRecipients : options.sendRecipients);
  } catch {
    throw new TypeError("journey: invalid options");
  }
  const readClock = (): Date => {
    let value: unknown;
    try {
      value = now();
    } catch {
      throw new TypeError(CLOCK_MESSAGE);
    }
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new TypeError(CLOCK_MESSAGE);
    return value;
  };
  const checkedNow = () => readClock();

  const actionLog = createActionLog({
    storage: createFileActionLogStorage({ path: join(dataDir, "action-log.jsonl") }),
    generateId: () => randomUUID(),
  });
  const agenda = createAgenda({
    storage: createFileAppointmentStorage({ path: join(dataDir, "appointments.json") }),
    clock: { now: checkedNow },
  });
  const notifications = createNotificationService({
    agendaSource: createAgendaNotificationSource(agenda),
    storage: createFileNotificationStorage({ path: join(dataDir, "notifications.json") }),
    actionLog,
    now: checkedNow,
  });

  const confirmedPath = join(dataDir, "confirmed-bookings.json");
  const results = createBookingResultStore({ path: join(dataDir, "booking-results.json") });
  const chains = new Map<string, Promise<void>>();

  /** Per-id exclusive queue. One runtime instance only. */
  function runExclusive<T>(id: string, task: () => Promise<T>): Promise<T> {
    const run = (chains.get(id) ?? Promise.resolve()).then(task, task);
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

  const emailConfirmation = createEmailConfirmation({
    agenda,
    actionLog,
    notifications,
    store: createFilePendingConfirmationStore({ path: join(dataDir, "pending-confirmations.json") }),
    runExclusive,
    now: checkedNow,
  });

  const store = createFileReceivedDocumentStore({
    path: join(dataDir, "received-documents.json"),
    spillPath: join(dataDir, "received-documents-spill.json"),
  });
  const inboundDocuments = createReceivedDocuments({ inbox, vault, actionLog, store, runExclusive, now: checkedNow });
  const requestsPath = join(dataDir, "sent-requests.json");
  const sendDocument = createSendDocument({ vault, inbox, actionLog, runExclusive, now: checkedNow, requestsPath, recipients });

  async function log(
    writer: ActionLogWriter,
    actor: ActionActor,
    proposalId: string,
    detail: string,
  ): Promise<boolean> {
    try {
      const result = await writer.append({
        actor,
        action: "proposal",
        at: readClock().toISOString(),
        outcome: { status: "success", detail },
        subject: { kind: "proposal", id: proposalId },
      });
      return result.ok;
    } catch (error) {
      if (isInvalidClock(error)) throw error;
      return false;
    }
  }

  return {
    actionLog,
    notifications,
    agenda,
    sendStoredDocument: sendDocument,
    listSendRecipients: () => recipients.list(),
    receiveEmailConfirmation: emailConfirmation.receiveEmailConfirmation,
    validateEmailConfirmation: emailConfirmation.validateEmailConfirmation,
    ignoreEmailConfirmation: emailConfirmation.ignoreEmailConfirmation,
    async pendingConfirmations() {
      const items = await emailConfirmation.listPendingConfirmations();
      return { items, count: items.length };
    },
    async receivedDocuments() {
      if (vault === undefined) return { status: "error", reason: "dependency-unavailable" };
      let listed: Awaited<ReturnType<typeof vault.list>>;
      try {
        listed = await vault.list();
      } catch {
        return { status: "error", reason: "vault-failure" };
      }
      if (!listed.ok) return { status: "error", reason: "vault-failure" };
      const items = listed.value.filter((d) => d.provenance.kind === "inbox-attachment").map(toReceivedItem);
      items.sort((a, b) => (a.storedAt === b.storedAt ? compareText(a.documentId, b.documentId) : compareText(b.storedAt, a.storedAt)));
      return { status: "ok", items };
    },
    async readDocument(id) {
      if (typeof id !== "string" || id.length === 0 || id.length > 64) return { status: "not-found" };
      if (vault === undefined) return { status: "error", reason: "dependency-unavailable" };
      let got: Awaited<ReturnType<typeof vault.get>>;
      try {
        got = await vault.get(id);
      } catch {
        return { status: "error", reason: "vault-failure" };
      }
      if (!got.ok) return got.error.code === "DOCUMENT_NOT_FOUND" || got.error.code === "INVALID_DOCUMENT" ? { status: "not-found" } : { status: "error", reason: "vault-failure" };
      if (got.value.provenance.kind !== "inbox-attachment") return { status: "not-found" };
      const document = { ...toReceivedItem(got.value), text: got.value.extractedText };
      let summary: { readonly status: "ok"; readonly assertions: readonly string[] } | { readonly status: "unavailable" } = { status: "unavailable" };
      try {
        const summarized = await vault.summarize(id);
        if (summarized.ok && summarized.value.assertions.length > 0) {
          summary = { status: "ok", assertions: summarized.value.assertions.map((assertion) => assertion.text) };
        }
      } catch {
        // The document still shows without a summary.
      }
      return { status: "ok", document, summary };
    },
    receiveInboundMessage: inboundDocuments.receiveInboundMessage,

    async propose(input) {
      const parsed = parseObservation(input);
      if (!parsed.ok) return fail("observation", "invalid observation");
      const observation = parsed.value;
      if (observation.flag === "N") return { kind: "none" };
      const proposal: Proposal = {
        id: `proposal-${observation.id}`,
        observationId: observation.id,
        action: "booking",
        text: proposalText,
      };
      if (!(await log(actionLog, { kind: "steve" }, proposal.id, "proposed"))) {
        return fail("proposal", "action log failed");
      }
      return { kind: "proposal", proposal };
    },

    acceptProposal(input) {
      return runExclusive(input.proposalId, () => acceptLocked(input));
    },

    bookPractitioner(input) {
      return runExclusive(input.requestId, () => bookPractitionerLocked(input));
    },
  };

  /** proposalId to appointment id. Missing file is empty. Corrupt or unreadable file throws (fail closed). */
  function readConfirmed(): Record<string, string> {
    let raw: string;
    try {
      raw = readFileSync(confirmedPath, "utf8");
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return {};
      throw error;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new TypeError("journey: corrupt confirmed bookings");
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") throw new TypeError("journey: corrupt confirmed bookings");
      map[key] = value;
    }
    return map;
  }

  function recordConfirmed(proposalId: string, appointmentId: string): void {
    writeJsonAtomic(confirmedPath, { ...readConfirmed(), [proposalId]: appointmentId });
  }

  /**
   * Confirmed means: this proposal has a recorded booking, or a calendar entry or a successful booking log entry
   * exists for this request. A clean calendar miss is retryable. Any other calendar error fails closed (throws).
   */
  async function hasConfirmedBooking(proposalId: string, requestId: string): Promise<boolean> {
    if (Object.hasOwn(readConfirmed(), proposalId)) return true;
    const id = `booking-${requestId}`;
    const found = agenda.get(id);
    if (found.status === "success") return true;
    if (found.error.kind !== "not-found") throw new Error("journey: calendar unreadable");
    const entries = await actionLog.read({ subject: { kind: "booking", id } });
    return entries.some((e) => e.action === "booking" && e.outcome.status === "success");
  }

  /** Shared by accept and book: call the practice, then register a confirmed booking. */
  async function bookAndRegister(
    request: AppointmentRequest,
    candidates: readonly PractitionerCandidate[],
    caller: PracticeCaller,
    location: AppointmentLocation,
  ): Promise<{ kind: "done"; booking: BookingResult; registered: Exclude<RegisterBookingResult, { status: "error" }> } | JourneyError> {
    let booking: BookingResult;
    try {
      booking = await bookAppointment(request, candidates, caller, { actionLog, now: checkedNow });
    } catch (error) {
      if (isInvalidClock(error)) throw error;
      return fail("booking", "booking failed");
    }
    let registered: RegisterBookingResult;
    try {
      registered = await registerConfirmedBooking({ booking, location }, { agenda, actionLog, clock: { now: checkedNow } });
    } catch (error) {
      if (isInvalidClock(error)) throw error;
      return fail("calendar", "calendar failed");
    }
    if (registered.status === "error") return fail("calendar", registered.error.kind);
    return { kind: "done", booking, registered };
  }

  async function planReminder(appointmentId: string) {
    const planned = await planFollowUp({ appointmentId, minutesBefore: REMINDER_MINUTES_BEFORE }, notifications);
    if (!planned.ok && planned.error.code === "CLOCK_FAILURE") throw new TypeError(CLOCK_MESSAGE);
    return planned;
  }

  async function bookPractitionerLocked(input: BookPractitionerInput): Promise<BookPractitionerResult> {
    const { requestId, practitioner } = input;
    const failure = (reason: Extract<BookPractitionerResult, { kind: "failure" }>["reason"]): BookPractitionerResult => ({ kind: "failure", reason });
    const confirmedFrom = (appointmentId: string, name: string, startsAt: string, endsAt: string, reminder: "planned" | "failed"): BookPractitionerResult => ({
      kind: "confirmed",
      appointmentId,
      practitionerId: practitioner.practitionerId,
      practitionerName: name,
      startsAt,
      endsAt,
      reminder,
    });
    const finish = (result: BookPractitionerResult): BookPractitionerResult => {
      try {
        results.put(requestId, result);
      } catch {
        // The agenda stays the source of truth for a confirmed booking: a retry finds it.
      }
      return result;
    };
    const remind = async (appointmentId: string): Promise<"planned" | "failed"> => {
      const planned = await planReminder(appointmentId);
      return planned.ok || planned.error.code === "DUPLICATE_REMINDER" ? "planned" : "failed";
    };

    try {
      const stored = results.get(requestId);
      if (stored?.kind === "confirmed") return stored;
    } catch {
      return failure("results-unreadable");
    }
    // A booking registered before its result was saved: finish it, never book twice.
    const existing = agenda.get(`booking-${requestId}`);
    if (existing.status === "success") {
      const { id, practitioner: who, startsAt, endsAt } = existing.value;
      return finish(confirmedFrom(id, who.name, startsAt, endsAt, await remind(id)));
    }
    if (existing.error.kind !== "not-found") return failure("calendar-failed");

    const done = await bookAndRegister({ requestId, requestedWindow: input.requestedWindow }, [practitioner], input.caller, input.location);
    if (done.kind === "error") return finish(failure(done.step === "booking" ? "booking-failed" : done.reason === "log-failed" ? "action-log-failed" : "calendar-failed"));
    const { booking, registered } = done;
    if (registered.status === "registered") {
      const { id, practitioner: who, startsAt, endsAt } = registered.appointment;
      return finish(confirmedFrom(id, who.name, startsAt, endsAt, await remind(id)));
    }
    const last = booking.attempts.at(-1)?.kind;
    if (last === "refused" || last === "unavailable") return finish({ kind: last });
    return finish(failure("call-failed"));
  }

  async function acceptLocked(input: AcceptInput): Promise<AcceptResult> {
    const proposalId = input.proposalId;
    const request = input.request;
    const candidates = input.candidates;
    const caller = input.caller;
    const location = input.location;

    let history: Awaited<ReturnType<ActionLog["read"]>>;
    try {
      history = await actionLog.read({ subject: { kind: "proposal", id: proposalId } });
    } catch (error) {
      if (isInvalidClock(error)) throw error;
      return fail("acceptance", "action log failed");
    }
    if (!history.some((e) => e.actor.kind === "steve")) return fail("acceptance", "unknown proposal");
    const accepted = history.some((e) => e.actor.kind === "user");
    if (accepted) {
      let confirmed: boolean;
      try {
        confirmed = await hasConfirmedBooking(proposalId, request.requestId);
      } catch (error) {
        if (isInvalidClock(error)) throw error;
        return fail("acceptance", "confirmation check failed");
      }
      if (confirmed) return fail("acceptance", "already accepted");
    }
    if (!accepted && !(await log(actionLog, { kind: "user" }, proposalId, "accepted"))) {
      return fail("acceptance", "action log failed");
    }

    const done = await bookAndRegister(request, candidates, caller, location);
    if (done.kind === "error") return done;
    const { booking, registered } = done;
    if (registered.status === "registered") {
      try {
        recordConfirmed(proposalId, registered.appointment.id);
      } catch {
        return fail("calendar", "confirmation not saved");
      }
    }
    if (registered.status === "skipped") {
      return { kind: "accepted", proposalId, booking, calendar: "skipped", notifications: [] };
    }

    const planned = await planReminder(registered.appointment.id);
    if (!planned.ok) return fail("notifications", planned.error.code);
    return { kind: "accepted", proposalId, booking, calendar: "registered", notifications: planned.value };
  }
}
