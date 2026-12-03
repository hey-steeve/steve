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

const fail = (step: JourneyStep, reason: string): JourneyError => ({ kind: "error", step, reason });

/** Server only: uses node:crypto, node:path and the file adapters. */
export function createJourneyRuntime(options: { readonly dataDir: string; readonly now: () => Date }): JourneyRuntime {
  const { dataDir, now } = options;
  if (typeof dataDir !== "string" || dataDir === "" || typeof now !== "function") {
    throw new TypeError("journey: invalid options");
  }
  const readClock = (): Date => {
    const value = now();
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
      throw new TypeError("journey: invalid clock");
    }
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
      if (error instanceof TypeError) throw error;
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

    async acceptProposal(input) {
      const proposalId = input.proposalId;
      const request = input.request;
      const candidates = input.candidates;
      const caller = input.caller;
      const location = input.location;

      const history = await actionLog.read({ subject: { kind: "proposal", id: proposalId } });
      if (!history.some((e) => e.actor.kind === "steve")) return fail("acceptance", "unknown proposal");
      if (history.some((e) => e.actor.kind === "user")) return fail("acceptance", "already accepted");
      if (!(await log(actionLog, { kind: "user" }, proposalId, "accepted"))) {
        return fail("acceptance", "action log failed");
      }

      let booking: BookingResult;
      try {
        booking = await bookAppointment(request, candidates, caller, { actionLog, now: checkedNow });
      } catch (error) {
        if (error instanceof TypeError && error.message === "journey: invalid clock") throw error;
        return fail("booking", "booking failed");
      }

      let registered: RegisterBookingResult;
      try {
        registered = await registerConfirmedBooking({ booking, location }, { agenda, actionLog, clock: { now: checkedNow } });
      } catch (error) {
        if (error instanceof TypeError) throw error;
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
      if (!planned.ok) return fail("notifications", planned.error.code);
      return { kind: "accepted", proposalId, booking, calendar: "registered", notifications: planned.value };
    },
  };
}
