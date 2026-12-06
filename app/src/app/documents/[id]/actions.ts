"use server";

import { getDemoRuntime } from "../../../server/demo/demo-runtime.ts";
import { ID_LIMIT } from "../../../server/documents/documents-read.ts";
import { outcomeFromSend, type SendOutcome } from "./send-outcome.ts";

const maxIdLength = 128;
const keys = ["requestId", "documentId", "recipientId", "confirmed"];

const isId = (value: unknown, limit = maxIdLength): value is string => typeof value === "string" && value.length > 0 && value.length <= limit;

/** Only the four expected fields pass. The client never sends an address or a subject. */
function parse(input: unknown): { requestId: string; documentId: string; recipientId: string } | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const own = Object.keys(input);
  if (own.length !== keys.length || !keys.every((key) => own.includes(key))) return undefined;
  const record: Record<string, unknown> = Object.fromEntries(Object.entries(input));
  const { requestId, documentId, recipientId, confirmed } = record;
  if (!isId(requestId) || !isId(documentId, ID_LIMIT) || !isId(recipientId) || confirmed !== true) return undefined;
  return { requestId, documentId, recipientId };
}

export async function sendDocumentAction(input: unknown): Promise<SendOutcome> {
  const checked = parse(input);
  if (checked === undefined) return { status: "terminal" };
  try {
    const demo = getDemoRuntime();
    return await demo.mutate(async (runtime): Promise<SendOutcome> => {
      const read = await runtime.readDocument(checked.documentId);
      if (read.status === "not-found") return { status: "terminal" };
      if (read.status === "error") return { status: "retryable" };
      // The subject comes from the stored file name, never the locale: a retry keeps one fingerprint.
      const request = { ...checked, subject: read.document.fileName, authorization: { authorized: true as const } };
      return outcomeFromSend(await runtime.sendStoredDocument(request));
    });
  } catch {
    return { status: "retryable" };
  }
}
