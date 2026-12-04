import { describe, expect, test, vi } from "vitest";
import {
  InMemoryDocumentStorage,
  createVault,
  vaultLimits,
  type DocumentStorage,
  type StoredDocument,
} from "./index.ts";
import { digestContent } from "./content-digest.ts";
import {
  syntheticCompressedOperatorPdf,
  syntheticEncryptedPdf,
  syntheticOwnerPasswordPdf,
  syntheticPdf,
} from "./test-pdf-fixture.ts";

const provenance = { kind: "synthetic-upload", sourceId: "pdf_fixture" } as const;

function service(storage: DocumentStorage = new InMemoryDocumentStorage()) {
  return createVault({
    storage,
    generateId: () => "doc_pdf",
    now: () => new Date("2026-11-26T12:00:00.000Z"),
  });
}

describe("PDF document ingestion", () => {
  test("stores a bounded PDF with extractable text", async () => {
    const vault = service();
    const content = syntheticPdf(["Synthetic PDF follow-up."]);

    const stored = await vault.store({
      fileName: "synthetic-follow-up.pdf",
      mimeType: "application/pdf",
      content,
      metadata: { source: "synthetic fixture" },
      provenance,
    });

    expect(stored).toMatchObject({
      ok: true,
      value: {
        mimeType: "application/pdf",
        sizeBytes: content.byteLength,
        extractedText: "Synthetic PDF follow-up.",
      },
    });
    await expect(vault.get("doc_pdf")).resolves.toEqual(stored);
  });

  test("rejects a PDF marker with malformed bytes", async () => {
    const result = await service().store({
      provenance,
      fileName: "malformed.pdf",
      mimeType: "application/pdf",
      content: new TextEncoder().encode("%PDF-not-a-document"),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "content" },
    });
  });

  test("rejects invalid extracted text returned by storage", async () => {
    const content = new TextEncoder().encode("%PDF-not-a-document");
    const contentDigest = await digestContent(content);
    if (contentDigest === null) {
      throw new Error("digest fixture failed");
    }
    const stored: StoredDocument = {
      id: "doc_pdf",
      fileName: "malformed.pdf",
      mimeType: "application/pdf",
      sizeBytes: content.byteLength,
      content,
      extractedText: "",
      contentDigest,
      metadata: {},
      provenance,
      storedAt: "2026-11-26T12:00:00.000Z",
    };
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => stored),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const vault = createVault({ storage });

    const result = await vault.get("doc_pdf");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "STORAGE_FAILURE",
        message: "Document storage returned invalid data.",
      },
    });
  });

  test.each([
    ["medium", 8_000_000],
    ["large", 16_000_000],
  ])(
    "rejects a %s compressed operator stream within the processing deadline",
    async (_size, operatorPairs) => {
      const content = syntheticCompressedOperatorPdf(operatorPairs);
      expect(content.byteLength).toBeLessThan(vaultLimits.contentBytes);
      const startedAt = performance.now();

      const result = await service().store({
        provenance,
        fileName: "compressed-operator-stream.pdf",
        mimeType: "application/pdf",
        content,
      });

      expect(result).toMatchObject({
        ok: false,
        error: { code: "CONTENT_TOO_LARGE", field: "content" },
      });
      expect(performance.now() - startedAt).toBeLessThan(3_000);
    },
    5_000,
  );

  test("bounds concurrent PDF workers and releases capacity after timeouts", async () => {
    const content = syntheticCompressedOperatorPdf(16_000_000);
    const startedAt = performance.now();

    const pdfRequests = Array.from(
      { length: 20 },
      (_, index) => service().store({
        provenance,
        id: `doc_parallel_${index}`,
        fileName: `parallel-${index}.pdf`,
        mimeType: "application/pdf",
        content,
      }),
    );
    const [results, textResult] = await Promise.all([
      Promise.all(pdfRequests),
      service().store({
        provenance,
        id: "doc_parallel_text",
        fileName: "parallel.txt",
        mimeType: "text/plain",
        content: new TextEncoder().encode("Synthetic parallel text."),
      }),
    ]);

    expect(textResult).toMatchObject({
      ok: true,
      value: { id: "doc_parallel_text" },
    });

    expect(results.filter((result) => (
      !result.ok && result.error.code === "PROCESSING_BUSY"
    ))).toHaveLength(18);
    expect(results.filter((result) => (
      !result.ok && result.error.code === "CONTENT_TOO_LARGE"
    ))).toHaveLength(vaultLimits.concurrentPdfExtractions);
    expect(performance.now() - startedAt).toBeLessThan(3_000);

    await expect(service().store({
      provenance,
      id: "doc_after_timeout",
      fileName: "after-timeout.pdf",
      mimeType: "application/pdf",
      content: syntheticPdf(["Synthetic capacity recovery."]),
    })).resolves.toMatchObject({ ok: true });
  }, 5_000);

  test("rejects a PDF without extractable text", async () => {
    const result = await service().store({
      provenance,
      fileName: "scan.pdf",
      mimeType: "application/pdf",
      content: syntheticPdf([""]),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "content" },
    });
  });

  test("rejects a PDF above the page limit", async () => {
    const result = await service().store({
      provenance,
      fileName: "too-many-pages.pdf",
      mimeType: "application/pdf",
      content: syntheticPdf(
        Array.from(
          { length: vaultLimits.pdfPages + 1 },
          (_, index) => `Synthetic page ${index + 1}.`,
        ),
      ),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "CONTENT_TOO_LARGE", field: "content" },
    });
  });

  test("rejects extracted PDF text above its character limit", async () => {
    const result = await service().store({
      provenance,
      fileName: "too-much-text.pdf",
      mimeType: "application/pdf",
      content: syntheticPdf(
        Array.from(
          { length: vaultLimits.pdfPages },
          () => "a".repeat(
            Math.ceil(vaultLimits.extractedTextCharacters / vaultLimits.pdfPages) + 1,
          ),
        ),
      ),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "CONTENT_TOO_LARGE", field: "content" },
    });
  });

  test("rejects an encrypted PDF before storage", async () => {
    const storage = new InMemoryDocumentStorage();
    const create = vi.spyOn(storage, "create");

    const result = await service(storage).store({
      provenance,
      fileName: "encrypted.pdf",
      mimeType: "application/pdf",
      content: syntheticEncryptedPdf("Synthetic encrypted text."),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "content" },
    });
    expect(create).not.toHaveBeenCalled();
  });

  test("accepts an unencrypted PDF whose XMP metadata stream is malformed", async () => {
    const result = await service(new InMemoryDocumentStorage()).store({
      provenance,
      fileName: "bad-xmp.pdf",
      mimeType: "application/pdf",
      content: syntheticPdf(["Synthetic metadata text."], {
        malformedMetadata: true,
      }),
    });

    expect(result).toMatchObject({ ok: true });
  });

  test("rejects an owner-password PDF that opens without a password", async () => {
    const storage = new InMemoryDocumentStorage();
    const create = vi.spyOn(storage, "create");

    const result = await service(storage).store({
      provenance,
      fileName: "owner-only.pdf",
      mimeType: "application/pdf",
      content: syntheticOwnerPasswordPdf("Synthetic owner-only text."),
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "content" },
    });
    expect(create).not.toHaveBeenCalled();
  });

  test.each([
    ["corrupt", new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<< broken")],
    ["page-limit", syntheticPdf(Array.from(
      { length: vaultLimits.pdfPages + 1 },
      (_, index) => `Synthetic page ${index + 1}.`,
    ))],
  ])("rejects a %s PDF before storage", async (_name, content) => {
    const storage = new InMemoryDocumentStorage();
    const create = vi.spyOn(storage, "create");

    const result = await service(storage).store({
      provenance,
      fileName: "rejected.pdf",
      mimeType: "application/pdf",
      content,
    });

    expect(result.ok).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });
});
