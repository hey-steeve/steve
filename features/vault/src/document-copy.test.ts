import { describe, expect, it } from "vitest";
import type { StoredDocument } from "./contracts.ts";
import { copyDocument, copyListItem } from "./document-copy.ts";

function makeDocument(): StoredDocument {
  return {
    id: "doc-1",
    fileName: "note.txt",
    mimeType: "text/plain",
    sizeBytes: 3,
    content: new Uint8Array([1, 2, 3]),
    extractedText: "abc",
    contentDigest: "digest-1",
    metadata: { title: "Synthetic note", source: "fixture" },
    provenance: { kind: "synthetic-upload", sourceId: "upload-1" },
    storedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("copyDocument", () => {
  it("returns a new object with equal fields", () => {
    const original = makeDocument();
    const copy = copyDocument(original);
    expect(copy).not.toBe(original);
    expect(copy).toEqual(original);
  });

  it("copies content into a new array", () => {
    const original = makeDocument();
    const copy = copyDocument(original);
    expect(copy.content).not.toBe(original.content);
    expect(Array.from(copy.content)).toEqual([1, 2, 3]);
    copy.content[0] = 9;
    expect(original.content[0]).toBe(1);
    original.content[1] = 8;
    expect(copy.content[1]).toBe(2);
  });

  it("copies metadata into a new object", () => {
    const original = makeDocument();
    const copy = copyDocument(original);
    expect(copy.metadata).not.toBe(original.metadata);
    expect(copy.metadata).toEqual(original.metadata);
  });

  it("copies provenance into a new object", () => {
    const original = makeDocument();
    const copy = copyDocument(original);
    expect(copy.provenance).not.toBe(original.provenance);
    expect(copy.provenance.kind).toBe("synthetic-upload");
    expect(copy.provenance.sourceId).toBe("upload-1");
  });
});

describe("copyListItem", () => {
  function makeItem() {
    const { content: _content, extractedText: _text, ...item } = makeDocument();
    return item;
  }

  it("returns a new object with equal fields", () => {
    const original = makeItem();
    const copy = copyListItem(original);
    expect(copy).not.toBe(original);
    expect(copy).toEqual(original);
  });

  it("copies metadata into a new object", () => {
    const original = makeItem();
    const copy = copyListItem(original);
    expect(copy.metadata).not.toBe(original.metadata);
    expect(copy.metadata).toEqual(original.metadata);
  });

  it("copies provenance into a new object", () => {
    const original = makeItem();
    const copy = copyListItem(original);
    expect(copy.provenance).not.toBe(original.provenance);
    expect(copy.provenance.kind).toBe("synthetic-upload");
    expect(copy.provenance.sourceId).toBe("upload-1");
  });
});
