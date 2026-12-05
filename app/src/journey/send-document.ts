import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { ActionLog } from "@steve/action-log";
import { inboxLimits } from "@steve/inbox";
import type { Inbox, SendDocumentError } from "@steve/inbox";
import type { ActionActor } from "@steve/shared";
import type { Vault } from "@steve/vault";
import type { createRecipientDirectory } from "./send-recipients.ts";
import { isSyntheticEmail } from "./send-recipients.ts";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";

export type SendStoredDocumentErrorReason =
  | "invalid-request"
  | "not-authorized"
  | "dependency-unavailable"
  | "document-not-found"
  | "vault-unavailable"
  | "gateway-rejected"
  | "request-in-progress"
  | "request-mismatch"
  | "unknown-recipient"
  | "delivery-failure"
  | "storage-failure"
  | "gateway-unavailable";

export type SendStoredDocumentResult =
  | {
      readonly status: "sent";
      readonly requestId: string;
      readonly documentId: string;
      readonly recipientId: string;
      readonly source: "scripted";
      readonly providerMessageId: string;
      readonly sentAt: string;
      readonly deduplicated: boolean;
      readonly logged: boolean;
    }
  | { readonly status: "error"; readonly reason: SendStoredDocumentErrorReason };

export type SendDocumentDeps = {
  readonly vault: Pick<Vault, "get"> | undefined;
  readonly inbox: Pick<Inbox, "sendDocument"> | undefined;
  readonly actionLog: ActionLog;
  readonly runExclusive: <T>(id: string, task: () => Promise<T>) => Promise<T>;
  readonly now: () => Date;
  readonly requestsPath: string;
  readonly recipients: ReturnType<typeof createRecipientDirectory>;
};

const inputKeys = ["requestId", "documentId", "recipientId", "subject", "textBody", "authorization"];

const inboxReasons: Record<SendDocumentError["code"], SendStoredDocumentErrorReason> = {
  NOT_AUTHORIZED: "not-authorized",
  GATEWAY_REJECTED: "gateway-rejected",
  REQUEST_IN_PROGRESS: "request-in-progress",
  INVALID_SEND_REQUEST: "invalid-request",
  DELIVERY_FAILURE: "delivery-failure",
  INVALID_GATEWAY_RESPONSE: "delivery-failure",
  STORAGE_FAILURE: "storage-failure",
  GATEWAY_UNAVAILABLE: "gateway-unavailable",
};

// Inbox codes where no send reservation exists or it was freed.
const noReservation = new Set<SendDocumentError["code"]>(["INVALID_SEND_REQUEST", "NOT_AUTHORIZED", "GATEWAY_UNAVAILABLE", "GATEWAY_REJECTED"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const requestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:@+-]*$/;
const isRequestId = (value: unknown): value is string =>
  typeof value === "string" && value.length <= inboxLimits.outboundRequestIdCharacters && requestIdPattern.test(value);
const isNonBlank = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

const readRequests = (path: string): Record<string, string> => {
  if (!existsSync(path)) return {};
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(parsed) || !Object.values(parsed).every((v) => typeof v === "string")) throw new TypeError("corrupt");
  return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
};

export function createSendDocument(deps: SendDocumentDeps) {
  const { vault, inbox, actionLog, runExclusive, now, requestsPath, recipients } = deps;

  return async function sendStoredDocument(input: unknown): Promise<SendStoredDocumentResult> {
    const record = isRecord(input) ? input : undefined;
    const own = (key: string): unknown => (record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined);
    const requestId = own("requestId");
    const documentId = own("documentId");
    const recipientId = own("recipientId");
    const subject = own("subject");
    const textBody = own("textBody");
    const authorization = own("authorization");
    const shapeOk =
      record !== undefined &&
      Object.keys(record).every((key) => inputKeys.includes(key)) &&
      isRequestId(requestId) &&
      isNonBlank(documentId);

    let at: string;
    try {
      at = now().toISOString();
    } catch {
      throw new TypeError("journey: invalid clock");
    }

    const logId = isRequestId(requestId) ? requestId : "invalid-request";
    const append = async (actor: ActionActor, status: "success" | "failure", detail: string): Promise<boolean> => {
      try {
        const result = await actionLog.append({
          actor,
          action: "document-sent",
          at,
          outcome: { status, detail },
          subject: { kind: "email", id: logId },
        });
        return result.ok;
      } catch {
        return false;
      }
    };
    const fail = async (
      reason: SendStoredDocumentErrorReason,
      actor: ActionActor = { kind: "steve" },
    ): Promise<SendStoredDocumentResult> => {
      await append(actor, "failure", reason);
      return { status: "error", reason };
    };

    if (!shapeOk || !isRequestId(requestId) || !isNonBlank(documentId)) return fail("invalid-request");

    return runExclusive(`send-document:${requestId}`, async () => {
      const authorized =
        isRecord(authorization) &&
        Object.keys(authorization).length === 1 &&
        Object.hasOwn(authorization, "authorized") &&
        authorization["authorized"] === true;
      if (!authorized) return fail("not-authorized", { kind: "user" });
      if (vault === undefined || inbox === undefined) return fail("dependency-unavailable");
      if (!isNonBlank(recipientId)) return fail("invalid-request");
      const recipient = recipients.resolve(recipientId);
      const recipientEmail = recipient?.email;
      if (recipient === undefined || !isSyntheticEmail(recipientEmail)) return fail("unknown-recipient");

      const fingerprint = createHash("sha256")
        .update(JSON.stringify([documentId, recipientId, subject, textBody ?? null]))
        .digest("hex");
      try {
        const known = readRequests(requestsPath)[requestId];
        if (known !== undefined && known !== fingerprint) return fail("request-mismatch");
      } catch {
        return fail("storage-failure");
      }

      let got: Awaited<ReturnType<Vault["get"]>>;
      try {
        got = await vault.get(documentId);
      } catch {
        return fail("vault-unavailable");
      }
      if (!got.ok) {
        if (got.error.code === "DOCUMENT_NOT_FOUND") return fail("document-not-found");
        return fail(got.error.code === "INVALID_DOCUMENT" ? "invalid-request" : "vault-unavailable");
      }
      const document = got.value;

      let wroteFingerprint = false;
      try {
        const requests = readRequests(requestsPath);
        if (requests[requestId] === undefined) {
          if (Object.keys(requests).length >= inboxLimits.trackedOutboundRequests) return fail("storage-failure");
          writeJsonAtomic(requestsPath, { ...requests, [requestId]: fingerprint });
          wroteFingerprint = true;
        }
      } catch {
        return fail("storage-failure");
      }

      const request = {
        requestId,
        practitionerEmail: recipientEmail,
        subject,
        ...(textBody === undefined ? {} : { textBody }),
        attachments: [
          {
            id: document.id,
            fileName: document.fileName,
            mimeType: document.mimeType,
            bytes: new Uint8Array(document.content),
          },
        ],
        authorization: { authorized: true },
      };
      let sent: Awaited<ReturnType<Inbox["sendDocument"]>>;
      try {
        sent = await inbox.sendDocument(request);
      } catch {
        return fail("delivery-failure");
      }
      if (sent.status === "not-sent") {
        if (wroteFingerprint && noReservation.has(sent.error.code)) {
          try {
            const { [requestId]: _dropped, ...rest } = readRequests(requestsPath);
            writeJsonAtomic(requestsPath, rest);
          } catch {
            return fail("storage-failure");
          }
        }
        return fail(inboxReasons[sent.error.code] ?? "delivery-failure");
      }

      let shouldAppend = !sent.deduplicated;
      let logged = true;
      if (sent.deduplicated) {
        try {
          const entries = await actionLog.read({ subject: { kind: "email", id: requestId } });
          const recorded = entries.some((e) => e.action === "document-sent" && e.outcome.status === "success");
          shouldAppend = !recorded;
        } catch {
          logged = false;
        }
      }
      if (shouldAppend) {
        logged = await append({ kind: "user" }, "success", sent.deduplicated ? "sent (deduplicated)" : "sent");
      }
      return {
        status: "sent",
        requestId,
        documentId,
        recipientId,
        source: "scripted",
        providerMessageId: sent.providerMessageId,
        sentAt: sent.sentAt,
        deduplicated: sent.deduplicated,
        logged,
      };
    });
  };
}
