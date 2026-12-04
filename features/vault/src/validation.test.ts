import { afterEach, describe, expect, it, vi } from "vitest";
import { vaultLimits } from "./contracts.ts";
import {
  contentDigestPattern,
  snapshotArray,
  validBoundedText,
  validCalendarDate,
  validExtractedText,
  validTimestamp,
  validateDocumentInput,
  validateDocumentList,
  validateLookupId,
  validateStoredDocument,
} from "./validation.ts";

const storedAt = "2026-11-23T20:00:00.000Z";
const encoder = new TextEncoder();

function validate(input: unknown, generateId: () => string = () => "doc_generated") {
  return validateDocumentInput(input, generateId, storedAt);
}

function textInput(overrides: Record<string, unknown> = {}) {
  return {
    id: "doc-1",
    fileName: "note.txt",
    mimeType: "text/plain",
    content: encoder.encode("Follow-up on 20 November."),
    provenance: { kind: "synthetic-upload", sourceId: "upload-1" },
    ...overrides,
  };
}

function expectFailure(
  result: ReturnType<typeof validate>,
  code: string,
  field?: string,
) {
  expect(result.ok).toBe(false);
  if (result.ok) {
    return;
  }
  expect(result.error.code).toBe(code);
  expect(result.error.field).toBe(field);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("validateDocumentInput", () => {
  it.each(["text/plain", "text/markdown"])("accepts %s", (mimeType) => {
    const bytes = encoder.encode("# Follow-up on 20 November.");
    const result = validate(textInput({ mimeType, content: bytes }));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.document).toEqual({
      id: "doc-1",
      fileName: "note.txt",
      mimeType,
      sizeBytes: bytes.byteLength,
      content: bytes,
      metadata: {},
      provenance: { kind: "synthetic-upload", sourceId: "upload-1" },
      storedAt,
    });
    expect(result.value.text).toBe("# Follow-up on 20 November.");
  });

  it("generates an id only when none is given", () => {
    const generateId = vi.fn(() => "doc_generated");
    const generated = validate(textInput({ id: undefined }), generateId);
    expect(generated.ok && generated.value.document.id).toBe("doc_generated");
    expect(generateId).toHaveBeenCalledTimes(1);
    validate(textInput(), generateId);
    expect(generateId).toHaveBeenCalledTimes(1);
  });

  it("reports a throwing id generator as DEPENDENCY_FAILURE", () => {
    const result = validate(textInput({ id: undefined }), () => {
      throw new Error("boom");
    });
    expectFailure(result, "DEPENDENCY_FAILURE");
  });

  it.each(["", "doc:unsafe", "doc-", "a".repeat(65)])(
    "rejects id %j",
    (id) => {
      expectFailure(validate(textInput({ id })), "INVALID_DOCUMENT", "id");
    },
  );

  it("accepts a 64 character id", () => {
    expect(validate(textInput({ id: "a".repeat(64) })).ok).toBe(true);
  });

  it.each([
    "../report.txt",
    ".",
    "..",
    "folder\\report.txt",
    "   ",
    "bad\u0001name.txt",
    "a".repeat(256),
  ])("rejects file name %j", (fileName) => {
    expectFailure(
      validate(textInput({ fileName })),
      "INVALID_DOCUMENT",
      "fileName",
    );
  });

  it("accepts a 255 character file name", () => {
    expect(validate(textInput({ fileName: "a".repeat(255) })).ok).toBe(true);
  });

  it.each(["application/octet-stream", "text/plain; charset=utf-8"])(
    "rejects MIME type %s",
    (mimeType) => {
      const result = validate(textInput({ mimeType }));
      expectFailure(result, "UNSUPPORTED_CONTENT_TYPE", "mimeType");
      expect(!result.ok && result.error.message).toBe(
        "Document content type is not supported.",
      );
    },
  );

  it("accepts a PDF with a header and leaves text extraction to the vault", () => {
    const content = encoder.encode("%PDF-1.7\nSynthetic body.");
    const result = validate(textInput({ mimeType: "application/pdf", content }));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.text).toBeNull();
    expect(result.value.document.mimeType).toBe("application/pdf");
  });

  it("rejects a PDF MIME type without a PDF header", () => {
    const result = validate(textInput({
      mimeType: "application/pdf",
      content: encoder.encode("Not a PDF body."),
    }));
    expectFailure(result, "INVALID_DOCUMENT", "content");
    expect(!result.ok && result.error.message).toBe(
      "Document content is not a valid PDF.",
    );
  });

  it("rejects a PDF above the size limit before the header check", () => {
    const content = new Uint8Array(vaultLimits.contentBytes + 1);
    content.set(encoder.encode("%PDF-1.7\n"));
    expectFailure(
      validate(textInput({ mimeType: "application/pdf", content })),
      "CONTENT_TOO_LARGE",
      "content",
    );
  });

  it.each([
    new Uint8Array(),
    encoder.encode("  \n\t"),
    new Uint8Array([0x61, 0x00, 0x62]),
    new Uint8Array([0xc3, 0x28]),
    "Follow-up on 20 November.",
  ])("rejects content %j", (content) => {
    expectFailure(
      validate(textInput({ content })),
      "INVALID_DOCUMENT",
      "content",
    );
  });

  it("accepts content at the size limit", () => {
    const content = new Uint8Array(vaultLimits.contentBytes).fill(0x61);
    const result = validate(textInput({ content }));
    expect(result.ok && result.value.document.sizeBytes).toBe(
      vaultLimits.contentBytes,
    );
  });

  it("rejects oversized content without copying it", () => {
    const content = new Uint8Array(vaultLimits.contentBytes + 1).fill(0x61);
    const set = vi.spyOn(Uint8Array.prototype, "set");
    expectFailure(
      validate(textInput({ content })),
      "CONTENT_TOO_LARGE",
      "content",
    );
    expect(set).not.toHaveBeenCalled();
  });

  it("copies only the visible bytes of a view", () => {
    const buffer = encoder.encode("xxHello notexx").buffer;
    const view = new Uint8Array(buffer, 2, 10);
    const result = validate(textInput({ content: view }));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.document.content.buffer.byteLength).toBe(10);
    expect(result.value.text).toBe("Hello note");
  });

  it("snapshots the content", () => {
    const content = encoder.encode("Follow-up on 20 November.");
    const result = validate(textInput({ content }));
    content.fill(0x7a);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(new TextDecoder().decode(result.value.document.content)).toBe(
      "Follow-up on 20 November.",
    );
  });

  it("rejects unknown fields, non-records, arrays and inherited input", () => {
    expectFailure(validate(textInput({ extra: 1 })), "INVALID_DOCUMENT");
    expectFailure(validate(null), "INVALID_DOCUMENT");
    expectFailure(validate("text"), "INVALID_DOCUMENT");
    expectFailure(validate([textInput()]), "INVALID_DOCUMENT");
    expectFailure(
      validate(Object.create(textInput())),
      "INVALID_DOCUMENT",
    );
  });

  it.each(["profile-fixture", "inbox-attachment", "synthetic-upload"] as const)(
    "accepts and snapshots input provenance kind %s",
    (kind) => {
      const provenance = { kind, sourceId: "source-1" };
      const result = validate(textInput({ provenance }));
      expect(result.ok && result.value.document.provenance).toEqual(provenance);
      expect(result.ok && result.value.document.provenance).not.toBe(provenance);
    },
  );

  it.each([
    ["missing", undefined],
    ["unknown kind", { kind: "email", sourceId: "x" }],
    ["non-record", "synthetic-upload"],
    ["array", ["synthetic-upload", "x"]],
    ["extra key", { kind: "synthetic-upload", sourceId: "x", y: 1 }],
    ["missing sourceId", { kind: "synthetic-upload" }],
  ])("rejects %s provenance", (_name, provenance) => {
    const result = validate(textInput({ provenance }));
    expectFailure(result, "INVALID_DOCUMENT", "provenance");
    expect(!result.ok && result.error.message).toBe(
      "Document provenance is invalid.",
    );
  });

  it("reads input provenance once", () => {
    const input = textInput();
    let reads = 0;
    Object.defineProperty(input, "provenance", {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1
          ? { kind: "profile-fixture", sourceId: "first" }
          : { kind: "email", sourceId: "later" };
      },
    });
    const result = validate(input);
    expect(result.ok && result.value.document.provenance).toEqual({
      kind: "profile-fixture",
      sourceId: "first",
    });
    expect(reads).toBe(1);
  });

  it("checks provenance after metadata", () => {
    expectFailure(
      validate(textInput({ provenance: undefined, metadata: { title: " " } })),
      "INVALID_DOCUMENT",
      "metadata.title",
    );
  });

  it("accepts valid metadata and returns a copy", () => {
    const metadata = { title: "Note" };
    const result = validate(textInput({ metadata }));
    expect(result.ok && result.value.document.metadata).toEqual({ title: "Note" });
    expect(result.ok && result.value.document.metadata).not.toBe(metadata);
    const full = validate(textInput({
      metadata: {
        title: "T".repeat(vaultLimits.metadataTitleCharacters),
        source: "S".repeat(vaultLimits.metadataSourceCharacters),
        documentDate: "2024-02-29",
      },
    }));
    expect(full.ok).toBe(true);
    const empty = validate(textInput({ metadata: undefined }));
    expect(empty.ok && empty.value.document.metadata).toEqual({});
  });

  it.each([
    [{ title: " " }, "metadata.title"],
    [{ title: "T".repeat(vaultLimits.metadataTitleCharacters + 1) }, "metadata.title"],
    [{ source: "S".repeat(vaultLimits.metadataSourceCharacters + 1) }, "metadata.source"],
    [{ documentDate: "2026-02-29" }, "metadata.documentDate"],
    [{ unknown: "x" }, "metadata"],
    ["note", "metadata"],
    [null, "metadata"],
    [["x"], "metadata"],
  ])("rejects invalid metadata %j", (metadata, field) => {
    expectFailure(validate(textInput({ metadata })), "INVALID_DOCUMENT", field);
  });

  it("lets a throwing getter propagate", () => {
    const input = textInput();
    Object.defineProperty(input, "id", {
      enumerable: true,
      get() {
        throw new Error("hostile");
      },
    });
    expect(() => validate(input)).toThrow();
  });

  it("reads changing getters once", () => {
    const counters = { id: 0, fileName: 0, mimeType: 0, content: 0 };
    const input = {};
    const define = (key: keyof typeof counters, first: unknown, later: unknown) =>
      Object.defineProperty(input, key, {
        enumerable: true,
        get() {
          counters[key] += 1;
          return counters[key] === 1 ? first : later;
        },
      });
    define("id", "doc-1", "bad:id");
    define("fileName", "note.txt", "../bad");
    define("mimeType", "text/plain", "application/pdf");
    define("content", encoder.encode("Follow-up."), new Uint8Array());
    Object.defineProperty(input, "provenance", {
      enumerable: true,
      value: { kind: "synthetic-upload", sourceId: "upload-1" },
    });
    const result = validate(input);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.document.id).toBe("doc-1");
    expect(result.value.document.fileName).toBe("note.txt");
    expect(result.value.document.mimeType).toBe("text/plain");
    expect(result.value.text).toBe("Follow-up.");
    expect(counters).toEqual({ id: 1, fileName: 1, mimeType: 1, content: 1 });
  });
});

const digest = "a".repeat(64);
const storedFixture = (overrides: Record<string, unknown> = {}) => ({
  id: "doc-1",
  fileName: "note.txt",
  mimeType: "text/plain",
  sizeBytes: 4,
  content: encoder.encode("note"),
  extractedText: "note",
  contentDigest: digest,
  metadata: { title: "Note" },
  provenance: { kind: "synthetic-upload", sourceId: "upload-1" },
  storedAt,
  ...overrides,
});
const listFixture = (overrides: Record<string, unknown> = {}) => {
  const { content: _content, extractedText: _text, ...item } = storedFixture();
  return { ...item, ...overrides };
};

const distinctList = (count: number) =>
  Array.from({ length: count }, (_unused, i) =>
    listFixture({ id: `doc-${i}`, contentDigest: i.toString(16).padStart(64, "0") }));

function expectInvalid(result: { ok: boolean; error?: { code: string; message: string; field?: string } }, message: string, field?: string) {
  expect(result.ok).toBe(false);
  expect(result.error).toEqual(
    field === undefined
      ? { code: "INVALID_DOCUMENT", message }
      : { code: "INVALID_DOCUMENT", message, field },
  );
}
const storedInvalid = (input: unknown) =>
  expectInvalid(validateStoredDocument(input), "Stored document is invalid.");
const listInvalid = (input: unknown) =>
  expectInvalid(validateDocumentList(input), "Stored document list is invalid.");

describe("validateStoredDocument", () => {
  it.each(["text/plain", "text/markdown"])("accepts %s and snapshots", (mimeType) => {
    const input = storedFixture({ mimeType });
    const result = validateStoredDocument(input);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const doc = result.value.document;
    expect(doc).toEqual(input);
    expect(doc.content).not.toBe(input.content);
    expect(doc.metadata).not.toBe(input.metadata);
    expect(doc.provenance).not.toBe(input.provenance);
    input.content[0] = 88;
    input.metadata.title = "Changed";
    input.provenance.sourceId = "changed";
    expect(doc.content).toEqual(encoder.encode("note"));
    expect(doc.metadata).toEqual({ title: "Note" });
    expect(doc.provenance).toEqual({ kind: "synthetic-upload", sourceId: "upload-1" });
  });

  it("accepts a stored PDF with a header and extracted text", () => {
    const content = encoder.encode("%PDF-1.4 synthetic");
    const result = validateStoredDocument(storedFixture({
      mimeType: "application/pdf",
      content,
      sizeBytes: content.byteLength,
      extractedText: "Extracted synthetic text",
    }));
    expect(result.ok).toBe(true);
  });

  const pdfContent = encoder.encode("%PDF-1.4 synthetic");
  const pdfFixture = (extractedText: string) =>
    storedFixture({
      mimeType: "application/pdf",
      content: pdfContent,
      sizeBytes: pdfContent.byteLength,
      extractedText,
    });

  it.each([
    ["empty", ""],
    ["whitespace only", "   "],
    ["over the limit", "a".repeat(vaultLimits.extractedTextCharacters + 1)],
  ])("rejects a PDF with %s extractedText", (_name, extractedText) => {
    storedInvalid(pdfFixture(extractedText));
  });

  it("accepts a PDF with extractedText at the limit", () => {
    const text = "a".repeat(vaultLimits.extractedTextCharacters);
    const result = validateStoredDocument(pdfFixture(text));
    expect(result.ok && result.value.document.extractedText).toBe(text);
  });

  it("rejects a PDF without a header", () => {
    const content = encoder.encode("not a pdf");
    const result = validateStoredDocument(storedFixture({
      mimeType: "application/pdf",
      content,
      sizeBytes: content.byteLength,
    }));
    expectInvalid(result, "Document content is not a valid PDF.", "content");
  });

  it.each([
    ["extractedText differs", { extractedText: "other" }],
    ["extractedText empty", { extractedText: "" }],
    ["sizeBytes mismatch", { sizeBytes: 5 }],
    ["sizeBytes non-integer", { sizeBytes: 4.5 }],
    ["bad id", { id: "doc:unsafe" }],
    ["bad fileName", { fileName: "a/b.txt" }],
    ["unsupported mimeType", { mimeType: "image/png" }],
    ["short digest", { contentDigest: "a".repeat(63) }],
    ["uppercase digest", { contentDigest: "A".repeat(64) }],
    ["storedAt not ISO", { storedAt: "2026-11-23" }],
    ["unknown key", { extra: 1 }],
    ["missing provenance", { provenance: undefined }],
    ["unknown provenance kind", { provenance: { kind: "email", sourceId: "x" } }],
    ["non-string sourceId", { provenance: { kind: "synthetic-upload", sourceId: 1 } }],
    ["extra provenance key", { provenance: { kind: "synthetic-upload", sourceId: "x", y: 1 } }],
    ["non-record provenance", { provenance: "synthetic-upload" }],
    ["array provenance", { provenance: ["synthetic-upload", "x"] }],
  ])("rejects %s", (_name, overrides) => {
    storedInvalid(storedFixture(overrides));
  });

  it.each(["profile-fixture", "inbox-attachment", "synthetic-upload"])(
    "accepts provenance kind %s",
    (kind) => {
      expect(validateStoredDocument(storedFixture({ provenance: { kind, sourceId: "s" } })).ok)
        .toBe(true);
    },
  );

  it("reads a changing contentDigest once", () => {
    const input = storedFixture();
    let reads = 0;
    Object.defineProperty(input, "contentDigest", {
      enumerable: true,
      get() {
        reads += 1;
        return reads === 1 ? digest : "bad";
      },
    });
    const result = validateStoredDocument(input);
    expect(reads).toBe(1);
    expect(result.ok && result.value.document.contentDigest).toBe(digest);
  });
});

describe("validateDocumentList", () => {
  it("accepts a list with provenance and an empty list", () => {
    const items = [
      listFixture(),
      listFixture({
        id: "doc-2",
        contentDigest: "b".repeat(64),
        provenance: { kind: "profile-fixture", sourceId: "p-1" },
      }),
    ];
    const result = validateDocumentList(items);
    expect(result.ok && result.value).toEqual(items);
    expect(validateDocumentList([])).toEqual({ ok: true, value: [] });
  });

  it("rejects duplicate ids and digests", () => {
    listInvalid([listFixture(), listFixture({ contentDigest: "b".repeat(64) })]);
    listInvalid([listFixture(), listFixture({ id: "doc-2" })]);
  });

  it("accepts exactly the listed documents limit", () => {
    const items = distinctList(vaultLimits.listedDocuments);
    const result = validateDocumentList(items);
    expect(result.ok && result.value.length).toBe(vaultLimits.listedDocuments);
  });

  it("rejects bad lists", () => {
    listInvalid(distinctList(vaultLimits.listedDocuments + 1));
    listInvalid([listFixture(), , listFixture({ id: "doc-2", contentDigest: "b".repeat(64) })]);
    listInvalid({ length: 0 });
    listInvalid(null);
  });

  it.each([
    ["content key", { content: encoder.encode("note") }],
    ["extractedText key", { extractedText: "note" }],
    ["sizeBytes 0", { sizeBytes: 0 }],
    ["sizeBytes over limit", { sizeBytes: vaultLimits.contentBytes + 1 }],
    ["missing provenance", { provenance: undefined }],
    ["invalid provenance", { provenance: { kind: "email", sourceId: "x" } }],
    ["invalid metadata", { metadata: { title: " " } }],
  ])("rejects item with %s", (_name, overrides) => {
    listInvalid([listFixture(overrides)]);
  });
});

describe("provenance sourceId bound", () => {
  const accepted = ["a", "s".repeat(vaultLimits.metadataSourceCharacters)];
  const rejected: [string, string][] = [
    ["101 characters", "s".repeat(vaultLimits.metadataSourceCharacters + 1)],
    ["empty", ""],
    ["whitespace only", "   "],
    ["leading space", " source"],
    ["trailing space", "source "],
    ["control character", "sou\u0007rce"],
  ];

  it.each(accepted)("accepts sourceId of %#", (sourceId) => {
    const provenance = { kind: "inbox-attachment", sourceId };
    expect(validate(textInput({ provenance })).ok).toBe(true);
    expect(validateStoredDocument(storedFixture({ provenance })).ok).toBe(true);
    expect(validateDocumentList([listFixture({ provenance })]).ok).toBe(true);
  });

  it.each(rejected)("rejects sourceId with %s", (_name, sourceId) => {
    const provenance = { kind: "inbox-attachment", sourceId };
    expectFailure(
      validate(textInput({ provenance })),
      "INVALID_DOCUMENT",
      "provenance",
    );
    storedInvalid(storedFixture({ provenance }));
    listInvalid([listFixture({ provenance })]);
  });
});

describe("validateLookupId", () => {
  it("accepts a valid id", () => {
    expect(validateLookupId("doc_1-a")).toEqual({ ok: true, value: "doc_1-a" });
  });

  it.each(["", "doc:unsafe", "doc-", "a".repeat(65)])("rejects %j", (id) => {
    expectInvalid(validateLookupId(id), "Document identifier is invalid.", "id");
  });
});

describe("validation primitives", () => {
  it("snapshotArray enforces bounds, density and type", () => {
    expect(snapshotArray([1, 2], 2)).toEqual([1, 2]);
    expect(snapshotArray([1, 2, 3], 2)).toBeNull();
    expect(snapshotArray([1, , 3], 3)).toBeNull();
    expect(snapshotArray({ length: 0 }, 3)).toBeNull();
    expect(snapshotArray("ab", 3)).toBeNull();
  });

  it("validBoundedText", () => {
    expect(validBoundedText("a".repeat(5), 5)).toBe(true);
    expect(validBoundedText("a".repeat(6), 5)).toBe(false);
    expect(validBoundedText("", 5)).toBe(false);
    expect(validBoundedText(" a", 5)).toBe(false);
    expect(validBoundedText("a\u0000b", 5)).toBe(false);
    expect(validBoundedText(1, 5)).toBe(false);
  });

  it("validCalendarDate", () => {
    expect(validCalendarDate("2024-02-29")).toBe(true);
    expect(validCalendarDate("2026-02-29")).toBe(false);
    expect(validCalendarDate("2026-13-01")).toBe(false);
    expect(validCalendarDate("2026-1-01")).toBe(false);
    expect(validCalendarDate(20260101)).toBe(false);
  });

  it("validTimestamp requires canonical ISO", () => {
    expect(validTimestamp("2026-11-23T20:00:00.000Z")).toBe(true);
    expect(validTimestamp("2026-11-23T20:00:00Z")).toBe(false);
    expect(validTimestamp("2026-11-23T20:00:00.000+01:00")).toBe(false);
    expect(validTimestamp("not a date")).toBe(false);
    expect(validTimestamp(0)).toBe(false);
  });

  it("validExtractedText", () => {
    expect(validExtractedText("a".repeat(5), 5)).toBe(true);
    expect(validExtractedText("a".repeat(6), 5)).toBe(false);
    expect(validExtractedText("", 5)).toBe(false);
    expect(validExtractedText("  ", 5)).toBe(false);
    expect(validExtractedText("a\u0000", 5)).toBe(false);
    expect(validExtractedText(1, 5)).toBe(false);
  });

  it("contentDigestPattern is lowercase hex of 64", () => {
    expect(contentDigestPattern.test("a1".repeat(32))).toBe(true);
    expect(contentDigestPattern.test("A1".repeat(32))).toBe(false);
    expect(contentDigestPattern.test("a".repeat(63))).toBe(false);
    expect(contentDigestPattern.test("a".repeat(65))).toBe(false);
    expect(contentDigestPattern.test("g".repeat(64))).toBe(false);
  });
});

describe("snapshotBytes edge cases", () => {
  it("rejects a detached Uint8Array", () => {
    const bytes = new Uint8Array([65, 66]);
    structuredClone(bytes.buffer, { transfer: [bytes.buffer] });
    expectFailure(validate(textInput({ content: bytes })), "INVALID_DOCUMENT", "content");
    storedInvalid(storedFixture({ content: bytes, sizeBytes: 2, extractedText: "AB" }));
  });

  it("rejects a Proxy around a Uint8Array", () => {
    const proxy = new Proxy(new Uint8Array([65, 66]), {});
    expectFailure(validate(textInput({ content: proxy })), "INVALID_DOCUMENT", "content");
    storedInvalid(storedFixture({ content: proxy, sizeBytes: 2, extractedText: "AB" }));
  });
});
