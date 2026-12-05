import { createHash } from "node:crypto";
import type { ActionLog } from "@steve/action-log";
import { inboxLimits } from "@steve/inbox";
import type { AppointmentConfirmationReceivedEvent, Inbox } from "@steve/inbox";
import type { ActionKind, ActionLogEntry } from "@steve/shared";
import { supportedDocumentMimeTypes, vaultLimits } from "@steve/vault";
import type { Vault } from "@steve/vault";
import { maxReceivedMessages } from "./received-document-store.ts";
import type { ReceivedDocument, ReceivedDocumentStore } from "./received-document-store.ts";

export type ReceivedDocumentOutcome = {
  readonly attachmentId: string;
  readonly documentId: string;
  readonly status: "stored" | "rejected" | "error";
  readonly reason?: string;
  readonly summary: "made" | "failed" | "not-attempted";
  readonly complete: boolean;
};

export type ReceiveInboundMessageResult =
  | {
      readonly status: "processed" | "retry-needed";
      readonly providerMessageId: string;
      readonly documents: readonly ReceivedDocumentOutcome[];
      readonly confirmations: readonly AppointmentConfirmationReceivedEvent[];
    }
  | { readonly status: "unsupported" }
  | { readonly status: "duplicate" }
  | {
      readonly status: "error";
      readonly reason: "invalid-message" | "dependency-unavailable" | "inbox-failure" | "store-full" | "store-failure";
    };

export type ReceivedDocumentsDeps = {
  readonly inbox?: Pick<Inbox, "ingestMessage"> | undefined;
  readonly vault?: Pick<Vault, "store" | "get" | "summarize"> | undefined;
  readonly actionLog: Pick<ActionLog, "read" | "append">;
  readonly store: ReceivedDocumentStore;
  readonly runExclusive: <T>(id: string, task: () => Promise<T>) => Promise<T>;
  readonly now: () => Date;
};

const CLOCK_MESSAGE = "journey: invalid clock";
const TERMINAL = new Set(["INVALID_DOCUMENT", "UNSUPPORTED_CONTENT_TYPE", "DUPLICATE_CONTENT"]);

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export function createReceivedDocuments(deps: ReceivedDocumentsDeps): {
  receiveInboundMessage(message: unknown): Promise<ReceiveInboundMessageResult>;
} {
  const { inbox, vault, actionLog, store, runExclusive, now } = deps;
  // Last resort when both the staging file and the spill file fail to write. A process restart loses these.
  const unstaged = new Map<string, readonly ReceivedDocument[]>();
  type Stored = { readonly kind: "stored" } | { readonly kind: "rejected" | "error"; readonly code: string };
  async function storeInVault(v: NonNullable<typeof vault>, id: string, sourceId: string, doc: ReceivedDocument): Promise<Stored> {
    const mimeType = supportedDocumentMimeTypes.find((m) => m === doc.mimeType);
    if (mimeType === undefined) return { kind: "rejected", code: "UNSUPPORTED_CONTENT_TYPE" };
    try {
      const stored = await v.store({ id, fileName: doc.fileName, mimeType, content: doc.bytes, provenance: { kind: "inbox-attachment", sourceId } });
      if (stored.ok) return { kind: "stored" };
      const code = stored.error.code;
      if (code === "DUPLICATE_DOCUMENT") {
        const found = await v.get(id);
        return found.ok ? { kind: "stored" } : { kind: "error", code: found.error.code };
      }
      const terminal = TERMINAL.has(code) || (code === "CONTENT_TOO_LARGE" && stored.error.field === "content");
      return { kind: terminal ? "rejected" : "error", code };
    } catch {
      return { kind: "error", code: "STORAGE_FAILURE" };
    }
  }
  async function processDocument(
    v: NonNullable<typeof vault>,
    at: string,
    providerMessageId: string,
    doc: ReceivedDocument,
  ): Promise<ReceivedDocumentOutcome> {
    const documentId = `inbox-${sha256(`${providerMessageId}\n${doc.attachmentId}`).slice(0, 40)}`;
    const sourceId =
      providerMessageId.length <= vaultLimits.metadataSourceCharacters ? providerMessageId : `sha256-${sha256(providerMessageId)}`;
    const subject = { kind: "document", id: documentId } as const;
    const base = { attachmentId: doc.attachmentId, documentId };
    const result = await storeInVault(v, documentId, sourceId, doc);
    const status = result.kind;
    const reason = result.kind === "stored" ? undefined : result.code;
    const outcome = (summary: ReceivedDocumentOutcome["summary"], complete: boolean): ReceivedDocumentOutcome =>
      reason === undefined ? { ...base, status, summary, complete } : { ...base, status, reason, summary, complete };
    let history: readonly ActionLogEntry[];
    try {
      history = await actionLog.read({ subject });
    } catch {
      return outcome("not-attempted", false);
    }
    const find = (action: ActionKind, outcomeStatus?: string, detail?: string) =>
      history.find(
        (e) =>
          e.action === action &&
          (outcomeStatus === undefined || e.outcome.status === outcomeStatus) &&
          (detail === undefined || e.outcome.detail === detail),
      );
    const append = async (action: ActionKind, outcomeStatus: "success" | "failure", detail: string): Promise<boolean> => {
      try {
        const appended = await actionLog.append({ actor: { kind: "steve" }, action, at, outcome: { status: outcomeStatus, detail }, subject });
        return appended.ok;
      } catch {
        return false;
      }
    };
    if (result.kind === "error") {
      await append("document-stored", "failure", result.code);
      return outcome("not-attempted", false);
    }
    if (result.kind === "rejected") {
      const logged = find("document-stored", "failure", result.code) !== undefined || (await append("document-stored", "failure", result.code));
      return outcome("not-attempted", logged);
    }
    if (find("document-stored", "success") === undefined && !(await append("document-stored", "success", "inbox-attachment"))) {
      return outcome("not-attempted", false);
    }
    const existing = find("document-summarized");
    if (existing !== undefined) return outcome(existing.outcome.status === "success" ? "made" : "failed", true);
    let summarized: Awaited<ReturnType<typeof v.summarize>>;
    try {
      summarized = await v.summarize(documentId);
    } catch {
      summarized = { ok: false, error: { code: "SUMMARIZATION_FAILURE", message: "summarization failed" } };
    }
    const logged = summarized.ok
      ? await append("document-summarized", "success", "summary-made")
      : await append("document-summarized", "failure", summarized.error.code);
    return outcome(summarized.ok ? "made" : "failed", logged);
  }
  async function locked(
    i: NonNullable<typeof inbox>,
    v: NonNullable<typeof vault>,
    at: string,
    message: unknown,
    providerMessageId: string,
  ): Promise<ReceiveInboundMessageResult> {
    let documents: readonly ReceivedDocument[] = [];
    let confirmations: readonly AppointmentConfirmationReceivedEvent[] = [];
    let existing: ReturnType<typeof store.get>;
    let readable = true;
    try {
      existing = store.get(providerMessageId);
    } catch {
      readable = false;
    }
    const held = unstaged.get(providerMessageId);
    if (existing !== undefined) {
      documents = existing.documents;
      unstaged.delete(providerMessageId);
    } else if (held !== undefined) {
      documents = held;
      try {
        store.add({ providerMessageId, documents });
        unstaged.delete(providerMessageId);
      } catch {
        // Both files still fail: the memory copy stays.
      }
    } else {
      if (!readable) return { status: "error", reason: "store-failure" };
      try {
        if (store.count() + unstaged.size >= maxReceivedMessages) return { status: "error", reason: "store-full" };
      } catch {
        return { status: "error", reason: "store-failure" };
      }
    }
    if (documents.length === 0) {
      let ingested: Awaited<ReturnType<typeof i.ingestMessage>>;
      try {
        ingested = await i.ingestMessage(message);
      } catch {
        return { status: "error", reason: "inbox-failure" };
      }
      if (ingested.status === "failed") {
        return { status: "error", reason: ingested.error.code === "INVALID_MESSAGE" ? "invalid-message" : "inbox-failure" };
      }
      if (ingested.status === "unsupported") return { status: "unsupported" };
      if (ingested.status === "duplicate") return { status: "duplicate" };
      const received: ReceivedDocument[] = [];
      const found: AppointmentConfirmationReceivedEvent[] = [];
      for (const event of ingested.events) {
        if (event.type === "document-received") {
          const { id, fileName, mimeType, bytes } = event.document;
          received.push({ attachmentId: id, fileName, mimeType, bytes: new Uint8Array(bytes) });
        } else {
          found.push(event);
        }
      }
      documents = received;
      confirmations = found;
      if (documents.length > 0) {
        try {
          store.add({ providerMessageId, documents });
        } catch {
          if (unstaged.size < maxReceivedMessages) unstaged.set(providerMessageId, documents);
        }
      }
    }
    const outcomes: ReceivedDocumentOutcome[] = [];
    for (const doc of documents) outcomes.push(await processDocument(v, at, providerMessageId, doc));
    const complete = outcomes.every((o) => o.complete);
    if (complete && documents.length > 0) {
      unstaged.delete(providerMessageId);
      try {
        store.remove(providerMessageId);
      } catch {
        // The next retry finds every log entry and finishes.
      }
    }
    return { status: complete ? "processed" : "retry-needed", providerMessageId, documents: outcomes, confirmations };
  }
  return {
    async receiveInboundMessage(message) {
      let at: string;
      try {
        const clock = now();
        if (!(clock instanceof Date) || !Number.isFinite(clock.getTime())) throw new TypeError(CLOCK_MESSAGE);
        at = clock.toISOString();
      } catch {
        throw new TypeError(CLOCK_MESSAGE);
      }
      const idValue: unknown =
        typeof message === "object" && message !== null && !Array.isArray(message) ? Reflect.get(message, "providerMessageId") : undefined;
      if (typeof idValue !== "string" || idValue.length === 0 || idValue.length > inboxLimits.providerMessageIdCharacters) {
        return { status: "error", reason: "invalid-message" };
      }
      const providerMessageId = idValue;
      if (inbox === undefined || vault === undefined) return { status: "error", reason: "dependency-unavailable" };
      return runExclusive("received-documents", () => locked(inbox, vault, at, message, providerMessageId));
    },
  };
}
