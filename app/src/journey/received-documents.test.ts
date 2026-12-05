import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryInboxStorage, createInbox } from "@steve/inbox";
import type { AppointmentConfirmationReceivedEvent, DocumentReceivedEvent, Inbox, IngestMessageResult } from "@steve/inbox";
import type { ActionSubject } from "@steve/shared";
import { InMemoryDocumentStorage, ScriptedSummarizer, createVault } from "@steve/vault";
import type { StoredDocument } from "@steve/vault";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";
import { createFileReceivedDocumentStore, maxReceivedMessages } from "./received-document-store.ts";
import type { ReceivedDocumentStore } from "./received-document-store.ts";
import { createReceivedDocuments } from "./received-documents.ts";
import { createJourneyRuntime } from "./runtime.ts";

const encoder = new TextEncoder();
const bodyText = "Synthetic report text for the vault.";
/** Minimal uncompressed one-page PDF. Synthetic text only. */
function syntheticPdf(text: string): Uint8Array {
  const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let source = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(source.length);
    source += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = source.length;
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) source += `${String(offset).padStart(10, "0")} 00000 n \n`;
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return encoder.encode(source);
}
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const stableId = (messageId: string, attachmentId: string) => `inbox-${sha(`${messageId}\n${attachmentId}`).slice(0, 40)}`;
const subjectOf = (id: string): ActionSubject => ({ kind: "document", id });

function attachment(id = "att-1", content = bodyText, mimeType = "text/plain") {
  return { id, fileName: `${id}.txt`, mimeType, bytes: encoder.encode(content) };
}

function message(id = "msg-1", attachments: readonly Record<string, unknown>[] = [attachment()]) {
  return {
    providerMessageId: id,
    from: "practice@example.test",
    to: "user@steve.example.test",
    subject: "Synthetic report",
    attachments,
    receivedAt: "2026-12-01T08:00:00+01:00",
  };
}

class FlakyStorage extends InMemoryDocumentStorage {
  failures = 0;
  override async create(document: StoredDocument) {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error("synthetic storage failure");
    }
    return super.create(document);
  }
}

class ScriptedStorage extends InMemoryDocumentStorage {
  outcomes: ("ok" | "capacity-exceeded" | "throw")[] = [];
  override async create(document: StoredDocument) {
    const next = this.outcomes.shift();
    if (next === "throw") throw new Error("synthetic storage failure");
    if (next === "capacity-exceeded") return next;
    return super.create(document);
  }
}

let dir: string;
const now = () => new Date("2026-12-01T07:10:00.000Z");
const noSend: Inbox["sendDocument"] = async () => {
  throw new Error("unused");
};
const receivedFile = () => join(dir, "received-documents.json");
const spillFile = () => join(dir, "received-documents-spill.json");
const recordsOnDisk = (): unknown[] => {
  const parsed: unknown = JSON.parse(readFileSync(receivedFile(), "utf8"));
  return Array.isArray(parsed) ? parsed : [];
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "received-documents-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function setup(options: { storage?: InMemoryDocumentStorage; summarize?: boolean; documentIds?: string[] } = {}) {
  const storage = options.storage ?? new InMemoryDocumentStorage();
  const summarizer =
    options.summarize === false
      ? undefined
      : new ScriptedSummarizer(
          (options.documentIds ?? []).map((documentId) => ({
            documentId,
            output: { assertions: [{ text: "The report has synthetic text.", evidence: ["Synthetic report text"] }] },
          })),
        );
  const vault = createVault({ storage, ...(summarizer === undefined ? {} : { summarizer }) });
  const store = vi.spyOn(vault, "store");
  const realInbox = createInbox({
    classifier: { classify: async (m) => ({ type: "report", attachmentIds: m.attachments.map((a) => a.id) }) },
    storage: new InMemoryInboxStorage(),
    clock: { now: () => "2026-12-01T07:00:00.000Z" },
  });
  const ingest = vi.fn((m: unknown) => realInbox.ingestMessage(m));
  const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox: { ingestMessage: ingest, sendDocument: noSend } });
  const entries = async (id: string) => (await runtime.actionLog.read({ subject: subjectOf(id) })).map((e) => `${e.action}:${e.outcome.status}:${e.outcome.detail ?? ""}`);
  return { runtime, vault, store, ingest, entries };
}

describe("received documents journey", () => {
  it("stores the attachment, summarizes it and logs both steps", async () => {
    const id = stableId("msg-1", "att-1");
    const { runtime, vault, ingest } = setup({ documentIds: [id] });
    const result = await runtime.receiveInboundMessage(message());
    expect(result).toEqual({
      status: "processed",
      providerMessageId: "msg-1",
      documents: [{ attachmentId: "att-1", documentId: id, status: "stored", summary: "made", complete: true }],
      confirmations: [],
    });
    const listed = await vault.list();
    expect(listed.ok && listed.value.map((d) => d.id)).toEqual([id]);
    const doc = await vault.get(id);
    expect(doc.ok && doc.value.provenance).toEqual({ kind: "inbox-attachment", sourceId: "msg-1" });
    expect(doc.ok && Array.from(doc.value.content)).toEqual(Array.from(encoder.encode(bodyText)));
    const log = await runtime.actionLog.read({ subject: subjectOf(id) });
    expect(log.map((e) => [e.action, e.outcome.status, e.outcome.detail])).toEqual([
      ["document-stored", "success", "inbox-attachment"],
      ["document-summarized", "success", "summary-made"],
    ]);
    const [first, second] = log;
    expect(first?.seq).toBeLessThan(second?.seq ?? -1);
    expect(log.every((e) => e.actor.kind === "steve" && e.at === "2026-12-01T07:10:00.000Z")).toBe(true);
    expect(recordsOnDisk()).toEqual([]);
    expect(ingest).toHaveBeenCalledTimes(1);
  });

  it("returns duplicate for the same message and adds nothing", async () => {
    const id = stableId("msg-1", "att-1");
    const { runtime, vault } = setup({ documentIds: [id] });
    await runtime.receiveInboundMessage(message());
    const before = (await runtime.actionLog.read()).length;
    expect(await runtime.receiveInboundMessage(message())).toEqual({ status: "duplicate" });
    const listed = await vault.list();
    expect(listed.ok && listed.value.length).toBe(1);
    expect((await runtime.actionLog.read()).length).toBe(before);
    expect(await runtime.actionLog.read({ subject: subjectOf(id) })).toHaveLength(2);
  });

  it("finishes a retry after a vault failure without a second ingest", async () => {
    const storage = new FlakyStorage();
    storage.failures = 1;
    const id = stableId("msg-1", "att-1");
    const { runtime, vault, ingest, entries } = setup({ storage, documentIds: [id] });
    const first = await runtime.receiveInboundMessage(message());
    expect(first).toMatchObject({
      status: "retry-needed",
      documents: [{ status: "error", reason: "STORAGE_FAILURE", summary: "not-attempted", complete: false }],
    });
    expect(await entries(id)).toEqual(["document-stored:failure:STORAGE_FAILURE"]);
    expect(recordsOnDisk()).toHaveLength(1);
    const second = await runtime.receiveInboundMessage(message());
    expect(second).toMatchObject({ status: "processed", confirmations: [], documents: [{ status: "stored", summary: "made", complete: true }] });
    expect(ingest).toHaveBeenCalledTimes(1);
    const listed = await vault.list();
    expect(listed.ok && listed.value.length).toBe(1);
    expect(await entries(id)).toEqual([
      "document-stored:failure:STORAGE_FAILURE",
      "document-stored:success:inbox-attachment",
      "document-summarized:success:summary-made",
    ]);
    expect(recordsOnDisk()).toEqual([]);
  });

  it("replays after the vault stored but the success append failed", async () => {
    const id = stableId("msg-1", "att-1");
    const { runtime, vault, store, ingest } = setup({ documentIds: [id] });
    let failNext = true;
    const flaky = {
      read: runtime.actionLog.read,
      append: async (entry: Parameters<typeof runtime.actionLog.append>[0]) => {
        if (failNext && entry.action === "document-stored" && entry.outcome.status === "success") {
          failNext = false;
          return { ok: false, error: { kind: "full" } } as const;
        }
        return runtime.actionLog.append(entry);
      },
    };
    const flow = createReceivedDocuments({
      inbox: { ingestMessage: ingest },
      vault,
      actionLog: flaky,
      store: createFileReceivedDocumentStore({ path: receivedFile(), spillPath: spillFile() }),
      runExclusive: (_id, task) => task(),
      now,
    });
    expect(await flow.receiveInboundMessage(message())).toMatchObject({ status: "retry-needed", documents: [{ status: "stored", complete: false }] });
    expect(await flow.receiveInboundMessage(message())).toMatchObject({ status: "processed", documents: [{ status: "stored", summary: "made", complete: true }] });
    expect(store).toHaveBeenCalledTimes(2);
    const log = (await runtime.actionLog.read({ subject: subjectOf(id) })).map((e) => `${e.action}:${e.outcome.status}`);
    expect(log).toEqual(["document-stored:success", "document-summarized:success"]);
    expect(await flow.receiveInboundMessage(message())).toEqual({ status: "duplicate" });
    expect(ingest).toHaveBeenCalledTimes(2);
    expect(await runtime.actionLog.read({ subject: subjectOf(id) })).toHaveLength(2);
  });

  it("rejects an unsupported mime type without calling the vault", async () => {
    const id = stableId("msg-1", "att-1");
    const { runtime, store, entries } = setup();
    const result = await runtime.receiveInboundMessage(message("msg-1", [attachment("att-1", "x-bytes", "image/png")]));
    expect(result).toMatchObject({
      status: "processed",
      documents: [{ status: "rejected", reason: "UNSUPPORTED_CONTENT_TYPE", summary: "not-attempted", complete: true }],
    });
    expect(store).not.toHaveBeenCalled();
    expect(await entries(id)).toEqual(["document-stored:failure:UNSUPPORTED_CONTENT_TYPE"]);
    expect(recordsOnDisk()).toEqual([]);
  });

  it("rejects the same bytes in a second message as duplicate content", async () => {
    const { runtime, vault, entries } = setup();
    await runtime.receiveInboundMessage(message("msg-1"));
    const second = await runtime.receiveInboundMessage(message("msg-2"));
    expect(second).toMatchObject({ status: "processed", documents: [{ status: "rejected", reason: "DUPLICATE_CONTENT", complete: true }] });
    const listed = await vault.list();
    expect(listed.ok && listed.value.length).toBe(1);
    expect(await entries(stableId("msg-2", "att-1"))).toEqual(["document-stored:failure:DUPLICATE_CONTENT"]);
    expect(recordsOnDisk()).toEqual([]);
  });

  it("keeps the document and logs a failure when no summarizer exists", async () => {
    const id = stableId("msg-1", "att-1");
    const { runtime, vault, entries } = setup({ summarize: false });
    const result = await runtime.receiveInboundMessage(message());
    expect(result).toMatchObject({ status: "processed", documents: [{ status: "stored", summary: "failed", complete: true }] });
    expect((await vault.get(id)).ok).toBe(true);
    expect(await entries(id)).toEqual(["document-stored:success:inbox-attachment", "document-summarized:failure:SUMMARIZER_UNAVAILABLE"]);
  });

  it("extracts text from a PDF attachment", async () => {
    const id = stableId("msg-1", "att-1");
    const pdf = { id: "att-1", fileName: "report.pdf", mimeType: "application/pdf", bytes: syntheticPdf("Synthetic pdf report text") };
    const { runtime, vault } = setup();
    expect(await runtime.receiveInboundMessage(message("msg-1", [pdf]))).toMatchObject({ status: "processed", documents: [{ status: "stored" }] });
    const doc = await vault.get(id);
    expect(doc.ok && doc.value.extractedText).toContain("Synthetic pdf report text");
  });

  it("passes confirmations through without storing or logging them", async () => {
    const confirmation: AppointmentConfirmationReceivedEvent = {
      type: "appointment-confirmation-received",
      provenance: { providerMessageId: "msg-1", from: "a@example.test", to: "b@example.test", subject: "s", receivedAt: "2026-12-01T08:00:00+01:00" },
      confirmation: { reference: "ref-1", startsAt: "2026-12-02T09:00:00Z", endsAt: "2026-12-02T09:30:00Z" },
      requiresOwnerValidation: true,
    };
    const documentEvent: DocumentReceivedEvent = { type: "document-received", provenance: confirmation.provenance, document: attachment(), verification: "unverified" };
    const { vault } = setup();
    const ingestMessage = async (): Promise<IngestMessageResult> => ({ status: "processed", events: [confirmation, documentEvent] });
    const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox: { ingestMessage, sendDocument: noSend } });
    const result = await runtime.receiveInboundMessage(message());
    expect(result).toMatchObject({ status: "processed", confirmations: [confirmation] });
    const all = await runtime.actionLog.read();
    expect(all.every((e) => e.subject.kind === "document")).toBe(true);
    expect(all.map((e) => e.action)).toEqual(["document-stored", "document-summarized"]);
    const listed = await vault.list();
    expect(listed.ok && listed.value.length).toBe(1);
  });

  it("serializes two concurrent calls for the same message", async () => {
    const id = stableId("msg-1", "att-1");
    const { runtime, vault, ingest, entries } = setup({ documentIds: [id] });
    const results = await Promise.all([runtime.receiveInboundMessage(message()), runtime.receiveInboundMessage(message())]);
    expect(results.map((r) => r.status).sort()).toEqual(["duplicate", "processed"]);
    expect(ingest).toHaveBeenCalledTimes(2);
    const listed = await vault.list();
    expect(listed.ok && listed.value.length).toBe(1);
    expect(await entries(id)).toEqual(["document-stored:success:inbox-attachment", "document-summarized:success:summary-made"]);
  });

  it("returns inbox outcomes without touching the vault", async () => {
    const outcomes: IngestMessageResult[] = [
      { status: "failed", error: { code: "STORAGE_FAILURE", message: "x" } },
      { status: "failed", error: { code: "INVALID_MESSAGE", message: "x" } },
      { status: "unsupported", reason: "message-unsupported", provenance: { providerMessageId: "msg-1", from: "a@example.test", to: "b@example.test", subject: "s", receivedAt: "2026-12-01T08:00:00+01:00" } },
    ];
    const { vault, store } = setup();
    const results: unknown[] = [];
    for (const outcome of outcomes) {
      const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox: { ingestMessage: async () => outcome, sendDocument: noSend } });
      results.push(await runtime.receiveInboundMessage(message()));
    }
    const thrower = createJourneyRuntime({ dataDir: dir, now, vault, inbox: { ingestMessage: async () => { throw new Error("boom"); }, sendDocument: noSend } });
    results.push(await thrower.receiveInboundMessage(message()));
    expect(results).toEqual([
      { status: "error", reason: "inbox-failure" },
      { status: "error", reason: "invalid-message" },
      { status: "unsupported" },
      { status: "error", reason: "inbox-failure" },
    ]);
    expect(store).not.toHaveBeenCalled();
  });

  it("rejects a bad clock, an invalid message and missing dependencies", async () => {
    const { vault, ingest } = setup();
    const inbox: Pick<Inbox, "ingestMessage" | "sendDocument"> = { ingestMessage: ingest, sendDocument: noSend };
    const badClock = createJourneyRuntime({ dataDir: dir, now: () => new Date("nope"), vault, inbox });
    await expect(badClock.receiveInboundMessage(message())).rejects.toThrow("journey: invalid clock");
    expect(ingest).not.toHaveBeenCalled();
    expect(await badClock.actionLog.read()).toEqual([]);

    const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox });
    for (const bad of [null, "text", 42, [], {}, { providerMessageId: "" }, { providerMessageId: 7 }, { providerMessageId: "x".repeat(201) }]) {
      expect(await runtime.receiveInboundMessage(bad)).toEqual({ status: "error", reason: "invalid-message" });
    }
    expect(ingest).not.toHaveBeenCalled();

    expect(await createJourneyRuntime({ dataDir: dir, now, inbox }).receiveInboundMessage(message())).toEqual({ status: "error", reason: "dependency-unavailable" });
    expect(await createJourneyRuntime({ dataDir: dir, now, vault }).receiveInboundMessage(message())).toEqual({ status: "error", reason: "dependency-unavailable" });
    expect(ingest).not.toHaveBeenCalled();

    const create = (extra: Record<string, unknown>) => createJourneyRuntime({ dataDir: dir, now, ...extra });
    for (const bad of [{}, "vault", null, { store: () => 1, get: () => 1 }]) {
      expect(() => create({ inbox, vault: bad })).toThrow("journey: invalid options");
    }
    for (const bad of [{}, "inbox", null]) {
      expect(() => create({ vault, inbox: bad })).toThrow("journey: invalid options");
    }
  });

  it("returns store-full without ingesting at the cap", async () => {
    const { runtime, ingest } = setup();
    const store = createFileReceivedDocumentStore({ path: receivedFile(), spillPath: spillFile() });
    for (let i = 0; i < maxReceivedMessages; i += 1) {
      store.add({ providerMessageId: `held-${i}`, documents: [{ attachmentId: "a", fileName: "a.txt", mimeType: "text/plain", bytes: new Uint8Array([1]) }] });
    }
    expect(await runtime.receiveInboundMessage(message("msg-new"))).toEqual({ status: "error", reason: "store-full" });
    expect(ingest).not.toHaveBeenCalled();
  });

  it("returns store-failure when the store file is corrupt", async () => {
    const { runtime, ingest } = setup();
    const { writeFileSync } = await import("node:fs");
    writeFileSync(receivedFile(), "{not json");
    expect(await runtime.receiveInboundMessage(message())).toEqual({ status: "error", reason: "store-failure" });
    expect(ingest).not.toHaveBeenCalled();
  });

  it("hashes a long providerMessageId for the source and keeps the stable id shape", async () => {
    const long = "m".repeat(150);
    const id = stableId(long, "att-1");
    const { runtime, vault } = setup();
    await runtime.receiveInboundMessage(message(long));
    expect(id).toMatch(/^inbox-[0-9a-f]{40}$/);
    const doc = await vault.get(id);
    expect(doc.ok && doc.value.provenance).toEqual({ kind: "inbox-attachment", sourceId: `sha256-${sha(long)}` });
    expect(doc.ok && doc.value.provenance.sourceId).toMatch(/^sha256-[0-9a-f]{64}$/);
  });

  it("treats a full vault as retryable and keeps the record", async () => {
    const storage = new ScriptedStorage();
    storage.outcomes = ["capacity-exceeded"];
    const id = stableId("msg-1", "att-1");
    const { runtime, ingest } = setup({ storage, documentIds: [id] });
    expect(await runtime.receiveInboundMessage(message())).toMatchObject({
      status: "retry-needed",
      documents: [{ status: "error", reason: "CONTENT_TOO_LARGE", complete: false }],
    });
    expect(recordsOnDisk()).toHaveLength(1);
    expect(await runtime.receiveInboundMessage(message())).toMatchObject({ status: "processed" });
    expect(ingest).toHaveBeenCalledTimes(1);
  });

  it("shares one lock so two messages cannot both pass the store cap", async () => {
    const store = createFileReceivedDocumentStore({ path: receivedFile(), spillPath: spillFile() });
    for (let i = 0; i < maxReceivedMessages - 1; i += 1) {
      store.add({ providerMessageId: `held-${i}`, documents: [{ attachmentId: "a", fileName: "a.txt", mimeType: "text/plain", bytes: new Uint8Array([1]) }] });
    }
    const storage = new ScriptedStorage();
    storage.outcomes = ["throw"];
    const { vault } = setup({ storage });
    const realInbox = createInbox({
      classifier: { classify: async (m) => ({ type: "report", attachmentIds: m.attachments.map((a) => a.id) }) },
      storage: new InMemoryInboxStorage(),
      clock: { now: () => "2026-12-01T07:00:00.000Z" },
    });
    const ingest = vi.fn(async (m: unknown) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return realInbox.ingestMessage(m);
    });
    const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox: { ingestMessage: ingest, sendDocument: noSend } });
    const results = await Promise.all([
      runtime.receiveInboundMessage(message("msg-a", [attachment("att-1", `${bodyText} one`)])),
      runtime.receiveInboundMessage(message("msg-b", [attachment("att-1", `${bodyText} two`)])),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["error", "retry-needed"]);
    expect(results).toContainEqual({ status: "error", reason: "store-full" });
    expect(ingest).toHaveBeenCalledTimes(1);
  });

  it("does not repeat finished steps for a document when a sibling fails once", async () => {
    const storage = new ScriptedStorage();
    storage.outcomes = ["ok", "throw"];
    const idA = stableId("msg-1", "att-a");
    const idB = stableId("msg-1", "att-b");
    const { runtime, vault, entries } = setup({ storage, documentIds: [idA, idB] });
    const summarize = vi.spyOn(vault, "summarize");
    const two = message("msg-1", [attachment("att-a", `${bodyText} A`), attachment("att-b", `${bodyText} B`)]);
    expect(await runtime.receiveInboundMessage(two)).toMatchObject({ status: "retry-needed" });
    expect(await runtime.receiveInboundMessage(two)).toMatchObject({ status: "processed" });
    expect(await entries(idA)).toEqual(["document-stored:success:inbox-attachment", "document-summarized:success:summary-made"]);
    expect(summarize.mock.calls.filter(([id]) => id === idA)).toHaveLength(1);
  });

  describe("staging write failure", () => {
    function flow(options: { storage: InMemoryDocumentStorage; documentIds: string[] }) {
      const { runtime, vault, ingest, entries } = setup(options);
      const inner = createFileReceivedDocumentStore({ path: receivedFile(), spillPath: spillFile() });
      let addFailures = 1;
      const store: ReceivedDocumentStore = {
        ...inner,
        add: (record) => {
          if (addFailures > 0) {
            addFailures -= 1;
            throw new Error("synthetic staging failure");
          }
          return inner.add(record);
        },
      };
      const received = createReceivedDocuments({
        inbox: { ingestMessage: ingest },
        vault,
        actionLog: runtime.actionLog,
        store,
        runExclusive: (_id, task) => task(),
        now,
      });
      return { received, vault, ingest, entries };
    }

    it("keeps the attachments in memory when the vault also fails, and retries without ingesting", async () => {
      const storage = new ScriptedStorage();
      storage.outcomes = ["throw"];
      const id = stableId("msg-1", "att-1");
      const { received, vault, ingest, entries } = flow({ storage, documentIds: [id] });
      expect(await received.receiveInboundMessage(message())).toMatchObject({ status: "retry-needed" });
      expect(ingest).toHaveBeenCalledTimes(1);
      expect(await received.receiveInboundMessage(message())).toMatchObject({ status: "processed" });
      expect(ingest).toHaveBeenCalledTimes(1);
      const doc = await vault.get(id);
      expect(doc.ok).toBe(true);
      expect(await entries(id)).toEqual(["document-stored:failure:STORAGE_FAILURE", "document-stored:success:inbox-attachment", "document-summarized:success:summary-made"]);
      expect(recordsOnDisk()).toEqual([]);
    });

    it("processes in the same call when the vault is fine, then reports a duplicate", async () => {
      const id = stableId("msg-1", "att-1");
      const { received, vault, ingest, entries } = flow({ storage: new InMemoryDocumentStorage(), documentIds: [id] });
      expect(await received.receiveInboundMessage(message())).toMatchObject({ status: "processed" });
      const listed = await vault.list();
      expect(listed.ok && listed.value).toHaveLength(1);
      expect(await received.receiveInboundMessage(message())).toEqual({ status: "duplicate" });
      expect(ingest).toHaveBeenCalledTimes(2);
      expect(await entries(id)).toHaveLength(2);
    });
  });

  describe("memory-held messages", () => {
    function held(options: { storage: InMemoryDocumentStorage; documentIds?: string[]; getFails?: () => boolean }) {
      const { runtime, vault, ingest } = setup({ storage: options.storage, documentIds: options.documentIds ?? [] });
      const inner = createFileReceivedDocumentStore({ path: receivedFile(), spillPath: spillFile() });
      const store: ReceivedDocumentStore = {
        ...inner,
        add: () => {
          throw new Error("synthetic staging failure");
        },
        get: (id) => {
          if (options.getFails?.() === true) throw new Error("synthetic read failure");
          return inner.get(id);
        },
      };
      const received = createReceivedDocuments({
        inbox: { ingestMessage: ingest },
        vault,
        actionLog: runtime.actionLog,
        store,
        runExclusive: (_id, task) => task(),
        now,
      });
      return { received, ingest };
    }

    it("returns store-full without ingesting when memory-held messages fill the cap", async () => {
      const storage = new ScriptedStorage();
      storage.outcomes = Array.from({ length: maxReceivedMessages }, () => "throw");
      const { received, ingest } = held({ storage });
      for (let i = 0; i < maxReceivedMessages; i += 1) {
        const result = await received.receiveInboundMessage(message(`msg-${i}`, [attachment("att-1", `${bodyText} ${i}`)]));
        expect(result).toMatchObject({ status: "retry-needed" });
      }
      expect(ingest).toHaveBeenCalledTimes(maxReceivedMessages);
      expect(await received.receiveInboundMessage(message("msg-over", [attachment("att-1", `${bodyText} over`)]))).toEqual({
        status: "error",
        reason: "store-full",
      });
      expect(ingest).toHaveBeenCalledTimes(maxReceivedMessages);
    });

    it("uses the memory copy when the store read throws", async () => {
      const storage = new ScriptedStorage();
      storage.outcomes = ["throw"];
      const id = stableId("msg-1", "att-1");
      let failing = false;
      const { received, ingest } = held({ storage, documentIds: [id], getFails: () => failing });
      expect(await received.receiveInboundMessage(message())).toMatchObject({ status: "retry-needed" });
      failing = true;
      expect(await received.receiveInboundMessage(message())).toMatchObject({ status: "processed" });
      expect(ingest).toHaveBeenCalledTimes(1);
    });

    it("returns store-failure when the read throws and memory has no copy", async () => {
      const { received, ingest } = held({ storage: new InMemoryDocumentStorage(), getFails: () => true });
      expect(await received.receiveInboundMessage(message())).toEqual({ status: "error", reason: "store-failure" });
      expect(ingest).not.toHaveBeenCalled();
    });
  });

  it("rejects a clock that is not a Date, with no ingest", async () => {
    const { vault, ingest } = setup();
    const fake: Date = Object.assign(Object.create(null), { toISOString: () => "2026-12-01T07:10:00.000Z", getTime: () => 1 });
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => fake, vault, inbox: { ingestMessage: ingest, sendDocument: noSend } });
    await expect(runtime.receiveInboundMessage(message())).rejects.toThrow("journey: invalid clock");
    expect(ingest).not.toHaveBeenCalled();
  });

  it("hands the vault a copy of the ingested bytes", async () => {
    const { runtime, store, ingest } = setup();
    await runtime.receiveInboundMessage(message());
    const ingested = await ingest.mock.results[0]?.value;
    const event = ingested.events.find((e: { type: string }) => e.type === "document-received");
    const given = store.mock.calls[0]?.[0].content;
    expect(given).toEqual(event.document.bytes);
    expect(given).not.toBe(event.document.bytes);
  });

  it("recovers an attachment after a restart when the primary staging write fails", async () => {
    const id = stableId("msg-1", "att-1");
    const inboxStorage = new InMemoryInboxStorage();
    const storage = new FlakyStorage();
    storage.failures = 1;
    const classify = vi.fn(async (m: { attachments: readonly { id: string }[] }) => ({
      type: "report" as const,
      attachmentIds: m.attachments.map((a) => a.id),
    }));
    const boot = () => {
      const vault = createVault({
        storage,
        summarizer: new ScriptedSummarizer([
          { documentId: id, output: { assertions: [{ text: "The report has synthetic text.", evidence: ["Synthetic report text"] }] } },
        ]),
      });
      const inbox = createInbox({ classifier: { classify }, storage: inboxStorage, clock: { now: () => "2026-12-01T07:00:00.000Z" } });
      const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox: { ingestMessage: inbox.ingestMessage, sendDocument: noSend } });
      const failPrimary = (file: string, data: unknown) => {
        if (file === receivedFile()) throw new Error("synthetic write failure");
        writeJsonAtomic(file, data);
      };
      const received = createReceivedDocuments({
        inbox,
        vault,
        actionLog: runtime.actionLog,
        store: createFileReceivedDocumentStore({ path: receivedFile(), spillPath: spillFile(), writeJson: failPrimary }),
        runExclusive: (_key, task) => task(),
        now,
      });
      return { vault, runtime, received };
    };
    const first = boot();
    expect(await first.received.receiveInboundMessage(message())).toMatchObject({ status: "retry-needed" });
    expect(classify).toHaveBeenCalledTimes(1);
    expect(JSON.parse(readFileSync(spillFile(), "utf8"))).toHaveLength(1);

    const second = boot();
    const retried = await second.received.receiveInboundMessage(message());
    expect(retried).toMatchObject({ status: "processed", documents: [{ documentId: id, status: "stored", complete: true }] });
    expect(classify).toHaveBeenCalledTimes(1);
    const listed = await second.vault.list();
    expect(listed.ok && listed.value.map((d) => d.id)).toEqual([id]);
    const log = await second.runtime.actionLog.read({ subject: subjectOf(id) });
    expect(log.filter((e) => e.action === "document-stored" && e.outcome.status === "success")).toHaveLength(1);
    expect(JSON.parse(readFileSync(spillFile(), "utf8"))).toEqual([]);
  });
});
