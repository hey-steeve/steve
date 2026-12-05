import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppointmentLocation } from "@steve/agenda";
import { ScriptedPracticeCaller } from "@steve/booking";
import { InMemoryInboxStorage, ScriptedInboundMessageClassifier, ScriptedMailGateway, createInbox } from "@steve/inbox";
import type { AppointmentConfirmationReceivedEvent } from "@steve/inbox";
import type { Observation } from "@steve/shared";
import { InMemoryDocumentStorage, ScriptedSummarizer, createVault } from "@steve/vault";
import { createJourneyRuntime } from "./runtime.ts";
import type { JourneyRuntime } from "./runtime.ts";

// Lot 2 end-to-end journey on a simulated clock. Synthetic data only. No network, no live model, no DB.
//
// In memory in this test: the vault core (documents, summaries) and the inbox core (dedup, scripted
// classifier, scripted mail gateway). On disk, in a temp dir: the journey files pending-confirmations.json,
// appointments.json, notifications.json, action-log.jsonl, received-documents.json, sent-requests.json.
// A "restart" builds a new runtime on the same data dir. It gets a new in-memory vault and inbox, so only the
// disk files carry over.

const encoder = new TextEncoder();
const reportText = "Synthetic consultation report for the vault.";

/**
 * One-page synthetic PDF, inline. The vault package PDF fixture cannot be imported by relative path:
 * the removed-routes guard (app/src/removed-routes.test.ts) rejects that path in app source.
 */
function syntheticPdf(text: string): Uint8Array {
  const commands = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
    `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`,
  ];
  let source = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = source.length;
    source += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = ["xref", "0 6", "0000000000 65535 f ", ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `)];
  const trailer = `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${source.length}\n%%EOF\n`;
  return encoder.encode(`${source}${xref.join("\n")}\n${trailer}`);
}

const location: AppointmentLocation = { kind: "physical", address: "1 Synthetic Street, Paris" };
const bookingRequest = {
  requestId: "req-1",
  requestedWindow: { startsAt: "2026-12-01T09:00:00+01:00", endsAt: "2026-12-01T12:00:00+01:00" },
};
// 10:00+01:00 is 09:00Z. The calendar entry runs 09:00Z to 09:30Z with reference conf-1.
const slot = { startsAt: "2026-12-01T10:00:00+01:00", endsAt: "2026-12-01T10:30:00+01:00" };
const flagged: Observation = {
  id: "obs-1",
  code: "synthetic-code",
  value: 9,
  unit: "u",
  referenceRange: { low: 2, high: 5 },
  flag: "H",
  effectiveAt: "2026-11-30T08:00:00.000Z",
};
const APPOINTMENT_ID = "booking-req-1";
const PRACTITIONER = "Dr Synthetic One";
const sameTime = { startsAt: "2026-12-01T09:00:00Z", endsAt: "2026-12-01T09:30:00Z" };
const laterTime = { startsAt: "2026-12-01T14:00:00Z", endsAt: "2026-12-01T14:30:00Z" };

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const DOCUMENT_ID = `inbox-${sha("msg-report\natt-1").slice(0, 40)}`;

const emailStep = (times: { startsAt: string; endsAt: string }) => ({
  type: "appointment-confirmation" as const,
  reference: "conf-1",
  ...times,
  practitionerName: PRACTITIONER,
});

function inboundMessage(id: string, attachments: readonly Record<string, unknown>[] = []) {
  return {
    providerMessageId: id,
    from: "practice@example.test",
    to: "user@steve.example.test",
    subject: "Synthetic message",
    attachments,
    receivedAt: "2026-12-01T08:00:00+01:00",
  };
}

const pdfAttachment = {
  id: "att-1",
  fileName: "report.pdf",
  mimeType: "application/pdf",
  bytes: syntheticPdf(reportText),
};

let dir: string;
let time: Date;
const now = () => new Date(time);
const at = (iso: string) => {
  time = new Date(iso);
  return iso;
};

/** New in-memory vault and inbox on every call. The journey files come from `dir`. */
function build() {
  const vault = createVault({
    storage: new InMemoryDocumentStorage(),
    now,
    summarizer: new ScriptedSummarizer([
      {
        documentId: DOCUMENT_ID,
        output: { assertions: [{ text: "The report is a consultation report.", evidence: ["Synthetic consultation report"] }] },
      },
    ]),
  });
  const gateway = new ScriptedMailGateway([
    { requestId: "send-1", steps: [{ type: "sent", providerMessageId: "gateway-1", sentAt: "2026-12-01T07:30:00.000Z" }] },
  ]);
  const classifier = new ScriptedInboundMessageClassifier([
    { providerMessageId: "msg-report", steps: [{ type: "report", attachmentIds: ["att-1"] }] },
    { providerMessageId: "msg-conf-1", steps: [emailStep(sameTime)] },
    { providerMessageId: "msg-conf-2", steps: [emailStep(sameTime)] },
    { providerMessageId: "msg-conf-late", steps: [emailStep(laterTime)] },
    { providerMessageId: "msg-conf-cutoff", steps: [emailStep(sameTime)] },
  ]);
  const inbox = createInbox({
    classifier,
    storage: new InMemoryInboxStorage(),
    mailGateway: gateway,
    clock: { now: () => now().toISOString() },
  });
  const runtime = createJourneyRuntime({ dataDir: dir, now, vault, inbox });
  return { runtime, vault, gateway };
}

type Env = ReturnType<typeof build>;

const sendInput = {
  requestId: "send-1",
  documentId: DOCUMENT_ID,
  practitionerEmail: "practice@example.test",
  subject: "Synthetic document",
  authorization: { authorized: true },
};

async function log(runtime: JourneyRuntime) {
  const entries = await runtime.actionLog.read();
  return {
    entries,
    shape: entries.map((e) => `${e.action}:${e.outcome.status}`),
    seqs: entries.map((e) => e.seq),
    ats: entries.map((e) => e.at),
  };
}

const calendarIds = (runtime: JourneyRuntime) => {
  const listed = runtime.agenda.list();
  return listed.status === "success" ? listed.value.map((a) => a.id) : [];
};
const pendingOnDisk = (): { id: string; status: string; pendingReason?: string }[] =>
  JSON.parse(readFileSync(join(dir, "pending-confirmations.json"), "utf8"));

async function notificationIds(runtime: JourneyRuntime) {
  const listed = await runtime.notifications.list();
  if (!listed.ok) throw new Error("notification list failed");
  return listed.value.map((n) => n.id);
}

/** Lot 1 path: creates the calendar entry that the email confirmations link to. */
async function book(runtime: JourneyRuntime) {
  await runtime.propose(flagged);
  const caller = new ScriptedPracticeCaller([{ practitionerId: "p1", steps: [{ kind: "confirmed", confirmationId: "conf-1", slot }] }]);
  const candidates = [{ practitionerId: "p1", displayName: PRACTITIONER }];
  const accepted = await runtime.acceptProposal({ proposalId: "proposal-obs-1", request: bookingRequest, candidates, caller, location });
  expect(accepted.kind === "accepted" && accepted.calendar).toBe("registered");
}

/** Receives a confirmation email. The event goes from the inbound result to the journey (test glue). */
async function receiveConfirmation(runtime: JourneyRuntime, messageId: string) {
  const inbound = await runtime.receiveInboundMessage(inboundMessage(messageId));
  if (inbound.status !== "processed") throw new Error(`inbound ${messageId}: ${inbound.status}`);
  const event: AppointmentConfirmationReceivedEvent | undefined = inbound.confirmations[0];
  if (event === undefined) throw new Error("no confirmation event");
  return { event, result: await runtime.receiveEmailConfirmation(event) };
}

const EXPECTED_SHAPE_A = ["document-stored:success", "document-summarized:success"];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lot2-journey-e2e-"));
  at("2026-12-01T07:00:00.000Z");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("lot 2 journey", () => {
  async function pathA({ runtime, vault }: Env) {
    const result = await runtime.receiveInboundMessage(inboundMessage("msg-report", [pdfAttachment]));
    expect(result).toEqual({
      status: "processed",
      providerMessageId: "msg-report",
      documents: [{ attachmentId: "att-1", documentId: DOCUMENT_ID, status: "stored", summary: "made", complete: true }],
      confirmations: [],
    });
    return vault;
  }

  it("path A: an emailed PDF is stored, summarized with verbatim evidence and logged", async () => {
    const env = build();
    at("2026-12-01T07:05:00.000Z");
    const vault = await pathA(env);

    const listed = await vault.list();
    expect(listed.ok && listed.value.map((d) => d.id)).toEqual([DOCUMENT_ID]);
    const doc = await vault.get(DOCUMENT_ID);
    if (!doc.ok) throw new Error("document missing");
    expect(doc.value.provenance).toEqual({ kind: "inbox-attachment", sourceId: "msg-report" });
    expect(doc.value.extractedText).toContain(reportText);
    expect(doc.value.storedAt).toBe("2026-12-01T07:05:00.000Z");

    const summary = await vault.summarize(DOCUMENT_ID);
    if (!summary.ok) throw new Error("summary missing");
    expect(summary.value.assertions).toHaveLength(1);
    for (const assertion of summary.value.assertions) {
      expect(assertion.evidence.length).toBeGreaterThan(0);
      for (const quote of assertion.evidence) expect(doc.value.extractedText).toContain(quote);
    }

    const entries = await env.runtime.actionLog.read({ subject: { kind: "document", id: DOCUMENT_ID } });
    expect(entries.map((e) => `${e.action}:${e.outcome.status}`)).toEqual(EXPECTED_SHAPE_A);
    expect(entries.map((e) => e.seq)).toEqual([1, 2]);
    expect(entries.map((e) => e.at)).toEqual(["2026-12-01T07:05:00.000Z", "2026-12-01T07:05:00.000Z"]);
  });

  it("path B: the stored document is sent once to the practice, a retry is deduplicated", async () => {
    const env = build();
    await pathA(env);
    const before = (await log(env.runtime)).seqs.length;

    at("2026-12-01T07:30:00.000Z");
    const sent = await env.runtime.sendStoredDocument(sendInput);
    expect(sent).toMatchObject({ status: "sent", requestId: "send-1", documentId: DOCUMENT_ID, deduplicated: false, logged: true });
    expect(env.gateway.getHistory()).toHaveLength(1);
    const afterSend = await log(env.runtime);
    expect(afterSend.seqs).toHaveLength(before + 1);
    const sendEntry = afterSend.entries[before];
    expect(sendEntry).toMatchObject({
      action: "document-sent",
      outcome: { status: "success", detail: "sent" },
      subject: { kind: "email", id: "send-1" },
      at: "2026-12-01T07:30:00.000Z",
    });

    at("2026-12-01T07:31:00.000Z");
    const retry = await env.runtime.sendStoredDocument(sendInput);
    expect(retry).toMatchObject({ status: "sent", deduplicated: true });
    expect(env.gateway.getHistory()).toHaveLength(1);
    expect((await log(env.runtime)).seqs).toHaveLength(before + 1);
  });

  it("path C: a confirmation email stays pending until validated, then links to the existing entry", async () => {
    const { runtime } = build();
    at("2026-12-01T07:00:00.000Z");
    await book(runtime);
    expect(calendarIds(runtime)).toEqual([APPOINTMENT_ID]);
    const notificationsBefore = await notificationIds(runtime);
    const bookingSeqs = (await log(runtime)).seqs;

    at("2026-12-01T07:20:00.000Z");
    const { event, result } = await receiveConfirmation(runtime, "msg-conf-1");
    expect(result.status).toBe("pending");
    expect(pendingOnDisk()).toMatchObject([{ id: "msg-conf-1", status: "pending" }]);
    expect(calendarIds(runtime)).toEqual([APPOINTMENT_ID]);
    expect(await notificationIds(runtime)).toEqual(notificationsBefore);

    at("2026-12-01T07:30:00.000Z");
    const validated = await runtime.validateEmailConfirmation("msg-conf-1");
    expect(validated).toMatchObject({ status: "validated", appointmentId: APPOINTMENT_ID, calendar: "existing" });
    // Booking already planned the reminder and the done question. Validation adds none, so no duplicates.
    expect(validated.status === "validated" && validated.notifications).toEqual([]);
    expect(await notificationIds(runtime)).toEqual(notificationsBefore);
    expect(pendingOnDisk()).toMatchObject([{ id: "msg-conf-1", status: "validated", appointmentId: APPOINTMENT_ID }]);
    expect(calendarIds(runtime)).toEqual([APPOINTMENT_ID]);

    const full = await log(runtime);
    expect(full.shape.slice(bookingSeqs.length)).toEqual(["email-confirmation-received:success", "email-confirmation-validated:success"]);
    expect(full.ats.slice(bookingSeqs.length)).toEqual(["2026-12-01T07:20:00.000Z", "2026-12-01T07:30:00.000Z"]);
    expect(full.seqs).toEqual(full.seqs.map((_, i) => i + 1));

    // Replay: the same event, and the same inbound message. No new log entry.
    at("2026-12-01T07:40:00.000Z");
    expect(await runtime.receiveEmailConfirmation(event)).toEqual({ status: "duplicate" });
    expect(await runtime.receiveInboundMessage(inboundMessage("msg-conf-1"))).toEqual({ status: "duplicate" });
    expect((await log(runtime)).seqs).toEqual(full.seqs);

    // A second email with the same reference: still one calendar entry.
    at("2026-12-01T07:50:00.000Z");
    const second = await receiveConfirmation(runtime, "msg-conf-2");
    expect(second.result.status).toBe("pending");
    const linked = await runtime.validateEmailConfirmation("msg-conf-2");
    expect(linked).toMatchObject({ status: "validated", appointmentId: APPOINTMENT_ID, calendar: "existing" });
    expect(calendarIds(runtime)).toEqual([APPOINTMENT_ID]);
    expect(await notificationIds(runtime)).toEqual(notificationsBefore);
  });

  it("path C: validation past the 60-minute cutoff succeeds when the reminders exist", async () => {
    const { runtime } = build();
    await book(runtime);
    const notificationsBefore = await notificationIds(runtime);

    at("2026-12-01T07:20:00.000Z");
    await receiveConfirmation(runtime, "msg-conf-cutoff");
    at("2026-12-01T08:30:00.000Z");
    const validated = await runtime.validateEmailConfirmation("msg-conf-cutoff");
    expect(validated).toMatchObject({ status: "validated", appointmentId: APPOINTMENT_ID, calendar: "existing" });
    expect(validated.status === "validated" && validated.notifications.map((n) => n.id)).toEqual(notificationsBefore);
    expect(pendingOnDisk()).toMatchObject([{ id: "msg-conf-cutoff", status: "validated", appointmentId: APPOINTMENT_ID }]);
  });

  it("path C: a clock crossing the cutoff during the request validates only with existing reminders", async () => {
    const { runtime } = build();
    await book(runtime);
    const notificationsBefore = await notificationIds(runtime);
    at("2026-12-01T07:20:00.000Z");
    await receiveConfirmation(runtime, "msg-conf-cutoff");

    const original = runtime.notifications.planForAppointment.bind(runtime.notifications);
    const plan = vi.spyOn(runtime.notifications, "planForAppointment").mockImplementation((...args) => {
      at("2026-12-01T08:30:00.000Z");
      return original(...args);
    });
    at("2026-12-01T07:25:00.000Z");
    const validated = await runtime.validateEmailConfirmation("msg-conf-cutoff");
    expect(validated).toMatchObject({ status: "validated", appointmentId: APPOINTMENT_ID });
    expect(validated.status === "validated" && validated.notifications.map((n) => n.id)).toEqual(notificationsBefore);
    expect((await log(runtime)).shape.filter((s) => s === "email-confirmation-validated:success")).toHaveLength(1);
    expect(pendingOnDisk()).toMatchObject([{ id: "msg-conf-cutoff", status: "validated", appointmentId: APPOINTMENT_ID }]);
    plan.mockRestore();
  });

  it("path C: a clock crossing the cutoff during the request without reminders stays pending, no validated log", async () => {
    const { runtime } = build();
    await book(runtime);
    at("2026-12-01T07:20:00.000Z");
    await receiveConfirmation(runtime, "msg-conf-cutoff");
    rmSync(join(dir, "notifications.json"), { force: true });

    const original = runtime.notifications.planForAppointment.bind(runtime.notifications);
    vi.spyOn(runtime.notifications, "planForAppointment").mockImplementation((...args) => {
      at("2026-12-01T08:30:00.000Z");
      return original(...args);
    });
    at("2026-12-01T07:25:00.000Z");
    expect(await runtime.validateEmailConfirmation("msg-conf-cutoff")).toEqual({ status: "error", reason: "INVALID_REMINDER_TIME" });
    const { shape } = await log(runtime);
    expect(shape.at(-1)).toBe("email-confirmation-received:success");
    expect(shape).not.toContain("email-confirmation-validated:success");
    expect(pendingOnDisk()).toMatchObject([{ id: "msg-conf-cutoff", status: "pending" }]);
    expect(await notificationIds(runtime)).toEqual([]);
  });

  it("path C: the same reference at another time stays pending with time-mismatch, no calendar change", async () => {
    const { runtime } = build();
    await book(runtime);
    const entryBefore = runtime.agenda.get(APPOINTMENT_ID);

    at("2026-12-01T07:20:00.000Z");
    const { result } = await receiveConfirmation(runtime, "msg-conf-late");
    expect(result.status).toBe("pending");
    at("2026-12-01T07:30:00.000Z");
    expect(await runtime.validateEmailConfirmation("msg-conf-late")).toEqual({ status: "pending", reason: "time-mismatch" });
    expect(pendingOnDisk()).toMatchObject([{ id: "msg-conf-late", status: "pending", pendingReason: "time-mismatch" }]);
    expect(calendarIds(runtime)).toEqual([APPOINTMENT_ID]);
    expect(runtime.agenda.get(APPOINTMENT_ID)).toEqual(entryBefore);
    expect((await log(runtime)).shape).not.toContain("email-confirmation-validated:success");
  });

  it("survives a restart: pending confirmation, calendar entry and full action log stay, same seqs", async () => {
    const first = build();
    await book(first.runtime);
    at("2026-12-01T07:05:00.000Z");
    await pathA(first);
    at("2026-12-01T07:30:00.000Z");
    expect((await first.runtime.sendStoredDocument(sendInput)).status).toBe("sent");
    at("2026-12-01T07:35:00.000Z");
    await receiveConfirmation(first.runtime, "msg-conf-1");
    at("2026-12-01T07:40:00.000Z");
    expect((await first.runtime.validateEmailConfirmation("msg-conf-1")).status).toBe("validated");
    at("2026-12-01T07:45:00.000Z");
    await receiveConfirmation(first.runtime, "msg-conf-late");
    at("2026-12-01T07:50:00.000Z");
    expect(await first.runtime.validateEmailConfirmation("msg-conf-late")).toEqual({ status: "pending", reason: "time-mismatch" });
    const before = await log(first.runtime);
    const notificationsBefore = await notificationIds(first.runtime);
    expect(before.shape).toEqual([
      "proposal:success",
      "proposal:success",
      "call:success",
      "booking:success",
      ...EXPECTED_SHAPE_A,
      "document-sent:success",
      "email-confirmation-received:success",
      "email-confirmation-validated:success",
      "email-confirmation-received:success",
    ]);
    expect(before.ats).toEqual([...before.ats].sort());

    // New runtime on the same data dir. The vault and the inbox are new and empty.
    const restarted = build();
    const after = await log(restarted.runtime);
    expect(after.seqs).toEqual(before.seqs);
    expect(after.ats).toEqual(before.ats);
    expect(after.shape).toEqual(before.shape);
    expect(calendarIds(restarted.runtime)).toEqual([APPOINTMENT_ID]);
    expect(await notificationIds(restarted.runtime)).toEqual(notificationsBefore);
    expect(pendingOnDisk().map((r) => [r.id, r.status])).toEqual([
      ["msg-conf-1", "validated"],
      ["msg-conf-late", "pending"],
    ]);
    expect(await restarted.runtime.validateEmailConfirmation("msg-conf-late")).toEqual({ status: "pending", reason: "time-mismatch" });
    expect(await restarted.runtime.validateEmailConfirmation("msg-conf-1")).toEqual({ status: "already-validated", appointmentId: APPOINTMENT_ID });
    expect(restarted.runtime.agenda.get(APPOINTMENT_ID)).toEqual(first.runtime.agenda.get(APPOINTMENT_ID));
  });
});
