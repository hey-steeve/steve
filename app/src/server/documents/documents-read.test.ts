import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScriptedSummarizer, createVault } from "@steve/vault";
import { syntheticPdf } from "../../journey/synthetic-pdf.test-support.ts";
import { createDemoClock, demoStartIso } from "../demo/demo-clock.ts";
import { buildDemoMail } from "../demo/demo-mail.ts";
import { createDemoRuntime } from "../demo/demo-runtime.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { createFileDocumentStorage } from "../persistence/document-file.ts";
import { readHomeView } from "../home/home-read.ts";
import { provenanceOf } from "../view-models/index.ts";
import { readDocumentDetail, readDocumentList, readReceivedDocuments } from "./documents-read.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "documents-read-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const TEXT = "The practice confirms a visit on 8 December.";
const store = async (id: string, text: string, storedAt: string) => {
  const vault = createVault({ storage: createFileDocumentStorage(join(dir, "vault")), now: () => new Date(storedAt), summarizer: new ScriptedSummarizer([]) });
  const stored = await vault.store({
    id,
    fileName: `${id}.pdf`,
    mimeType: "application/pdf",
    content: syntheticPdf(text),
    metadata: { title: `Title ${id}` },
    provenance: { kind: "inbox-attachment", sourceId: `src-${id}` },
  });
  expect(stored.ok).toBe(true);
};
const make = (): DemoRuntime => {
  const clock = createDemoClock({ start: new Date(demoStartIso) });
  return createDemoRuntime({ dataDir: dir, clock, ...buildDemoMail(() => clock.now(), dir) });
};
const writeSummaries = (documentId: string) =>
  writeFileSync(join(dir, "demo-summaries.json"), JSON.stringify([{ documentId, output: { assertions: [{ text: "A visit is confirmed.", evidence: ["The practice confirms a visit"] }] } }]));

describe("documents read", () => {
  it("lists newest first with the scripted summary on the document that has one", async () => {
    mkdirSync(dir, { recursive: true });
    await store("doc_old", "Older synthetic page.", "2026-12-01T08:00:00.000Z");
    await store("doc_new", TEXT, "2026-12-02T08:00:00.000Z");
    writeSummaries("doc_new");
    const demo = make();
    const list = await readDocumentList(demo);
    expect(list.status).toBe("ok");
    if (list.status !== "ok") return;
    expect(list.count).toBe(2);
    expect(list.items.map((row) => row.document.id)).toEqual(["doc_new", "doc_old"]);
    expect(list.items[0]?.document).toMatchObject({ name: "Title doc_new", source: "live" });
    expect(list.items[0]?.summary).toMatchObject({ text: "A visit is confirmed.", source: "scripted" });
    expect(list.items[1]?.summary).toBeNull();
    const home = await readHomeView(demo);
    expect(home.documents).toEqual({ status: "ok", count: list.count });
  });

  it("detail has the real text (live) and a scripted summary: mixed provenance", async () => {
    await store("doc_new", TEXT, "2026-12-02T08:00:00.000Z");
    writeSummaries("doc_new");
    const detail = await readDocumentDetail(make(), "doc_new");
    expect(detail.status).toBe("ok");
    if (detail.status !== "ok" || detail.summary === null) throw new Error("expected a summary");
    expect(detail.document.text).toContain("practice confirms a visit");
    expect(detail.document).toMatchObject({ source: "live", fileName: "doc_new.pdf" });
    expect(detail.summary.source).toBe("scripted");
    expect(provenanceOf([detail.document, detail.summary]).mixed).toBe(true);
  });

  it("detail without a summary file has summary null; the document still shows", async () => {
    await store("doc_new", TEXT, "2026-12-02T08:00:00.000Z");
    expect(await readDocumentDetail(make(), "doc_new")).toMatchObject({ status: "ok", summary: null });
  });

  it("an invalid summaries file gives no summary and no crash", async () => {
    await store("doc_new", TEXT, "2026-12-02T08:00:00.000Z");
    writeFileSync(join(dir, "demo-summaries.json"), "{broken");
    expect(await readDocumentDetail(make(), "doc_new")).toMatchObject({ status: "ok", summary: null });
  });

  it("an unknown or invalid id is not-found without touching the runtime", async () => {
    const demo = make();
    const touched: string[] = [];
    const spy: DemoRuntime = { ...demo, read: (task) => { touched.push("read"); return demo.read(task); } };
    for (const id of [42, null, undefined, "", "x".repeat(65)]) expect(await readDocumentDetail(spy, id)).toEqual({ status: "not-found" });
    expect(touched).toEqual([]);
    expect(await readDocumentDetail(demo, "doc_missing")).toEqual({ status: "not-found" });
  });

  it("a failing runtime gives error, never raw text", async () => {
    const demo = make();
    const broken: DemoRuntime = { ...demo, read: () => Promise.reject(new Error("secret")) };
    expect(await readDocumentList(broken)).toEqual({ status: "error" });
    expect(await readDocumentDetail(broken, "doc_a")).toEqual({ status: "error" });
    expect(await readReceivedDocuments(broken)).toEqual({ status: "error" });
  });
});
