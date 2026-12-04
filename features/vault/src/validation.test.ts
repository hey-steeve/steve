import { afterEach, describe, expect, it, vi } from "vitest";
import { vaultLimits } from "./contracts.ts";
import { validateDocumentInput } from "./validation.ts";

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
      storedAt,
    });
    expect("provenance" in result.value.document).toBe(false);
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

  it.each([
    encoder.encode("%PDF-1.7\nSynthetic body."),
    encoder.encode("Not a PDF body."),
  ])("rejects PDF input until PDF extraction exists", (content) => {
    expectFailure(
      validate(textInput({ mimeType: "application/pdf", content })),
      "UNSUPPORTED_CONTENT_TYPE",
      "mimeType",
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

  it("rejects a provenance key", () => {
    expectFailure(
      validate(
        textInput({ provenance: { kind: "synthetic-upload", sourceId: "s" } }),
      ),
      "INVALID_DOCUMENT",
    );
  });

  it("rejects present metadata until metadata validation exists", () => {
    expectFailure(
      validate(textInput({ metadata: { title: "Note" } })),
      "INVALID_DOCUMENT",
      "metadata",
    );
    const result = validate(textInput({ metadata: undefined }));
    expect(result.ok && result.value.document.metadata).toEqual({});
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
