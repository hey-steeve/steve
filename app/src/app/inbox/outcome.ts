import type { IgnoreEmailConfirmationResult, ValidateEmailConfirmationResult } from "../../journey/email-confirmation.ts";

export type InboxOutcome =
  | { readonly status: "validated"; readonly appointmentId: string }
  | { readonly status: "still-pending"; readonly reason: Extract<ValidateEmailConfirmationResult, { status: "pending" }>["reason"] }
  | { readonly status: "ignored" }
  | { readonly status: "gone" }
  | { readonly status: "error" };

export const maxConfirmationIdLength = 256;

/** The id is a provider message id: a bounded, nonempty string. Anything else is refused. */
export function parseConfirmationId(id: unknown): string | undefined {
  return typeof id === "string" && id.length > 0 && id.length <= maxConfirmationIdLength ? id : undefined;
}

const assertNever = (value: never): never => {
  throw new Error(`inbox: unmapped status ${JSON.stringify(value)}`);
};

/** Exhaustive: a new status fails to compile until it is mapped. Raw error text never leaves. */
export function outcomeFromValidate(result: ValidateEmailConfirmationResult): InboxOutcome {
  switch (result.status) {
    case "validated":
    case "already-validated":
      return { status: "validated", appointmentId: result.appointmentId };
    case "pending":
      return { status: "still-pending", reason: result.reason };
    case "ignored":
      return { status: "ignored" };
    case "unknown":
      return { status: "gone" };
    case "error":
      return { status: "error" };
    default:
      return assertNever(result);
  }
}

export function outcomeFromIgnore(result: IgnoreEmailConfirmationResult): InboxOutcome {
  switch (result.status) {
    case "ignored":
    case "already-ignored":
      return { status: "ignored" };
    case "already-validated":
      return { status: "validated", appointmentId: result.appointmentId };
    case "unknown":
      return { status: "gone" };
    case "error":
      return { status: "error" };
    default:
      return assertNever(result);
  }
}
