import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { createActionLog } from "@steve/action-log";
import type { ActionLog } from "@steve/action-log";
import { createAgenda } from "@steve/agenda";
import type { AppointmentLocation } from "@steve/agenda";
import { bookAppointment } from "@steve/booking";
import type { AppointmentRequest, BookingResult, PracticeCaller, PractitionerCandidate } from "@steve/booking";
import { createNotificationService } from "@steve/reminders";
import type { NotificationService } from "@steve/reminders";
import { parseObservation } from "@steve/shared";
import type { ActionActor, ActionLogWriter } from "@steve/shared";
import { createFileActionLogStorage } from "../server/persistence/action-log-file.ts";
import { createFileAppointmentStorage } from "../server/persistence/appointment-file.ts";
import { createFileNotificationStorage } from "../server/persistence/notification-file.ts";
import { createAgendaNotificationSource, planFollowUp } from "./follow-up.ts";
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

export type JourneyRuntime = {
  readonly actionLog: ActionLog;
  readonly notifications: NotificationService;
  propose(observation: unknown): Promise<ProposeResult>;
  acceptProposal(input: AcceptInput): Promise<AcceptResult>;
};

const CLOCK_MESSAGE = "journey: invalid clock";
const isInvalidClock = (error: unknown): boolean => error instanceof TypeError && error.message === CLOCK_MESSAGE;

const fail = (step: JourneyStep, reason: string): JourneyError => ({ kind: "error", step, reason });

/** Server only: uses node:crypto, node:path and the file adapters. */
export function createJourneyRuntime(options: { readonly dataDir: string; readonly now: () => Date }): JourneyRuntime {
  const { dataDir, now } = options;
  if (typeof dataDir !== "string" || dataDir.trim() === "" || dataDir.includes("\0") || typeof now !== "function") {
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
  };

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
    if (history.some((e) => e.actor.kind === "user")) return fail("acceptance", "already accepted");
    if (!(await log(actionLog, { kind: "user" }, proposalId, "accepted"))) {
      return fail("acceptance", "action log failed");
    }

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
    if (registered.status === "skipped") {
      return { kind: "accepted", proposalId, booking, calendar: "skipped", notifications: [] };
    }

    const planned = await planFollowUp(
      { appointmentId: registered.appointment.id, minutesBefore: REMINDER_MINUTES_BEFORE },
      notifications,
    );
    if (!planned.ok && planned.error.code === "CLOCK_FAILURE") throw new TypeError(CLOCK_MESSAGE);
    if (!planned.ok) return fail("notifications", planned.error.code);
    return { kind: "accepted", proposalId, booking, calendar: "registered", notifications: planned.value };
  }
}
