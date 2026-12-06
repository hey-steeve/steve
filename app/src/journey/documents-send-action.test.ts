import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryInboxStorage, ScriptedMailGateway, createInbox } from "@steve/inbox";
import { InMemoryDocumentStorage, createVault } from "@steve/vault";
import { createDemoClock } from "../server/demo/demo-clock.ts";
import { createDemoRuntime, type DemoRuntime } from "../server/demo/demo-runtime.ts";

const holder = vi.hoisted((): { demo: unknown } => ({ demo: undefined }));
vi.mock("../server/demo/demo-runtime.ts", async (original) => ({
  ...(await original<typeof import("../server/demo/demo-runtime.ts")>()),
  getDemoRuntime: () => holder.demo,
}));

import { sendDocumentAction } from "../app/documents/[id]/actions.ts";

let dir: string;
let demo: DemoRuntime;
let documentId: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "documents-send-"));
  const vault = createVault({ storage: new InMemoryDocumentStorage() });
  const stored = await vault.store({
    fileName: "note.txt", mimeType: "text/plain", content: new TextEncoder().encode("Synthetic note."),
    provenance: { kind: "inbox-attachment", sourceId: "msg-1" },
  });
  if (!stored.ok) throw new Error("fixture");
  documentId = stored.value.id;
  const step = { type: "sent", providerMessageId: "m1", sentAt: "2026-12-01T10:00:00.000Z" } as const;
  const gateway = new ScriptedMailGateway([{ requestId: "req-1", steps: [step] }, { requestId: "req-2", steps: [step] }]);
  const inbox = createInbox({ classifier: { classify: async () => ({ type: "unsupported" as const }) }, storage: new InMemoryInboxStorage(), mailGateway: gateway });
  demo = createDemoRuntime({ dataDir: dir, clock: createDemoClock({ start: new Date("2026-12-01T10:00:00.000Z") }), vault, inbox });
  holder.demo = demo;
});
afterEach(async () => {
  await demo.close();
  rmSync(dir, { recursive: true, force: true });
});

const input = (over: Record<string, unknown> = {}) => ({ requestId: "req-1", documentId, recipientId: "demo-recipient-alpha", confirmed: true, ...over });

describe("sendDocumentAction", () => {
  it.each([
    ["null", null], ["string", "x"], ["array", []], ["missing confirmed", { requestId: "r", documentId: "d", recipientId: "x" }],
    ["confirmed false", input({ confirmed: false })], ["confirmed string", input({ confirmed: "true" })],
    ["extra address", input({ email: "a@example.com" })], ["extra subject", input({ subject: "s" })],
    ["empty id", input({ requestId: "" })], ["number id", input({ recipientId: 1 })], ["long id", input({ documentId: "x".repeat(129) })],
  ])("refuses %s without sending", async (_name, value) => {
    const mutate = vi.spyOn(demo, "mutate");
    expect(await sendDocumentAction(value)).toEqual({ status: "terminal" });
    expect(mutate).not.toHaveBeenCalled();
  });

  it("refuses every non-true confirmed value, with the other three keys present, and never sends", async () => {
    const send = vi.spyOn(demo, "mutate");
    for (const confirmed of [false, "true", 1, undefined, null, 0]) {
      expect(await sendDocumentAction(input({ confirmed }))).toEqual({ status: "terminal" });
    }
    const { confirmed: _omitted, ...three } = input();
    expect(Object.keys(three)).toHaveLength(3);
    expect(await sendDocumentAction({ ...three, other: true })).toEqual({ status: "terminal" });
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses the four valid keys plus one extra key and never sends", async () => {
    const send = vi.spyOn(demo, "mutate");
    for (const extra of ["subject", "address", "email"]) {
      expect(await sendDocumentAction(input({ [extra]: "x" }))).toEqual({ status: "terminal" });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("returns retryable and does not send when the document read errors", async () => {
    const sendStoredDocument = vi.fn();
    const readDocument = vi.fn(async () => ({ status: "error" }));
    holder.demo = { mutate: (run: (runtime: unknown) => Promise<unknown>) => run({ readDocument, sendStoredDocument }) };
    expect(await sendDocumentAction(input())).toEqual({ status: "retryable" });
    expect(readDocument).toHaveBeenCalledTimes(1);
    expect(sendStoredDocument).not.toHaveBeenCalled();
    holder.demo = demo;
  });

  it("sends once; the same request id again is deduplicated", async () => {
    const first = await sendDocumentAction(input());
    expect(first).toEqual({ status: "sent", deduplicated: false, sentAt: "2026-12-01T10:00:00.000Z" });
    expect(await sendDocumentAction(input())).toMatchObject({ status: "sent", deduplicated: true });
  });

  it("refuses the same request id with another recipient", async () => {
    await sendDocumentAction(input());
    expect(await sendDocumentAction(input({ recipientId: "demo-recipient-beta" }))).toEqual({ status: "terminal" });
  });

  it("refuses an unknown recipient and an unknown document", async () => {
    expect(await sendDocumentAction(input({ requestId: "req-2", recipientId: "nobody" }))).toEqual({ status: "terminal" });
    expect(await sendDocumentAction(input({ documentId: "missing" }))).toEqual({ status: "terminal" });
  });

  it("turns a thrown runtime error into a generic outcome", async () => {
    holder.demo = { read: () => Promise.reject(new Error("secret /tmp/x")), mutate: () => Promise.reject(new Error("secret")) };
    expect(await sendDocumentAction(input())).toEqual({ status: "retryable" });
    holder.demo = demo;
  });
});
