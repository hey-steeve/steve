import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vaultLimits } from "@steve/vault";
import type { StoredDocument } from "@steve/vault";
import { createFileDocumentStorage } from "./document-file.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "document-file-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const doc = (id: string, storedAt = "2026-11-23T20:00:00.000Z"): StoredDocument => ({
  id,
  fileName: "note.txt",
  mimeType: "text/plain",
  sizeBytes: 4,
  content: new TextEncoder().encode("note"),
  extractedText: "note",
  contentDigest: `digest-${id}`,
  metadata: { title: "Synthetic note" },
  provenance: { kind: "synthetic-upload", sourceId: "upload-1" },
  storedAt,
});

describe("createFileDocumentStorage", () => {
  it("creates once, then reports duplicate id and duplicate content", async () => {
    const storage = createFileDocumentStorage(dir);
    expect(await storage.create(doc("doc_a"))).toBe("created");
    expect(await storage.create(doc("doc_a"))).toBe("duplicate");
    expect(await storage.create({ ...doc("doc_b"), contentDigest: "digest-doc_a" })).toBe("duplicate-content");
  });

  it("reports capacity-exceeded at the listed limit", async () => {
    const storage = createFileDocumentStorage(dir);
    for (let i = 0; i < vaultLimits.listedDocuments; i += 1) {
      writeFileSync(join(dir, `d${i}.json`), JSON.stringify({ ...doc(`d${i}`), content: "" }));
    }
    expect(await storage.create(doc("doc_over"))).toBe("capacity-exceeded");
  });

  it("gets a full copy, null when absent, and keeps bytes through base64", async () => {
    const storage = createFileDocumentStorage(dir);
    await storage.create(doc("doc_a"));
    expect(await storage.get("doc_a")).toEqual(doc("doc_a"));
    expect(await storage.get("doc_absent")).toBeNull();
  });

  it("lists newest first, then by id, without content and text, sliced to limit", async () => {
    const storage = createFileDocumentStorage(dir);
    await storage.create(doc("doc_old", "2026-11-01T00:00:00.000Z"));
    await storage.create(doc("doc_b", "2026-11-02T00:00:00.000Z"));
    await storage.create(doc("doc_a", "2026-11-02T00:00:00.000Z"));
    const listed = await storage.list(2);
    expect(listed.map((item) => item.id)).toEqual(["doc_a", "doc_b"]);
    expect(Object.keys(listed[0] ?? {})).not.toContain("content");
    expect(Object.keys(listed[0] ?? {})).not.toContain("extractedText");
  });

  it("deletes and reports not-found, and frees the digest", async () => {
    const storage = createFileDocumentStorage(dir);
    await storage.create(doc("doc_a"));
    expect(await storage.delete("doc_a")).toBe("deleted");
    expect(await storage.delete("doc_a")).toBe("not-found");
    expect(await storage.create(doc("doc_b"))).toBe("created");
    expect(await storage.create({ ...doc("doc_c"), contentDigest: "digest-doc_a" })).toBe("created");
  });

  it("persists across a new instance; a missing dir is empty", async () => {
    const path = join(dir, "vault");
    expect(await createFileDocumentStorage(path).list(10)).toEqual([]);
    await createFileDocumentStorage(path).create(doc("doc_a"));
    expect((await createFileDocumentStorage(path).list(10)).map((item) => item.id)).toEqual(["doc_a"]);
    expect(readdirSync(path)).toEqual(["doc_a.json"]);
  });

  it("throws on a corrupt file (fail closed)", async () => {
    const storage = createFileDocumentStorage(dir);
    writeFileSync(join(dir, "doc_bad.json"), "{not json");
    await expect(storage.get("doc_bad")).rejects.toThrow("corrupt");
    await expect(storage.list(10)).rejects.toThrow("corrupt");
    await expect(storage.create(doc("doc_a"))).rejects.toThrow("corrupt");
  });

  it("rejects an id that is invalid or escapes the dir", async () => {
    const storage = createFileDocumentStorage(join(dir, "vault"));
    for (const id of ["../evil", "a/b", "", ".hidden", "x".repeat(65), "a\\b"]) {
      await expect(storage.get(id)).rejects.toThrow("invalid id");
      await expect(storage.create(doc(id))).rejects.toThrow("invalid id");
      await expect(storage.delete(id)).rejects.toThrow("invalid id");
    }
  });
});
