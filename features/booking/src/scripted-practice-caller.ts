import { copyScript, copyValidScript, type CallScript } from "./call-script.ts";
import type {
  ConfirmedSlot,
  PracticeCallInput,
  PracticeCaller,
  PracticeCallResponse,
} from "./index.ts";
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

export const MAX_SCRIPTED_PRACTITIONERS = 50;
export const MAX_SCRIPTED_STEPS_PER_PRACTITIONER = 20;
export const MAX_SCRIPTED_HISTORY_ENTRIES = 100;

export type ScriptedPracticeStep =
  | {
      readonly kind: "confirmed";
      readonly confirmationId: string;
      readonly slot: ConfirmedSlot;
    }
  | { readonly kind: "refused" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "failure" }
  | { readonly kind: "script"; readonly script: CallScript };

export interface ScriptedPracticeScenario {
  readonly practitionerId: string;
  readonly steps: readonly ScriptedPracticeStep[];
}

export interface ScriptedPracticeCallerOptions {
  readonly historyLimit?: number;
}

export class ScriptedPracticeCaller implements PracticeCaller {
  readonly #stepsByPractitioner: Map<string, ScriptedPracticeStep[]>;
  readonly #historyLimit: number;
  readonly #history: PracticeCallInput[] = [];

  constructor(
    scenarios: readonly ScriptedPracticeScenario[],
    options: ScriptedPracticeCallerOptions = {},
  ) {
    this.#historyLimit = validHistoryLimit(options.historyLimit);
    this.#stepsByPractitioner = copyValidScenarios(scenarios);
  }

  async callPractice(input: PracticeCallInput): Promise<PracticeCallResponse> {
    const snapshot = copyValidInput(input);
    this.#record(snapshot);

    const steps = this.#stepsByPractitioner.get(snapshot.practitioner.practitionerId);
    const step = steps?.shift();

    if (step === undefined || step.kind === "unavailable") {
      return { kind: "unavailable" };
    }

    if (step.kind === "failure") {
      throw new Error("Scripted practice call failed");
    }

    if (step.kind === "refused") {
      return { kind: "refused" };
    }

    if (step.kind === "script") {
      return playScript(step.script);
    }

    return {
      kind: "confirmed",
      confirmationId: step.confirmationId,
      slot: copyWindow(step.slot),
    };
  }

  getHistory(): readonly PracticeCallInput[] {
    return this.#history.map(copyInput);
  }

  #record(input: PracticeCallInput): void {
    this.#history.push(copyInput(input));

    if (this.#history.length > this.#historyLimit) {
      this.#history.shift();
    }
  }
}

function playScript(source: CallScript): PracticeCallResponse {
  const script = copyScript(source);

  if (script.result.kind === "confirmed") {
    return {
      kind: "confirmed",
      confirmationId: script.result.confirmationId,
      slot: copyWindow(script.result.slot),
      script,
    };
  }

  return { kind: script.result.kind === "declined" ? "refused" : "unavailable", script };
}

function copyValidScenarios(
  scenarios: readonly ScriptedPracticeScenario[],
): Map<string, ScriptedPracticeStep[]> {
  if (!Array.isArray(scenarios) || scenarios.length > MAX_SCRIPTED_PRACTITIONERS) {
    throw new TypeError("Invalid scripted practice scenarios");
  }

  const result = new Map<string, ScriptedPracticeStep[]>();

  for (const scenario of scenarios) {
    if (
      !isRecord(scenario) ||
      !isNonEmptyString(scenario["practitionerId"]) ||
      !Array.isArray(scenario["steps"]) ||
      scenario["steps"].length > MAX_SCRIPTED_STEPS_PER_PRACTITIONER ||
      result.has(scenario["practitionerId"])
    ) {
      throw new TypeError("Invalid scripted practice scenario");
    }

    result.set(
      scenario["practitionerId"],
      scenario["steps"].map(copyValidStep),
    );
  }

  return result;
}

function copyValidStep(step: ScriptedPracticeStep): ScriptedPracticeStep {
  if (!isRecord(step)) {
    throw new TypeError("Invalid scripted practice step");
  }

  const kind = step["kind"];

  if (typeof kind !== "string") {
    throw new TypeError("Invalid scripted practice step");
  }

  if (kind === "refused" || kind === "unavailable") {
    return { kind };
  }

  if (kind === "failure") {
    return { kind: "failure" };
  }

  if (kind === "script") {
    const script = step["script"];
    return { kind: "script", script: copyValidScript(script) };
  }

  const confirmationId = step["confirmationId"];
  const slot = kind === "confirmed" ? snapshotWindow(step["slot"]) : undefined;

  if (kind === "confirmed" && isNonEmptyString(confirmationId) && slot !== undefined) {
    return { kind: "confirmed", confirmationId, slot };
  }

  throw new TypeError("Invalid scripted practice step");
}

function validHistoryLimit(value: number | undefined): number {
  const limit = value ?? MAX_SCRIPTED_HISTORY_ENTRIES;

  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SCRIPTED_HISTORY_ENTRIES) {
    throw new TypeError("Invalid scripted practice history limit");
  }

  return limit;
}

function copyValidInput(input: PracticeCallInput): PracticeCallInput {
  if (!isRecord(input)) {
    throw new TypeError("Invalid practice call input");
  }

  return {
    request: copyValidRequest(input.request),
    practitioner: copyValidCandidate(input.practitioner),
  };
}

function copyInput(input: PracticeCallInput): PracticeCallInput {
  return {
    request: copyRequest(input.request),
    practitioner: copyPractitioner(input.practitioner),
  };
}
