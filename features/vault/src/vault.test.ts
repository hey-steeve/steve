import { describe, expect, test, vi } from "vitest";
import {
  InMemoryDocumentStorage,
  createVault,
  supportedDocumentMimeTypes,
  vaultLimits,
  type DocumentStorage,
  type StoredDocument,
  type VaultDependencies,
  type VaultDocumentInput,
} from "./index.ts";

const text =
  "Consultation on 12 November. A blood test is requested before the next appointment.";
const encoder = new TextEncoder();

function documentInput(
  overrides: Partial<VaultDocumentInput> = {},
): VaultDocumentInput {
  return {
    fileName: "consultation-note.md",
    mimeType: "text/markdown",
    content: encoder.encode(text),
    metadata: {
      title: "Consultation note",
      source: "synthetic fixture",
      documentDate: "2026-11-12",
    },
    provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
    ...overrides,
  };
}

function storedDocument(
  overrides: Partial<StoredDocument> = {},
): StoredDocument {
  return {
    id: "doc_generated",
    fileName: "consultation-note.md",
    mimeType: "text/markdown",
    sizeBytes: encoder.encode(text).byteLength,
    content: encoder.encode(text),
    extractedText: text,
    contentDigest: "4f25a2321409a076fa7de1a34bfb5bcbfdaec7e19266ca4778d326cd538461b0",
    metadata: {
      title: "Consultation note",
      source: "synthetic fixture",
      documentDate: "2026-11-12",
    },
    provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
    storedAt: "2026-11-23T20:00:00.000Z",
    ...overrides,
  };
}

function dependencies(
  overrides: Partial<VaultDependencies> = {},
): VaultDependencies {
  return {
    storage: new InMemoryDocumentStorage(),
    generateId: () => "doc_generated",
    now: () => new Date("2026-11-23T20:00:00.000Z"),
    ...overrides,
  };
}

describe("Vault document lifecycle", () => {
  test("keeps exported validation limits immutable", () => {
    expect(Object.isFrozen(supportedDocumentMimeTypes)).toBe(true);
    expect(Object.isFrozen(vaultLimits)).toBe(true);
  });

  test("stores and retrieves a document", async () => {
    const service = createVault(dependencies());

    const stored = await service.store(documentInput());
    const retrieved = await service.get("doc_generated");

    expect(stored).toEqual({
      ok: true,
      value: storedDocument(),
    });
    expect(retrieved).toEqual(stored);
  });

  test("works without a summarizer dependency", async () => {
    const service = createVault({
      storage: new InMemoryDocumentStorage(),
      generateId: () => "doc_generated",
      now: () => new Date("2026-11-23T20:00:00.000Z"),
    });

    await expect(service.store(documentInput())).resolves.toMatchObject({
      ok: true,
    });
    await expect(service.list()).resolves.toMatchObject({ ok: true });
  });

  test("keeps a provided stable identifier without generating another", async () => {
    const generateId = vi.fn(() => "doc_unused");
    const service = createVault(dependencies({ generateId }));

    const result = await service.store(documentInput({ id: "doc_supplied" }));

    expect(result).toMatchObject({ ok: true, value: { id: "doc_supplied" } });
    expect(generateId).not.toHaveBeenCalled();
  });

  test("rejects duplicate state without replacing the first document", async () => {
    const service = createVault(dependencies());
    await service.store(documentInput({ id: "doc_duplicate" }));

    const duplicate = await service.store(
      documentInput({
        id: "doc_duplicate",
        content: encoder.encode("A different synthetic document."),
      }),
    );
    const retrieved = await service.get("doc_duplicate");

    expect(duplicate).toEqual({
      ok: false,
      error: {
        code: "DUPLICATE_DOCUMENT",
        message: "A document with this identifier already exists.",
      },
    });
    expect(retrieved).toMatchObject({
      ok: true,
      value: { content: encoder.encode(text) },
    });
  });

  test("does not expose mutable stored state", async () => {
    const mutableInput = documentInput({ id: "doc_immutable" });
    const service = createVault(dependencies());
    const stored = await service.store(mutableInput);
    if (!stored.ok) {
      throw new Error("fixture did not store");
    }

    mutableInput.content[0] = 88;
    stored.value.content[1] = 88;
    Reflect.set(stored.value.metadata, "title", "Changed");
    const retrieved = await service.get("doc_immutable");
    if (!retrieved.ok) {
      throw new Error("fixture was not retrieved");
    }
    retrieved.value.content[2] = 88;
    const again = await service.get("doc_immutable");

    expect(again).toMatchObject({
      ok: true,
      value: {
        content: encoder.encode(text),
        metadata: { title: "Consultation note" },
      },
    });
  });

  test("returns explicit lookup errors before calling storage", async () => {
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => null),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const service = createVault(dependencies({ storage }));

    const invalid = await service.get("../private");
    const missing = await service.get("doc_missing");

    expect(invalid).toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "id" },
    });
    expect(missing).toEqual({
      ok: false,
      error: { code: "DOCUMENT_NOT_FOUND", message: "Document was not found." },
    });
    expect(storage.get).toHaveBeenCalledTimes(1);
  });
});

describe("input provenance", () => {
  test.each(["profile-fixture", "inbox-attachment", "synthetic-upload"] as const)(
    "carries %s provenance into stored, retrieved and listed documents",
    async (kind) => {
      const provenance = { kind, sourceId: "source_1" };
      const service = createVault(dependencies());

      const stored = await service.store(documentInput({ provenance }));
      const retrieved = await service.get("doc_generated");
      const listed = await service.list();

      expect(stored).toMatchObject({ ok: true, value: { provenance } });
      expect(retrieved).toMatchObject({ ok: true, value: { provenance } });
      expect(listed).toMatchObject({ ok: true, value: [{ provenance }] });
      for (const result of [stored, retrieved]) {
        expect(result.ok && result.value.provenance).not.toBe(provenance);
      }
    },
  );

  test.each([
    ["missing", undefined],
    ["unknown kind", { kind: "email", sourceId: "x" }],
    ["non-record", "synthetic-upload"],
    ["array", ["synthetic-upload", "x"]],
    ["extra key", { kind: "synthetic-upload", sourceId: "x", extra: 1 }],
  ])("rejects %s provenance before storage", async (_name, provenance) => {
    const storage = new InMemoryDocumentStorage();
    const create = vi.spyOn(storage, "create");
    const service = createVault(dependencies({ storage }));

    const input = documentInput();
    Reflect.set(input, "provenance", provenance);
    const result = await service.store(input);

    expect(result).toEqual({
      ok: false,
      error: {
        code: "INVALID_DOCUMENT",
        message: "Document provenance is invalid.",
        field: "provenance",
      },
    });
    expect(create).not.toHaveBeenCalled();
  });

  test("reads a changing provenance getter once", async () => {
    const input = documentInput();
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
    const service = createVault(dependencies());

    const result = await service.store(input);

    expect(result).toMatchObject({
      ok: true,
      value: { provenance: { kind: "profile-fixture", sourceId: "first" } },
    });
    expect(reads).toBe(1);
  });
});

describe("document count cap", () => {
  test("reports a full store, keeps duplicates specific, and frees a slot on delete", async () => {
    const storage = new InMemoryDocumentStorage();
    const service = createVault(dependencies({ storage }));
    for (let index = 0; index < vaultLimits.listedDocuments; index += 1) {
      const stored = await service.store(documentInput({
        id: `doc_${index}`,
        content: encoder.encode(`Synthetic document ${index}.`),
      }));
      expect(stored.ok).toBe(true);
    }
    const fresh = (id: string) => documentInput({
      id,
      content: encoder.encode(`Synthetic fresh ${id}.`),
    });

    await expect(service.store(fresh("doc_extra"))).resolves.toEqual({
      ok: false,
      error: { code: "CONTENT_TOO_LARGE", message: "Document storage is full." },
    });
    await expect(
      service.store({ ...fresh("doc_0") }),
    ).resolves.toMatchObject({ ok: false, error: { code: "DUPLICATE_DOCUMENT" } });
    await expect(
      service.store(documentInput({
        id: "doc_copy",
        content: encoder.encode("Synthetic document 1."),
      })),
    ).resolves.toMatchObject({ ok: false, error: { code: "DUPLICATE_CONTENT" } });

    await expect(service.delete("doc_0")).resolves.toMatchObject({ ok: true });
    await expect(service.store(fresh("doc_extra"))).resolves.toMatchObject({
      ok: true,
    });
  });
});

describe("stored content integrity", () => {
  test("rejects invalid input before storage", async () => {
    const storage = new InMemoryDocumentStorage();
    const create = vi.spyOn(storage, "create");
    const service = createVault(dependencies({ storage }));

    const result = await service.store(documentInput({ fileName: "../secret" }));

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "fileName" },
    });
    expect(create).not.toHaveBeenCalled();
  });

  test("rejects PDF input without a PDF header before storage", async () => {
    const storage = new InMemoryDocumentStorage();
    const create = vi.spyOn(storage, "create");
    const service = createVault(dependencies({ storage }));

    const result = await service.store(
      documentInput({ mimeType: "application/pdf" }),
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "INVALID_DOCUMENT",
        message: "Document content is not a valid PDF.",
        field: "content",
      },
    });
    expect(create).not.toHaveBeenCalled();
  });

  test("rejects content that is not strict UTF-8", async () => {
    const service = createVault(dependencies());

    const result = await service.store(
      documentInput({ content: new Uint8Array([0xff, 0xfe, 0x41]) }),
    );

    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_DOCUMENT" } });
  });
});

describe("dependency failures", () => {
  test("contains hostile input getters and proxies", async () => {
    const hostileGetter = Object.defineProperty(documentInput(), "id", {
      get() {
        throw new Error("hostile input getter");
      },
    });
    const hostileProxy = new Proxy(documentInput(), {
      ownKeys() {
        throw new Error("hostile input proxy");
      },
    });
    const service = createVault(dependencies());

    const getterResult = await service.store(hostileGetter);
    const proxyResult = await service.store(hostileProxy);

    expect(getterResult).toEqual({
      ok: false,
      error: { code: "INVALID_DOCUMENT", message: "Document input is invalid." },
    });
    expect(proxyResult).toEqual({
      ok: false,
      error: { code: "INVALID_DOCUMENT", message: "Document input is invalid." },
    });
  });

  test("snapshots changing document and metadata getters once", async () => {
    const document = documentInput();
    const metadata = {
      source: "synthetic fixture",
      documentDate: "2026-11-12",
    };
    let idReads = 0;
    let fileNameReads = 0;
    let mimeTypeReads = 0;
    let contentReads = 0;
    let titleReads = 0;
    Object.defineProperty(document, "id", {
      enumerable: true,
      get() {
        idReads += 1;
        return idReads === 1 ? undefined : "doc_changed";
      },
    });
    Object.defineProperty(document, "fileName", {
      enumerable: true,
      get() {
        fileNameReads += 1;
        return fileNameReads === 1 ? "safe-note.txt" : "../secret";
      },
    });
    Object.defineProperty(document, "mimeType", {
      enumerable: true,
      get() {
        mimeTypeReads += 1;
        return mimeTypeReads === 1 ? "text/plain" : "application/pdf";
      },
    });
    Object.defineProperty(document, "content", {
      enumerable: true,
      get() {
        contentReads += 1;
        return contentReads === 1
          ? encoder.encode("Synthetic safe content.")
          : new Uint8Array(vaultLimits.contentBytes + 1).fill(65);
      },
    });
    Object.defineProperty(metadata, "title", {
      enumerable: true,
      get() {
        titleReads += 1;
        return titleReads === 1 ? "Safe title" : "Changed title";
      },
    });
    Object.defineProperty(document, "metadata", {
      enumerable: true,
      value: metadata,
    });
    const service = createVault(dependencies());

    const result = await service.store(document);

    expect(result).toMatchObject({
      ok: true,
      value: {
        id: "doc_generated",
        fileName: "safe-note.txt",
        mimeType: "text/plain",
        content: encoder.encode("Synthetic safe content."),
        metadata: { title: "Safe title" },
      },
    });
    expect({ idReads, fileNameReads, mimeTypeReads, contentReads, titleReads }).toEqual({
      idReads: 1,
      fileNameReads: 1,
      mimeTypeReads: 1,
      contentReads: 1,
      titleReads: 1,
    });
  });

  test("contains hostile records returned by storage", async () => {
    const hostileRecord = new Proxy(storedDocument(), {
      ownKeys() {
        throw new Error("hostile storage record");
      },
    });
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => hostileRecord),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const service = createVault(dependencies({ storage }));

    const result = await service.get("doc_generated");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "STORAGE_FAILURE",
        message: "Document storage returned invalid data.",
      },
    });
  });

  test("snapshots changing storage getters once", async () => {
    const record = storedDocument();
    let idReads = 0;
    let fileNameReads = 0;
    Object.defineProperty(record, "id", {
      enumerable: true,
      get() {
        idReads += 1;
        return idReads === 1 ? "doc_generated" : "doc_changed";
      },
    });
    Object.defineProperty(record, "fileName", {
      enumerable: true,
      get() {
        fileNameReads += 1;
        return fileNameReads === 1 ? "safe-note.txt" : "../secret";
      },
    });
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => record),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const service = createVault(dependencies({ storage }));

    const result = await service.get("doc_generated");

    expect(result).toMatchObject({
      ok: true,
      value: { id: "doc_generated", fileName: "safe-note.txt" },
    });
    expect({ idReads, fileNameReads }).toEqual({ idReads: 1, fileNameReads: 1 });
  });

  test("rejects a storage record for a different identifier", async () => {
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => storedDocument({ id: "doc_other" })),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const service = createVault(dependencies({ storage }));

    const result = await service.get("doc_generated");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "STORAGE_FAILURE",
        message: "Document storage returned invalid data.",
      },
    });
  });

  test("maps storage exceptions without leaking document content", async () => {
    const storage: DocumentStorage = {
      create: vi.fn(async () => {
        throw new Error(`database rejected ${text}`);
      }),
      get: vi.fn(async () => {
        throw new Error(`database returned ${text}`);
      }),
      list: vi.fn(async () => {
        throw new Error(`database listed ${text}`);
      }),
      delete: vi.fn(async () => {
        throw new Error(`database deleted ${text}`);
      }),
    };
    const service = createVault(dependencies({ storage }));

    const storeResult = await service.store(documentInput());
    const getResult = await service.get("doc_generated");
    const serialized = JSON.stringify([storeResult, getResult]);

    expect(storeResult).toMatchObject({
      ok: false,
      error: { code: "STORAGE_FAILURE" },
    });
    expect(getResult).toMatchObject({
      ok: false,
      error: { code: "STORAGE_FAILURE" },
    });
    expect(serialized).not.toContain(text);
  });

  test("rejects malformed data returned by a storage adapter", async () => {
    const malformed: StoredDocument = {
      id: "doc_generated",
      fileName: "note.txt",
      mimeType: "text/plain",
      sizeBytes: 999,
      content: encoder.encode("short"),
      extractedText: "short",
      contentDigest: "f9b0078b5df596d2ea19010c001bbd009e651de2c57e8fb7e355f31eb9d3f739",
      metadata: {},
      provenance: { kind: "synthetic-upload", sourceId: "fixture_upload" },
      storedAt: "not-a-date",
    };
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => malformed),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const service = createVault(dependencies({ storage }));

    const result = await service.get("doc_generated");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "STORAGE_FAILURE",
        message: "Document storage returned invalid data.",
      },
    });
  });

  test("rejects invalid storage outcomes", async () => {
    const validStorage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => null),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "not-found" as const),
    };
    const storage = new Proxy(validStorage, {
      get(target, property, receiver) {
        if (property === "create") {
          return async () => "unexpected";
        }
        return Reflect.get(target, property, receiver);
      },
    });
    const service = createVault(dependencies({ storage }));

    const result = await service.store(documentInput());

    expect(result).toMatchObject({
      ok: false,
      error: { code: "STORAGE_FAILURE" },
    });
  });

  test("maps identifier and clock failures explicitly", async () => {
    const idFailure = createVault(
      dependencies({
        generateId: () => {
          throw new Error("random source failed");
        },
      }),
    );
    const clockFailure = createVault(
      dependencies({ now: () => new Date(Number.NaN) }),
    );

    await expect(idFailure.store(documentInput())).resolves.toMatchObject({
      ok: false,
      error: { code: "DEPENDENCY_FAILURE" },
    });
    await expect(clockFailure.store(documentInput())).resolves.toMatchObject({
      ok: false,
      error: { code: "DEPENDENCY_FAILURE" },
    });
  });
});

