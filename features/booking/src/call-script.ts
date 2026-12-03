import type { ConfirmedSlot } from "./index.ts";
import {
  copyWindow,
  isNonEmptyString,
  isRecord,
  isValidWindow,
} from "./validation.ts";

export const MAX_CALL_SCRIPT_TURNS = 20;
export const MAX_CALL_TURN_TEXT_LENGTH = 500;

export interface CallTurn {
  readonly speaker: "steve" | "partner";
  readonly text: string;
}

export type CallScriptResult =
  | {
      readonly kind: "confirmed";
      readonly confirmationId: string;
      readonly slot: ConfirmedSlot;
    }
  | { readonly kind: "declined" }
  | { readonly kind: "no-answer" };

export interface CallScript {
  readonly id: string;
  readonly turns: readonly CallTurn[];
  readonly result: CallScriptResult;
}

export function copyValidScript(script: unknown): CallScript {
  if (
    !isRecord(script) ||
    !isNonEmptyString(script["id"]) ||
    !Array.isArray(script["turns"]) ||
    script["turns"].length === 0 ||
    script["turns"].length > MAX_CALL_SCRIPT_TURNS
  ) {
    throw new TypeError("Invalid call script");
  }

  return {
    id: script["id"],
    turns: script["turns"].map(copyValidTurn),
    result: copyValidResult(script["result"]),
  };
}

export function copyScript(script: CallScript): CallScript {
  return {
    id: script.id,
    turns: script.turns.map((turn) => ({ speaker: turn.speaker, text: turn.text })),
    result:
      script.result.kind === "confirmed"
        ? {
            kind: "confirmed",
            confirmationId: script.result.confirmationId,
            slot: copyWindow(script.result.slot),
          }
        : { kind: script.result.kind },
  };
}

function copyValidTurn(turn: unknown): CallTurn {
  if (
    !isRecord(turn) ||
    (turn["speaker"] !== "steve" && turn["speaker"] !== "partner") ||
    !isNonEmptyString(turn["text"]) ||
    turn["text"].length > MAX_CALL_TURN_TEXT_LENGTH
  ) {
    throw new TypeError("Invalid call script turn");
  }

  return { speaker: turn["speaker"], text: turn["text"] };
}

function copyValidResult(result: unknown): CallScriptResult {
  if (isRecord(result)) {
    if (result["kind"] === "declined" || result["kind"] === "no-answer") {
      return { kind: result["kind"] };
    }

    if (
      result["kind"] === "confirmed" &&
      isNonEmptyString(result["confirmationId"]) &&
      isValidWindow(result["slot"])
    ) {
      return {
        kind: "confirmed",
        confirmationId: result["confirmationId"],
        slot: copyWindow(result["slot"]),
      };
    }
  }

  throw new TypeError("Invalid call script result");
}
