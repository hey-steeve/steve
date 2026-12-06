import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StoredDocument } from "@steve/vault";
import { createFileDocumentStorage } from "./document-file.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "document-file-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const hexName = (id: string): string => `${Buffer.from(id, "utf8").toString("hex")}.json`;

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

  it("reports capacity-exceeded at the configured limit and reuses a freed slot", async () => {
    const storage = createFileDocumentStorage(dir, { maxDocuments: 3 });
    for (const id of ["d0", "d1", "d2"]) expect(await storage.create(doc(id))).toBe("created");
    expect(await storage.create(doc("doc_over"))).toBe("capacity-exceeded");
    expect(await storage.delete("d1")).toBe("deleted");
    expect(await storage.create(doc("doc_over"))).toBe("created");
  });

  it("rejects a non-positive-integer maxDocuments", () => {
    for (const maxDocuments of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createFileDocumentStorage(dir, { maxDocuments })).toThrow(TypeError);
    }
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

  it("keeps ids that differ only by case distinct and case-safe on disk", async () => {
    const storage = createFileDocumentStorage(dir);
    expect(await storage.create(doc("Doc_A"))).toBe("created");
    expect(await storage.create(doc("doc_a"))).toBe("created");
    const names = readdirSync(dir).sort();
    expect(names).toEqual([hexName("Doc_A"), hexName("doc_a")].sort());
    expect(names.every((name) => name === name.toLowerCase())).toBe(true);
    const fresh = createFileDocumentStorage(dir);
    expect((await fresh.list(10)).map((item) => item.id).sort()).toEqual(["Doc_A", "doc_a"]);
    expect((await fresh.get("Doc_A"))?.id).toBe("Doc_A");
    expect(await fresh.get("DOC_A")).toBeNull();
    expect(await fresh.delete("DOC_A")).toBe("not-found");
    expect(existsSync(join(dir, hexName("Doc_A")))).toBe(true);
    expect(existsSync(join(dir, hexName("doc_a")))).toBe(true);
  });

  it("throws on a file above the size bound", async () => {
    writeFileSync(join(dir, hexName("doc_big")), "x".repeat(3_000_000));
    await expect(createFileDocumentStorage(dir).list(10)).rejects.toThrow("unreadable");
  });

  it("persists across a new instance; a missing dir is empty", async () => {
    const path = join(dir, "vault");
    expect(await createFileDocumentStorage(path).list(10)).toEqual([]);
    await createFileDocumentStorage(path).create(doc("doc_a"));
    expect((await createFileDocumentStorage(path).list(10)).map((item) => item.id)).toEqual(["doc_a"]);
    expect(readdirSync(path)).toEqual([hexName("doc_a")]);
  });

  it("throws on a corrupt file (fail closed)", async () => {
    const storage = createFileDocumentStorage(dir);
    writeFileSync(join(dir, hexName("doc_bad")), "{not json");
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
