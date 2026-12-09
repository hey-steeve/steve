import type { ActionLogWriter } from "@steve/shared";

import { copyScript, copyValidScript, type CallScript } from "./call-script.ts";
import {
  copyPractitioner,
  copyRequest,
  copyValidCandidate,
  copyValidRequest,
  copyWindow,
  isNonEmptyString,
  isRecord,
  snapshotWindow,
} from "./validation.ts";

const MAX_ATTEMPTS = 2;

export {
  MAX_SCRIPTED_HISTORY_ENTRIES,
  MAX_SCRIPTED_PRACTITIONERS,
  MAX_SCRIPTED_STEPS_PER_PRACTITIONER,
  ScriptedPracticeCaller,
  type ScriptedPracticeCallerOptions,
  type ScriptedPracticeScenario,
  type ScriptedPracticeStep,
} from "./scripted-practice-caller.ts";

export {
  type CallScript,
  type CallScriptResult,
  type CallTurn,
} from "./call-script.ts";

export interface BookingOptions {
  readonly actionLog: ActionLogWriter;
  readonly now: () => Date;
}

export interface AppointmentWindow {
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface AppointmentRequest {
  readonly requestId: string;
  readonly requestedWindow: AppointmentWindow;
}

export interface PractitionerCandidate {
  readonly practitionerId: string;
  readonly displayName: string;
  readonly specialty?: string;
}

export interface ConfirmedSlot {
  readonly startsAt: string;
  readonly endsAt: string;
}

export type PracticeCallResponse =
  | {
      readonly kind: "confirmed";
      readonly confirmationId: string;
      readonly slot: ConfirmedSlot;
      readonly script?: CallScript;
    }
  | { readonly kind: "refused"; readonly script?: CallScript }
  | { readonly kind: "unavailable"; readonly script?: CallScript };

export interface PracticeCallInput {
  readonly request: AppointmentRequest;
  readonly practitioner: PractitionerCandidate;
}

export interface PracticeCaller {
  callPractice(input: PracticeCallInput): Promise<PracticeCallResponse>;
}

export type BookingAttempt =
  | {
      readonly kind: "confirmed";
      readonly practitioner: PractitionerCandidate;
      readonly confirmationId: string;
      readonly slot: ConfirmedSlot;
      readonly script?: CallScript;
    }
  | {
      readonly kind: "refused" | "unavailable" | "invalid-response" | "caller-error";
      readonly practitioner: PractitionerCandidate;
      readonly script?: CallScript;
    };

export type BookingResult =
  | {
      readonly kind: "confirmed";
      readonly requestId: string;
      readonly practitioner: PractitionerCandidate;
      readonly confirmationId: string;
      readonly slot: ConfirmedSlot;
      readonly attempts: readonly BookingAttempt[];
    }
  | {
      readonly kind: "not-confirmed";
      readonly requestId: string;
      readonly reason: "no-candidates" | "attempts-exhausted";
      readonly attempts: readonly BookingAttempt[];
    };

export async function bookAppointment(
  request: AppointmentRequest,
  candidates: readonly PractitionerCandidate[],
  caller: PracticeCaller,
  options?: BookingOptions,
): Promise<BookingResult> {
  if (
    options !== undefined &&
    (!isRecord(options) ||
      !isRecord(options.actionLog) ||
      typeof options.actionLog.append !== "function" ||
      typeof options.now !== "function")
  ) {
    throw new TypeError("booking: invalid options");
  }

  const requestSnapshot = copyValidRequest(request);
  const candidateSnapshots = candidates.slice(0, MAX_ATTEMPTS).map(copyValidCandidate);
  const attempts: BookingAttempt[] = [];

  if (candidateSnapshots.length === 0) {
    return {
      kind: "not-confirmed",
      requestId: requestSnapshot.requestId,
      reason: "no-candidates",
      attempts,
    };
  }

  for (const [index, practitioner] of candidateSnapshots.entries()) {
    let response: unknown;
    const at = readClock(options);

    try {
      response = await caller.callPractice({
        request: copyRequest(requestSnapshot),
        practitioner: copyPractitioner(practitioner),
      });
    } catch {
      attempts.push({
        kind: "caller-error",
        practitioner: copyPractitioner(practitioner),
      });
      await logAttempt(options, at, requestSnapshot, index, practitioner, "error");
      continue;
    }

    const attempt = toBookingAttempt(
      response,
      practitioner,
      requestSnapshot.requestedWindow,
    );
    attempts.push(attempt);
    await logAttempt(options, at, requestSnapshot, index, practitioner, attempt);

    if (attempt.kind === "confirmed") {
      return {
        kind: "confirmed",
        requestId: requestSnapshot.requestId,
        practitioner: copyPractitioner(attempt.practitioner),
        confirmationId: attempt.confirmationId,
        slot: copyWindow(attempt.slot),
        attempts: attempts.map(copyAttempt),
      };
    }
  }

  return {
    kind: "not-confirmed",
    requestId: requestSnapshot.requestId,
    reason: "attempts-exhausted",
    attempts: attempts.map(copyAttempt),
  };
}

function toBookingAttempt(
  response: unknown,
  practitioner: PractitionerCandidate,
  requestedWindow: AppointmentWindow,
): BookingAttempt {
  if (!isRecord(response)) {
    return invalidResponseAttempt(practitioner);
  }

  const kind = response["kind"];
  const confirmationId = response["confirmationId"];
  const slot = snapshotWindow(response["slot"]);

  if (typeof kind !== "string") {
    return invalidResponseAttempt(practitioner);
  }

  const rawScript = response["script"];
  const script = readScript(rawScript);

  if (script === null || !scriptMatches(script, kind, confirmationId, slot)) {
    return invalidResponseAttempt(practitioner);
  }

  if (kind === "refused" || kind === "unavailable") {
    return withScript(
      { kind, practitioner: copyPractitioner(practitioner) },
      script,
    );
  }

  if (
    kind === "confirmed" &&
    isNonEmptyString(confirmationId) &&
    slot !== undefined &&
    isWindowWithin(requestedWindow, slot)
  ) {
    return withScript(
      {
        kind: "confirmed",
        practitioner: copyPractitioner(practitioner),
        confirmationId,
        slot,
      },
      script,
    );
  }

  return invalidResponseAttempt(practitioner);
}

function scriptMatches(
  script: CallScript | undefined,
  kind: string,
  confirmationId: unknown,
  slot: ConfirmedSlot | undefined,
): boolean {
  if (script === undefined) {
    return true;
  }

  const expected = SCRIPT_KINDS[script.result.kind];

  if (kind !== expected) {
    return false;
  }

  if (script.result.kind !== "confirmed") {
    return true;
  }

  return (
    slot !== undefined &&
    confirmationId === script.result.confirmationId &&
    slot.startsAt === script.result.slot.startsAt &&
    slot.endsAt === script.result.slot.endsAt
  );
}

function isWindowWithin(
  requestedWindow: AppointmentWindow,
  confirmedSlot: ConfirmedSlot,
): boolean {
  return (
    Date.parse(requestedWindow.startsAt) <= Date.parse(confirmedSlot.startsAt) &&
    Date.parse(confirmedSlot.endsAt) <= Date.parse(requestedWindow.endsAt)
  );
}

function invalidResponseAttempt(practitioner: PractitionerCandidate): BookingAttempt {
  return {
    kind: "invalid-response",
    practitioner: copyPractitioner(practitioner),
  };
}

function copyAttempt(attempt: BookingAttempt): BookingAttempt {
  const script = attempt.script === undefined ? undefined : copyScript(attempt.script);

  if (attempt.kind === "confirmed") {
    return withScript(
      {
        kind: "confirmed",
        practitioner: copyPractitioner(attempt.practitioner),
        confirmationId: attempt.confirmationId,
        slot: copyWindow(attempt.slot),
      },
      script,
    );
  }

  return withScript(
    { kind: attempt.kind, practitioner: copyPractitioner(attempt.practitioner) },
    script,
  );
}

function readScript(value: unknown): CallScript | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  try {
    return copyValidScript(value);
  } catch {
    return null;
  }
}

function withScript(
  attempt: BookingAttempt,
  script: CallScript | undefined,
): BookingAttempt {
  return script === undefined ? attempt : { ...attempt, script };
}

const SCRIPT_KINDS = {
  confirmed: "confirmed",
  declined: "refused",
  "no-answer": "unavailable",
} as const;

const OUTCOME_NAMES = {
  confirmed: "confirmed",
  refused: "declined",
  unavailable: "no-answer",
} as const;

function readClock(options: BookingOptions | undefined): Date | undefined {
  if (options === undefined) {
    return undefined;
  }

  const at = options.now();

  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) {
    throw new TypeError("booking: invalid clock");
  }

  return at;
}

async function logAttempt(
  options: BookingOptions | undefined,
  at: Date | undefined,
  request: AppointmentRequest,
  index: number,
  practitioner: PractitionerCandidate,
  attempt: BookingAttempt | "error",
): Promise<void> {
  if (options === undefined || at === undefined) {
    return;
  }

  const outcome =
    attempt === "error" || attempt.kind === "invalid-response" || attempt.kind === "caller-error"
      ? "error"
      : OUTCOME_NAMES[attempt.kind];
  const script = attempt === "error" ? undefined : attempt.script;
  const detail =
    script === undefined ? `outcome=${outcome}` : `outcome=${outcome} script=${script.id}`;

  try {
    const result = await options.actionLog.append({
      actor: { kind: "partner", partnerId: practitioner.practitionerId, simulated: true },
      action: "call",
      at: at.toISOString(),
      outcome: { status: outcome === "confirmed" ? "success" : "failure", detail },
      subject: { kind: "call", id: `${request.requestId}#${index + 1}` },
    });

    if (result.ok) {
      return;
    }
  } catch {
    // Fall through: any append failure is reported the same way.
  }

  throw new Error("booking: action log append failed");
}
