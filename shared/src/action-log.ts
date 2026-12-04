import { finish, readObject } from "./contract-error.ts";
import type {
  ContractError,
  ContractIssue,
  FieldReader,
  ParseResult,
} from "./contract-error.ts";

export const actionActorKinds = ["steve", "partner", "user"] as const;

export type ActionActor =
  | { readonly kind: "steve" }
  | {
      readonly kind: "partner";
      readonly partnerId: string;
      readonly simulated: true;
    }
  | { readonly kind: "user" };

export const actionKinds = [
  "proposal",
  "call",
  "booking",
  "notification-sent",
  "answer",
  "synthesis",
  "document-stored",
  "document-summarized",
  "email-received",
  "document-sent",
  "email-confirmation-received",
  "email-confirmation-validated",
] as const;

export type ActionKind = (typeof actionKinds)[number];

export const actionOutcomes = ["success", "failure"] as const;

export type ActionOutcome = {
  readonly status: (typeof actionOutcomes)[number];
  readonly detail?: string;
};

export const actionSubjectKinds = [
  "proposal",
  "call",
  "booking",
  "appointment",
  "notification",
  "answer",
  "observation",
  "synthesis",
  "document",
  "email",
] as const;

export type ActionSubject = {
  readonly kind: (typeof actionSubjectKinds)[number];
  readonly id: string;
};

export type NewActionLogEntry = {
  readonly actor: ActionActor;
  readonly action: ActionKind;
  readonly at: string;
  readonly outcome: ActionOutcome;
  readonly subject: ActionSubject;
};

export type ActionLogEntry = NewActionLogEntry & {
  readonly id: string;
  readonly seq: number;
};

export type ActionLogAppendError = ContractError | { readonly kind: "full" };

export type ActionLogAppendResult =
  | { readonly ok: true; readonly value: ActionLogEntry }
  | { readonly ok: false; readonly error: ActionLogAppendError };

/** Port. Features log through it; the action log (#149) implements it. Append only: no update, no delete. */
export type ActionLogWriter = {
  readonly append: (entry: NewActionLogEntry) => Promise<ActionLogAppendResult>;
};

const newEntryKeys = ["actor", "action", "at", "outcome", "subject"] as const;
const partnerKeys = ["kind", "partnerId", "simulated"];

function parseActor(
  input: unknown,
  path: string,
  issues: ContractIssue[],
): ActionActor | undefined {
  const peek = readObject(input, "", [], partnerKeys)?.raw("kind");
  const keys = peek === "steve" || peek === "user" ? ["kind"] : partnerKeys;
  const r = readObject(input, path, issues, keys);
  const kind = r?.oneOf("kind", actionActorKinds, "unknown actor kind");
  if (r === undefined || kind === undefined) return undefined;
  if (kind !== "partner") return { kind };
  const partnerId = r.string("partnerId");
  const simulated = r.literal("simulated", true, "must be true");
  if (partnerId === undefined || simulated === undefined) return undefined;
  return { kind, partnerId, simulated };
}

function parseOutcome(
  input: unknown,
  path: string,
  issues: ContractIssue[],
): ActionOutcome | undefined {
  const r = readObject(input, path, issues, ["status", "detail"]);
  const status = r?.oneOf("status", actionOutcomes, "unknown outcome status");
  const detail = r?.optionalString("detail");
  if (status === undefined) return undefined;
  return detail === undefined ? { status } : { status, detail };
}

function parseSubject(
  input: unknown,
  path: string,
  issues: ContractIssue[],
): ActionSubject | undefined {
  const r = readObject(input, path, issues, ["kind", "id"]);
  const kind = r?.oneOf("kind", actionSubjectKinds, "unknown subject kind");
  const id = r?.string("id");
  if (kind === undefined || id === undefined) return undefined;
  return { kind, id };
}

function readNew(r: FieldReader): NewActionLogEntry | undefined {
  const actor = r.object("actor", parseActor);
  const action = r.oneOf("action", actionKinds, "unknown action kind");
  const at = r.timestamp("at");
  const outcome = r.object("outcome", parseOutcome);
  const subject = r.object("subject", parseSubject);
  if (
    actor === undefined ||
    action === undefined ||
    at === undefined ||
    outcome === undefined ||
    subject === undefined
  ) {
    return undefined;
  }
  return { actor, action, at, outcome, subject };
}

export function parseNewActionLogEntry(
  input: unknown,
): ParseResult<NewActionLogEntry> {
  const issues: ContractIssue[] = [];
  const r = readObject(input, "", issues, newEntryKeys);
  return finish(issues, r && readNew(r));
}

export function parseActionLogEntry(
  input: unknown,
): ParseResult<ActionLogEntry> {
  const issues: ContractIssue[] = [];
  const r = readObject(input, "", issues, [...newEntryKeys, "id", "seq"]);
  const base = r && readNew(r);
  const id = r?.string("id");
  const seq = r?.positiveInteger("seq");
  if (base === undefined || id === undefined || seq === undefined) {
    return finish<ActionLogEntry>(issues, undefined);
  }
  return finish(issues, { ...base, id, seq });
}
