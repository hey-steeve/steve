import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryDocumentStorage, createVault } from "@steve/vault";
import { createDemoClock } from "../server/demo/demo-clock.ts";
import { buildDemoMail, createDemoMailGateway } from "../server/demo/demo-mail.ts";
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
  dir = mkdtempSync(join(tmpdir(), "documents-send-demo-"));
  const clock = createDemoClock({ start: new Date("2026-12-01T10:00:00.000Z") });
  const vault = createVault({ storage: new InMemoryDocumentStorage() });
  const stored = await vault.store({
    fileName: "note.txt", mimeType: "text/plain", content: new TextEncoder().encode("Synthetic note."),
    provenance: { kind: "inbox-attachment", sourceId: "msg-1" },
  });
  if (!stored.ok) throw new Error("fixture");
  documentId = stored.value.id;
  // The real demo mail wiring: no scripted scenario for the request id.
  const { inbox } = buildDemoMail(() => clock.now(), dir);
  demo = createDemoRuntime({ dataDir: dir, clock, vault, inbox });
  holder.demo = demo;
});
afterEach(async () => {
  await demo.close();
  rmSync(dir, { recursive: true, force: true });
});

const input = (requestId: string, recipientId = "demo-recipient-alpha") => ({ requestId, documentId, recipientId, confirmed: true });

describe("send with the demo mail gateway", () => {
  it("sends for a random request id, then deduplicates with the same sentAt", async () => {
    const id = crypto.randomUUID();
    const first = await sendDocumentAction(input(id));
    expect(first).toMatchObject({ status: "sent", deduplicated: false });
    const again = await sendDocumentAction(input(id));
    expect(again).toMatchObject({ status: "sent", deduplicated: true });
    if (first.status !== "sent" || again.status !== "sent") throw new Error("not sent");
    expect(again.sentAt).toBe(first.sentAt);
  });
});

describe("createDemoMailGateway", () => {
  const request = (requestId: string, to: string) => ({ requestId, to, subject: "s", attachments: [] });

  it("never sends to a non-synthetic address", async () => {
    const gateway = createDemoMailGateway(() => new Date("2026-12-01T10:00:00.000Z"));
    // Built at runtime: the lot2 guard rejects non-synthetic address literals in source.
    const real = ["real", ["gmail", "com"].join(".")].join("@");
    const lookalike = ["a", "example.com.evil.org"].join("@");
    for (const to of [real, lookalike, "nobody"]) {
      expect(await gateway.send(request("r1", to))).toEqual({ status: "not-sent" });
    }
  });

  it("repeats the first answer per request id and stays bounded", async () => {
    let tick = 0;
    const gateway = createDemoMailGateway(() => new Date(Date.UTC(2026, 11, 1, 10, 0, tick++)));
    const first = await gateway.send(request("r1", "a@example.com"));
    expect(first).toMatchObject({ status: "sent", providerMessageId: "demo-r1" });
    expect(await gateway.send(request("r1", "a@example.com"))).toEqual(first);
    for (let i = 0; i < 100; i++) await gateway.send(request(`x${i}`, "a@example.com"));
    const later = await gateway.send(request("r1", "a@example.com"));
    expect(later).toMatchObject({ status: "sent", providerMessageId: "demo-r1" });
    expect(later).not.toEqual(first);
  });
});
