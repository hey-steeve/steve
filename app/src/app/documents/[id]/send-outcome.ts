import type { SendStoredDocumentErrorReason, SendStoredDocumentResult } from "../../../journey/send-document.ts";

/** Client-safe view of a send. The raw reason never leaves the server. */
export type SendOutcome =
  | { readonly status: "sent"; readonly deduplicated: boolean; readonly sentAt: string }
  | { readonly status: "retryable" }
  | { readonly status: "terminal" };

const retryable: Record<SendStoredDocumentErrorReason, boolean> = {
  "invalid-request": false,
  "not-authorized": false,
  "dependency-unavailable": false,
  "document-not-found": false,
  "vault-unavailable": true,
  "gateway-rejected": false,
  "request-in-progress": true,
  "request-mismatch": false,
  "unknown-recipient": false,
  "delivery-failure": true,
  "storage-failure": true,
  "gateway-unavailable": true,
};

export function outcomeFromSend(result: SendStoredDocumentResult): SendOutcome {
  if (result.status === "sent") return { status: "sent", deduplicated: result.deduplicated, sentAt: result.sentAt };
  return retryable[result.reason] === true ? { status: "retryable" } : { status: "terminal" };
}
