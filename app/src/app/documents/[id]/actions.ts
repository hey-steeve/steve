"use server";

import { getDemoRuntime } from "../../../server/demo/demo-runtime.ts";
import { readDocumentDetail } from "../../../server/documents/documents-read.ts";
import { outcomeFromSend, type SendOutcome } from "./send-outcome.ts";

const maxIdLength = 128;
const keys = ["requestId", "documentId", "recipientId", "confirmed"];

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= maxIdLength;

/** Only the four expected fields pass. The client never sends an address or a subject. */
function parse(input: unknown): { requestId: string; documentId: string; recipientId: string } | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const record: Record<string, unknown> = Object.fromEntries(Object.entries(input));
  const own = Object.keys(record);
  if (own.length !== keys.length || !keys.every((key) => own.includes(key))) return undefined;
  const { requestId, documentId, recipientId, confirmed } = record;
  if (!isId(requestId) || !isId(documentId) || !isId(recipientId) || confirmed !== true) return undefined;
  return { requestId, documentId, recipientId };
}

export async function sendDocumentAction(input: unknown): Promise<SendOutcome> {
  const checked = parse(input);
  if (checked === undefined) return { status: "terminal" };
  try {
    const demo = getDemoRuntime();
    const read = await readDocumentDetail(demo, checked.documentId);
    if (read.status === "not-found") return { status: "terminal" };
    if (read.status === "error") return { status: "retryable" };
    // The subject comes from the stored file name, never the locale: a retry keeps one fingerprint.
    const request = { ...checked, subject: read.document.fileName, authorization: { authorized: true } };
    return outcomeFromSend(await demo.mutate((runtime) => runtime.sendStoredDocument(request)));
  } catch {
    return { status: "retryable" };
  }
}
