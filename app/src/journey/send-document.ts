import type { ActionLog } from "@steve/action-log";
import type { Inbox, SendDocumentError } from "@steve/inbox";
import type { ActionActor } from "@steve/shared";
import type { Vault } from "@steve/vault";

export type SendStoredDocumentErrorReason =
  | "invalid-request"
  | "not-authorized"
  | "dependency-unavailable"
  | "document-not-found"
  | "vault-unavailable"
  | "gateway-rejected"
  | "request-in-progress"
  | "delivery-failure"
  | "storage-failure"
  | "gateway-unavailable";

export type SendStoredDocumentResult =
  | {
      readonly status: "sent";
      readonly requestId: string;
      readonly documentId: string;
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
};

const inputKeys = ["requestId", "documentId", "practitionerEmail", "subject", "textBody", "authorization"];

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNonBlank = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

export function createSendDocument(deps: SendDocumentDeps) {
  const { vault, inbox, actionLog, runExclusive, now } = deps;

  return async function sendStoredDocument(input: unknown): Promise<SendStoredDocumentResult> {
    let requestId: unknown;
    let documentId: unknown;
    let practitionerEmail: unknown;
    let subject: unknown;
    let textBody: unknown;
    let authorization: unknown;
    let shapeOk = isRecord(input) && Object.keys(input).every((key) => inputKeys.includes(key));
    if (isRecord(input)) {
      ({ requestId, documentId, practitionerEmail, subject, textBody, authorization } = input);
      shapeOk = shapeOk && isNonBlank(requestId) && isNonBlank(documentId);
    }

    let at: string;
    try {
      const clock = now();
      if (!(clock instanceof Date) || !Number.isFinite(clock.getTime())) throw new Error("clock");
      at = clock.toISOString();
    } catch {
      throw new TypeError("journey: invalid clock");
    }

    const logId = isNonBlank(requestId) ? requestId : "invalid-request";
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

    if (!shapeOk || !isNonBlank(requestId) || !isNonBlank(documentId)) return fail("invalid-request");

    return runExclusive(`send-document:${requestId}`, async () => {
      const authorized = isRecord(authorization) && Object.keys(authorization).length === 1 && authorization["authorized"] === true;
      if (!authorized) return fail("not-authorized", { kind: "user" });
      if (vault === undefined || inbox === undefined) return fail("dependency-unavailable");

      let got: Awaited<ReturnType<Vault["get"]>>;
      try {
        got = await vault.get(documentId);
      } catch {
        return fail("vault-unavailable");
      }
      if (!got.ok) return fail(got.error.code === "DOCUMENT_NOT_FOUND" ? "document-not-found" : "vault-unavailable");
      const document = got.value;

      const request = {
        requestId,
        practitionerEmail,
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
        providerMessageId: sent.providerMessageId,
        sentAt: sent.sentAt,
        deduplicated: sent.deduplicated,
        logged,
      };
    });
  };
}
