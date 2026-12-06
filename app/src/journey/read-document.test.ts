import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InMemoryDocumentStorage, ScriptedSummarizer, createVault } from "@steve/vault";
import type { DocumentProvenanceKind, Vault } from "@steve/vault";
import { syntheticPdf } from "./synthetic-pdf.test-support.ts";
import { createJourneyRuntime } from "./runtime.ts";

const TEXT = "The practice confirms a visit on 8 December.";
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "read-document-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const setup = async (kind: DocumentProvenanceKind, output: unknown) => {
  const now = () => new Date("2026-12-02T08:00:00Z");
  const vault = createVault({ storage: new InMemoryDocumentStorage(), now, summarizer: new ScriptedSummarizer([{ documentId: "doc_1", output }]) });
  const stored = await vault.store({
    id: "doc_1",
    fileName: "visit.pdf",
    mimeType: "application/pdf",
    content: syntheticPdf(TEXT),
    metadata: { title: "Visit note" },
    provenance: { kind, sourceId: "src-1" },
  });
  expect(stored.ok).toBe(true);
  return { runtime: createJourneyRuntime({ dataDir: dir, now, vault }), vault };
};
const okOutput = { assertions: [{ text: "A visit is confirmed.", evidence: ["The practice confirms a visit"] }] };

describe("readDocument", () => {
  it("returns the text and the summary text", async () => {
    const { runtime } = await setup("inbox-attachment", okOutput);
    const result = await runtime.readDocument("doc_1");
    expect(result).toMatchObject({ status: "ok", document: { documentId: "doc_1", title: "Visit note" }, summary: { status: "ok", assertions: ["A visit is confirmed."] } });
    if (result.status === "ok") expect(result.document.text).toContain("practice confirms a visit");
  });

  it("keeps the document when the summary has no assertion", async () => {
    const { runtime } = await setup("inbox-attachment", { assertions: [] });
    expect(await runtime.readDocument("doc_1")).toMatchObject({ status: "ok", summary: { status: "unavailable" } });
  });

  it("keeps the document when the summarizer fails", async () => {
    const { runtime } = await setup("inbox-attachment", { kind: "failure" });
    expect(await runtime.readDocument("doc_1")).toMatchObject({ status: "ok", summary: { status: "unavailable" } });
  });

  it("a profile fixture, an unknown id and a bad id are not-found", async () => {
    const { runtime } = await setup("profile-fixture", okOutput);
    expect(await runtime.readDocument("doc_1")).toEqual({ status: "not-found" });
    expect(await runtime.readDocument("doc_missing")).toEqual({ status: "not-found" });
    expect(await runtime.readDocument("../x")).toEqual({ status: "not-found" });
    expect(await runtime.readDocument("x".repeat(100))).toEqual({ status: "not-found" });
  });

  it("maps a thrown vault call to vault-failure without raw text", async () => {
    const { vault } = await setup("inbox-attachment", okOutput);
    const broken: Vault = { ...vault, get: () => Promise.reject(new Error("secret path")) };
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date(), vault: broken });
    expect(await runtime.readDocument("doc_1")).toEqual({ status: "error", reason: "vault-failure" });
  });

  it("reports dependency-unavailable without a vault", async () => {
    const runtime = createJourneyRuntime({ dataDir: dir, now: () => new Date() });
    expect(await runtime.readDocument("doc_1")).toEqual({ status: "error", reason: "dependency-unavailable" });
  });
});
