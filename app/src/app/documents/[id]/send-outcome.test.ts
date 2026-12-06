import { expect, it } from "vitest";
import type { SendStoredDocumentErrorReason } from "../../../journey/send-document.ts";
import { outcomeFromSend } from "./send-outcome.ts";

const sent = { status: "sent", requestId: "r", documentId: "d", recipientId: "x", source: "scripted", providerMessageId: "p", sentAt: "2026-12-01T10:00:00.000Z", logged: true } as const;
const reasons: Record<SendStoredDocumentErrorReason, "retryable" | "terminal"> = {
  "invalid-request": "terminal", "not-authorized": "terminal", "dependency-unavailable": "terminal", "document-not-found": "terminal",
  "vault-unavailable": "retryable", "gateway-rejected": "terminal", "request-in-progress": "retryable", "request-mismatch": "terminal",
  "unknown-recipient": "terminal", "delivery-failure": "retryable", "storage-failure": "retryable", "gateway-unavailable": "retryable",
};

const cases: [SendStoredDocumentErrorReason, "retryable" | "terminal"][] = [
  ["invalid-request", "terminal"], ["not-authorized", "terminal"], ["dependency-unavailable", "terminal"], ["document-not-found", "terminal"],
  ["vault-unavailable", "retryable"], ["gateway-rejected", "terminal"], ["request-in-progress", "retryable"], ["request-mismatch", "terminal"],
  ["unknown-recipient", "terminal"], ["delivery-failure", "retryable"], ["storage-failure", "retryable"], ["gateway-unavailable", "retryable"],
];

it("covers every reason", () => expect(cases.map(([reason]) => reason).sort()).toEqual(Object.keys(reasons).sort()));

it.each(cases)("maps %s to %s and hides the reason", (reason, status) => {
  expect(outcomeFromSend({ status: "error", reason })).toEqual({ status });
});

it.each([true, false])("maps a sent result with deduplicated=%s", (deduplicated) => {
  expect(outcomeFromSend({ ...sent, deduplicated })).toEqual({ status: "sent", deduplicated, sentAt: sent.sentAt });
});
