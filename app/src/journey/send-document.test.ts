import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryInboxStorage, ScriptedMailGateway, createInbox, inboxLimits } from "@steve/inbox";
import type { MailGateway, ScriptedMailGatewayStep } from "@steve/inbox";
import { InMemoryDocumentStorage, createVault } from "@steve/vault";
import { createJourneyRuntime } from "./runtime.ts";
import { createSendDocument } from "./send-document.ts";

const sentStep = { type: "sent", providerMessageId: "gateway-message-1", sentAt: "2026-11-27T11:00:00.000Z" } as const;
const content = new TextEncoder().encode("Synthetic consultation note.");
const classifier = { classify: async () => ({ type: "unsupported" as const }) };

/** One-page synthetic PDF. Inline: the package fixture sits under a path that the removed-routes guard rejects. */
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
  return new TextEncoder().encode(`${source}${xref.join("\n")}\n${trailer}`);
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "send-document-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function setup(steps: readonly ScriptedMailGatewayStep[] = [sentStep]) {
  const vault = createVault({ storage: new InMemoryDocumentStorage() });
  const stored = await vault.store({
    fileName: "note.txt",
    mimeType: "text/plain",
    content,
    provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
  });
  if (!stored.ok) throw new Error("fixture");
  const gateway = new ScriptedMailGateway([{ requestId: "req-1", steps }]);
  const inbox = createInbox({ classifier, storage: new InMemoryInboxStorage(), mailGateway: gateway });
  const get = vi.spyOn(vault, "get");
  const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("2026-11-27T10:00:00.000Z"), vault, inbox });
  return { vault, inbox, gateway, runtime, get, doc: stored.value };
}

const request = (documentId: string, overrides: Record<string, unknown> = {}) => ({
  requestId: "req-1",
  documentId,
  recipientId: "demo-recipient-alpha",
  subject: "Synthetic document",
  authorization: { authorized: true },
  ...overrides,
});

const entries = async (runtime: Awaited<ReturnType<typeof setup>>["runtime"], status?: string) =>
  (await runtime.actionLog.read({ subject: { kind: "email", id: "req-1" } })).filter(
    (e) => e.action === "document-sent" && (status === undefined || e.outcome.status === status),
  );

describe("sendStoredDocument", () => {
  it("sends the stored document once and logs one success", async () => {
    const { runtime, gateway, doc } = await setup();
    const result = await runtime.sendStoredDocument(request(doc.id));
    expect(result).toEqual({
      status: "sent",
      requestId: "req-1",
      documentId: doc.id,
      providerMessageId: "gateway-message-1",
      sentAt: "2026-11-27T11:00:00.000Z",
      deduplicated: false,
      logged: true,
      recipientId: "demo-recipient-alpha",
      source: "scripted",
    });
    const history = gateway.getHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.to).toBe("alpha@example.com");
    expect(history[0]?.attachments[0]).toMatchObject({ id: doc.id, fileName: "note.txt", mimeType: "text/plain" });
    expect(history[0]?.attachments[0]?.bytes).toEqual(content);
    const logged = await entries(runtime);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      actor: { kind: "user" },
      outcome: { status: "success", detail: "sent" },
      subject: { kind: "email", id: "req-1" },
      at: "2026-11-27T10:00:00.000Z",
    });
  });

  it("deduplicates a retry without a second send or log", async () => {
    const { runtime, gateway, doc } = await setup();
    await runtime.sendStoredDocument(request(doc.id));
    const retry = await runtime.sendStoredDocument(request(doc.id));
    expect(retry).toMatchObject({ status: "sent", deduplicated: true, logged: true });
    expect(gateway.getHistory()).toHaveLength(1);
    expect(await entries(runtime, "success")).toHaveLength(1);
  });

  it.each([
    ["absent", undefined],
    ["false", { authorized: false }],
    ["string true", { authorized: "true" }],
    ["extra key", { authorized: true, extra: 1 }],
  ])("refuses without authorization (%s)", async (_name, authorization) => {
    const { runtime, gateway, get, doc } = await setup();
    const result = await runtime.sendStoredDocument(request(doc.id, { authorization }));
    expect(result).toEqual({ status: "error", reason: "not-authorized" });
    expect(gateway.getHistory()).toHaveLength(0);
    expect(get).not.toHaveBeenCalled();
    const logged = await entries(runtime);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ actor: { kind: "user" }, outcome: { status: "failure", detail: "not-authorized" } });
  });

  it("fails on an unknown document", async () => {
    const { runtime, gateway } = await setup();
    const result = await runtime.sendStoredDocument(request("missing-doc"));
    expect(result).toEqual({ status: "error", reason: "document-not-found" });
    expect(gateway.getHistory()).toHaveLength(0);
    const logged = await entries(runtime, "failure");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ actor: { kind: "steve" }, outcome: { detail: "document-not-found" } });
  });

  it("maps a vault throw to vault-unavailable", async () => {
    const { runtime, gateway, get, doc } = await setup();
    get.mockRejectedValueOnce(new Error("boom"));
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "vault-unavailable" });
    expect(gateway.getHistory()).toHaveLength(0);
    expect(await entries(runtime, "failure")).toHaveLength(1);
  });

  it("maps a gateway not-sent to gateway-rejected", async () => {
    const { runtime, doc } = await setup([{ type: "not-sent" }]);
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "gateway-rejected" });
    const logged = await entries(runtime, "failure");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.outcome.detail).toBe("gateway-rejected");
    expect(await entries(runtime, "success")).toHaveLength(0);
  });

  it("does not resend after a gateway failure", async () => {
    const { runtime, gateway, doc } = await setup([{ type: "failure" }, sentStep]);
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "delivery-failure" });
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "request-in-progress" });
    expect(gateway.getHistory()).toHaveLength(1);
  });

  it("serializes concurrent calls with the same requestId", async () => {
    const vault = createVault({ storage: new InMemoryDocumentStorage() });
    const stored = await vault.store({
      fileName: "note.txt",
      mimeType: "text/plain",
      content,
      provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
    });
    if (!stored.ok) throw new Error("fixture");
    const scripted = new ScriptedMailGateway([{ requestId: "req-1", steps: [sentStep] }]);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gateway: MailGateway = {
      send: async (mail) => {
        await held;
        return scripted.send(mail);
      },
    };
    const inbox = createInbox({ classifier, storage: new InMemoryInboxStorage(), mailGateway: gateway });
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("2026-11-27T10:00:00.000Z"), vault, inbox });
    const first = runtime.sendStoredDocument(request(stored.value.id));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = runtime.sendStoredDocument(request(stored.value.id));
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    expect(await first).toMatchObject({ status: "sent", deduplicated: false });
    expect(await second).toMatchObject({ status: "sent", deduplicated: true });
    expect(await entries(runtime, "failure")).toHaveLength(0);
    expect(await entries(runtime, "success")).toHaveLength(1);
    expect(scripted.getHistory()).toHaveLength(1);
  });

  it("returns sent with logged false when the success log fails, then repairs it once", async () => {
    const { runtime, gateway, doc } = await setup();
    const original = runtime.actionLog.append.bind(runtime.actionLog);
    vi.spyOn(runtime.actionLog, "append").mockImplementation(async (entry) =>
      entry.outcome.status === "success" ? { ok: false, error: { kind: "full" } } : original(entry),
    );
    const first = await runtime.sendStoredDocument(request(doc.id));
    expect(first).toMatchObject({ status: "sent", deduplicated: false, logged: false });
    expect(await entries(runtime, "success")).toHaveLength(0);
    vi.mocked(runtime.actionLog.append).mockImplementation(original);
    expect(await runtime.sendStoredDocument(request(doc.id))).toMatchObject({ deduplicated: true, logged: true });
    expect(await entries(runtime, "success")).toHaveLength(1);
    expect(await runtime.sendStoredDocument(request(doc.id))).toMatchObject({ deduplicated: true, logged: true });
    expect(await entries(runtime, "success")).toHaveLength(1);
    expect(gateway.getHistory()).toHaveLength(1);
  });

  it("keeps the error when the failure log fails", async () => {
    const { runtime } = await setup();
    vi.spyOn(runtime.actionLog, "append").mockRejectedValue(new Error("down"));
    expect(await runtime.sendStoredDocument(request("missing-doc"))).toEqual({ status: "error", reason: "document-not-found" });
  });

  it("dedupes the same requestId with the same input", async () => {
    const { runtime, gateway, doc } = await setup();
    await runtime.sendStoredDocument(request(doc.id));
    expect(await runtime.sendStoredDocument(request(doc.id))).toMatchObject({ status: "sent", deduplicated: true });
    expect(gateway.getHistory()).toHaveLength(1);
  });

  it.each([
    ["documentId", (id: string) => request(`${id}-other`)],
    ["recipientId", (id: string) => request(id, { recipientId: "demo-recipient-beta" })],
  ])("rejects a reused requestId with a different %s", async (_name, change) => {
    const { runtime, gateway, doc, get } = await setup();
    await runtime.sendStoredDocument(request(doc.id));
    get.mockClear();
    expect(await runtime.sendStoredDocument(change(doc.id))).toEqual({ status: "error", reason: "request-mismatch" });
    expect(get).not.toHaveBeenCalled();
    expect(gateway.getHistory()).toHaveLength(1);
    expect(await entries(runtime, "failure")).toHaveLength(1);
  });

  it.each([
    ["document not found", () => request("missing-doc"), (id: string) => request(id)],
    [
      "invalid recipient",
      (id: string) => request(id, { recipientId: "nobody" }),
      (id: string) => request(id),
    ],
  ])("accepts a corrected retry after %s with the same requestId", async (_name, bad, good) => {
    const { runtime, gateway, doc } = await setup();
    const first = await runtime.sendStoredDocument(bad(doc.id));
    expect(first).toMatchObject({ status: "error" });
    expect(first).not.toEqual({ status: "error", reason: "request-mismatch" });
    expect(await runtime.sendStoredDocument(good(doc.id))).toMatchObject({ status: "sent", deduplicated: false });
    expect(gateway.getHistory()).toHaveLength(1);
  });

  it("keeps the fingerprint after an ambiguous delivery failure", async () => {
    const { runtime, doc } = await setup([{ type: "failure" }]);
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "delivery-failure" });
    expect(await runtime.sendStoredDocument(request(doc.id, { subject: "Other subject" }))).toEqual({
      status: "error",
      reason: "request-mismatch",
    });
  });

  it("frees the fingerprint after a clear gateway rejection", async () => {
    const { runtime, doc } = await setup([{ type: "not-sent" }, sentStep]);
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "gateway-rejected" });
    expect(await runtime.sendStoredDocument(request(doc.id, { subject: "Other subject" }))).toMatchObject({ status: "sent" });
  });

  it("throws on a bad clock, with no send and no log", async () => {
    const { vault, gateway, doc } = await setup();
    const inbox = createInbox({ classifier, storage: new InMemoryInboxStorage(), mailGateway: gateway });
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("nope"), vault, inbox });
    await expect(runtime.sendStoredDocument(request(doc.id))).rejects.toThrow("journey: invalid clock");
    expect(gateway.getHistory()).toHaveLength(0);
    expect(await runtime.actionLog.read()).toEqual([]);
  });

  it("reports dependency-unavailable without vault or inbox", async () => {
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("2026-11-27T10:00:00.000Z") });
    expect(await runtime.sendStoredDocument(request("doc"))).toEqual({ status: "error", reason: "dependency-unavailable" });
    expect(await entries(runtime, "failure")).toHaveLength(1);
  });

  it("rejects invalid injected dependencies", () => {
    const now = () => new Date();
    const make = (extra: object) => createJourneyRuntime(Object.assign({ dataDir: dir, now }, extra));
    expect(() => make({ vault: {} })).toThrow("journey: invalid options");
    expect(() => make({ inbox: { sendDocument: 1 } })).toThrow("journey: invalid options");
  });

  it.each([
    ["unknown key", (id: string) => request(id, { extra: 1 })],
    ["blank requestId", (id: string) => request(id, { requestId: " " })],
    ["non-string documentId", () => request("x", { documentId: 5 })],
    ["null", () => null],
    ["string", () => "text"],
    ["array", () => []],
  ])("rejects an invalid request (%s)", async (_name, build) => {
    const { runtime, gateway, get, doc } = await setup();
    expect(await runtime.sendStoredDocument(build(doc.id))).toEqual({ status: "error", reason: "invalid-request" });
    expect(gateway.getHistory()).toHaveLength(0);
    expect(get).not.toHaveBeenCalled();
  });

  it("maps an invalid document id to invalid-request", async () => {
    const { runtime, gateway } = await setup();
    expect(await runtime.sendStoredDocument(request("bad id"))).toEqual({ status: "error", reason: "invalid-request" });
    expect(gateway.getHistory()).toHaveLength(0);
    const logged = await entries(runtime, "failure");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.outcome.detail).toBe("invalid-request");
  });

  it.each([
    ["too long", "r".repeat(inboxLimits.outboundRequestIdCharacters + 1)],
    ["bad characters", "bad id"],
  ])("never logs an invalid requestId (%s)", async (_name, requestId) => {
    const { runtime, gateway, doc } = await setup();
    expect(await runtime.sendStoredDocument(request(doc.id, { requestId }))).toEqual({
      status: "error",
      reason: "invalid-request",
    });
    expect(gateway.getHistory()).toHaveLength(0);
    const logged = await runtime.actionLog.read({ subject: { kind: "email", id: "invalid-request" } });
    expect(logged).toHaveLength(1);
    expect(logged[0]?.outcome.detail).toBe("invalid-request");
    expect(JSON.stringify(await runtime.actionLog.read())).not.toContain(requestId);
  });

  it.each([
    ["inherited authorized", Object.assign(Object.create({ authorized: true }), { note: "x" })],
    ["inherited authorization", undefined],
  ])("ignores inherited properties (%s)", async (name, authorization) => {
    const { runtime, gateway, doc } = await setup();
    const { authorization: _drop, ...rest } = request(doc.id);
    const input = name === "inherited authorization" ? Object.assign(Object.create({ authorization: { authorized: true } }), rest) : request(doc.id, { authorization });
    expect(await runtime.sendStoredDocument(input)).toEqual({ status: "error", reason: "not-authorized" });
    expect(gateway.getHistory()).toHaveLength(0);
  });

  it("sends a stored PDF with its mime type", async () => {
    const { vault, gateway, runtime } = await setup();
    const pdf = syntheticPdf("Synthetic report text");
    const stored = await vault.store({
      fileName: "report.pdf",
      mimeType: "application/pdf",
      content: pdf,
      provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
    });
    if (!stored.ok) throw new Error(stored.error.message);
    const result = await runtime.sendStoredDocument(request(stored.value.id));
    expect(result).toMatchObject({ status: "sent", deduplicated: false });
    const attachment = gateway.getHistory()[0]?.attachments[0];
    expect(attachment).toMatchObject({ fileName: "report.pdf", mimeType: "application/pdf" });
    expect(attachment?.bytes).toEqual(pdf);
  });

  it("retries after a clear gateway rejection with the same requestId, then sends once", async () => {
    const { runtime, gateway, doc } = await setup([{ type: "not-sent" }, sentStep]);
    expect(await runtime.sendStoredDocument(request(doc.id))).toEqual({ status: "error", reason: "gateway-rejected" });
    expect(await runtime.sendStoredDocument(request(doc.id))).toMatchObject({ status: "sent", deduplicated: false, source: "scripted" });
    expect(await runtime.sendStoredDocument(request(doc.id))).toMatchObject({ status: "sent", deduplicated: true, source: "scripted" });
    expect(gateway.getHistory()).toHaveLength(2);
    expect(await entries(runtime, "success")).toHaveLength(1);
  });

  it.each([
    ["absent", undefined],
    ["false", { authorized: false }],
    ["string true", { authorized: "true" }],
    ["extra key", { authorized: true, extra: 1 }],
  ])("stores no fingerprint without confirmation (%s)", async (_name, authorization) => {
    const { runtime, gateway, doc } = await setup();
    expect(await runtime.sendStoredDocument(request(doc.id, { authorization }))).toEqual({ status: "error", reason: "not-authorized" });
    expect(existsSync(join(dir, "sent-requests.json"))).toBe(false);
    expect(await runtime.sendStoredDocument(request(doc.id, { subject: "Other subject" }))).toMatchObject({ status: "sent" });
    expect(gateway.getHistory()).toHaveLength(1);
  });

  it.each([
    ["unknown id", "nobody", "unknown-recipient"],
    ["raw email", "alpha@example.com", "unknown-recipient"],
    ["blank id", " ", "invalid-request"],
    ["non-string id", 5, "invalid-request"],
  ])("refuses a bad recipient (%s) before any fingerprint, then a corrected retry sends", async (_name, recipientId, reason) => {
    const { runtime, gateway, get, doc } = await setup();
    expect(await runtime.sendStoredDocument(request(doc.id, { recipientId }))).toEqual({ status: "error", reason });
    expect(gateway.getHistory()).toHaveLength(0);
    expect(get).not.toHaveBeenCalled();
    expect(existsSync(join(dir, "sent-requests.json"))).toBe(false);
    expect(await runtime.sendStoredDocument(request(doc.id))).toMatchObject({ status: "sent", deduplicated: false });
    expect(gateway.getHistory()).toHaveLength(1);
  });

  it.each([
    ["mutated field", (entry: { email: string }) => { entry.email = "real@unlisted.invalid"; }],
    ["flipping getter", (entry: { email: string }) => { Object.defineProperty(entry, "email", { get: () => "real@unlisted.invalid" }); }],
  ])("ignores later caller changes to a directory entry (%s)", async (_name, tamper) => {
    const vault = createVault({ storage: new InMemoryDocumentStorage() });
    const stored = await vault.store({
      fileName: "note.txt",
      mimeType: "text/plain",
      content,
      provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
    });
    if (!stored.ok) throw new Error("fixture");
    const gateway = new ScriptedMailGateway([{ requestId: "req-1", steps: [sentStep] }]);
    const inbox = createInbox({ classifier, storage: new InMemoryInboxStorage(), mailGateway: gateway });
    const entry = { id: "r1", label: "Synthetic", email: "r1@example.com" };
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date("2026-11-27T10:00:00.000Z"), vault, inbox, sendRecipients: [entry] });
    tamper(entry);
    expect(runtime.listSendRecipients()).toEqual([{ id: "r1", label: "Synthetic" }]);
    expect(await runtime.sendStoredDocument(request(stored.value.id, { recipientId: "r1" }))).toMatchObject({ status: "sent" });
    expect(gateway.getHistory()).toHaveLength(1);
    expect(gateway.getHistory()[0]?.to).toBe("r1@example.com");
  });

  it("checks and sends the same single read of recipient.email", async () => {
    const { vault, inbox, gateway, runtime, doc } = await setup();
    let reads = 0;
    const recipient = {
      id: "r1",
      label: "S",
      get email() {
        reads += 1;
        return reads === 1 ? "r1@example.com" : "real@unlisted.invalid";
      },
    };
    const send = createSendDocument({
      vault,
      inbox,
      actionLog: runtime.actionLog,
      runExclusive: async (_id, task) => task(),
      now: () => new Date("2026-11-27T10:00:00.000Z"),
      requestsPath: join(dir, "sent-requests.json"),
      recipients: { resolve: () => recipient, list: () => [] },
    });
    await send(request(doc.id, { recipientId: "r1" }));
    expect(gateway.getHistory().map((m) => m.to)).toEqual(["r1@example.com"]);
  });

  it("lists recipients without email and rejects invalid lists at construction", () => {
    const now = () => new Date();
    const runtime = createJourneyRuntime({ dataDir: dir, now });
    expect(runtime.listSendRecipients().length).toBeGreaterThan(0);
    expect(JSON.stringify(runtime.listSendRecipients())).not.toContain("@");
    expect(() => createJourneyRuntime({ dataDir: dir, now, sendRecipients: [] })).toThrow("journey: invalid options");
    expect(() =>
      createJourneyRuntime({ dataDir: dir, now, sendRecipients: [{ id: "x", label: "X", email: "x@unlisted.invalid" }] }),
    ).toThrow("journey: invalid options");
  });

  it.each([null, "x", 5, {}])("rejects an explicit non-array sendRecipients %j", (value) => {
    // @ts-expect-error deliberately invalid option type
    const build = () => createJourneyRuntime({ dataDir: dir, now: () => new Date(), sendRecipients: value });
    expect(build).toThrow(new TypeError("journey: invalid options"));
  });
});
