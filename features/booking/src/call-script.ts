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

const SCRIPT_ID_PATTERN = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

export function copyValidScript(script: unknown): CallScript {
  if (!isRecord(script)) {
    throw new TypeError("Invalid call script");
  }

  const id = own(script, "id");
  const turns = own(script, "turns");
  const result = own(script, "result");

  if (
    typeof id !== "string" ||
    !SCRIPT_ID_PATTERN.test(id) ||
    !Array.isArray(turns) ||
    turns.length === 0 ||
    turns.length > MAX_CALL_SCRIPT_TURNS
  ) {
    throw new TypeError("Invalid call script");
  }

  const copiedTurns: CallTurn[] = [];

  for (let i = 0; i < turns.length; i += 1) {
    if (!Object.hasOwn(turns, i)) {
      throw new TypeError("Invalid call script turn");
    }

    copiedTurns.push(copyValidTurn(turns[i]));
  }

  return { id, turns: copiedTurns, result: copyValidResult(result) };
}

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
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
  if (!isRecord(turn)) {
    throw new TypeError("Invalid call script turn");
  }

  const speaker = own(turn, "speaker");
  const text = own(turn, "text");

  if (
    (speaker !== "steve" && speaker !== "partner") ||
    !isNonEmptyString(text) ||
    text.length > MAX_CALL_TURN_TEXT_LENGTH
  ) {
    throw new TypeError("Invalid call script turn");
  }

  return { speaker, text };
}

function copyValidResult(result: unknown): CallScriptResult {
  if (isRecord(result)) {
    const kind = own(result, "kind");

    if (kind === "declined" || kind === "no-answer") {
      return { kind };
    }

    const confirmationId = own(result, "confirmationId");
    const slot = own(result, "slot");

    if (kind === "confirmed" && isNonEmptyString(confirmationId) && isValidWindow(slot)) {
      return { kind: "confirmed", confirmationId, slot: copyWindow(slot) };
    }
  }

  throw new TypeError("Invalid call script result");
}
