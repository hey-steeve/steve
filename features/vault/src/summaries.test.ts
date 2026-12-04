import { describe, expect, test, vi } from "vitest";
import { findDiagnosticPhrase } from "@steve/shared";
import {
  InMemoryDocumentStorage,
  ScriptedSummarizer,
  createVault,
  factualSummaryRules,
  vaultLimits,
  type DocumentStorage,
  type FactualSummaryProvider,
  type StoredDocument,
  type VaultDependencies,
  type VaultDocumentInput,
} from "./index.ts";

const text =
  "Consultation on 12 November. A blood test is requested before the next appointment.";
const evidence = "A blood test is requested before the next appointment.";
const encoder = new TextEncoder();
const textDigest = "4f25a2321409a076fa7de1a34bfb5bcbfdaec7e19266ca4778d326cd538461b0";
const firstText = "Synthetic document alpha with a scheduled follow-up.";
const firstDigest = "03ef9502873a85b97a2c10dcb3a94296870be7b44487d804206ba7a8082a3564";
const revisedText = "Synthetic document alpha with a revised follow-up.";
const provenance = { kind: "synthetic-upload", sourceId: "fixture_upload" } as const;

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
    provenance,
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
    contentDigest: textDigest,
    metadata: {
      title: "Consultation note",
      source: "synthetic fixture",
      documentDate: "2026-11-12",
    },
    provenance,
    storedAt: "2026-11-23T20:00:00.000Z",
    ...overrides,
  };
}

function provider(output: unknown = {
  assertions: [{
    text: "The note requests a blood test before the next appointment.",
    evidence: [evidence],
  }],
}): FactualSummaryProvider {
  return { summarize: vi.fn(async () => output) };
}

function dependencies(
  overrides: Partial<VaultDependencies> = {},
): VaultDependencies {
  return {
    storage: new InMemoryDocumentStorage(),
    summarizer: provider(),
    generateId: () => "doc_generated",
    now: () => new Date("2026-11-23T20:00:00.000Z"),
    ...overrides,
  };
}

function libraryInput(id: string, content = firstText): VaultDocumentInput {
  return {
    id,
    fileName: `${id}.txt`,
    mimeType: "text/plain",
    content: encoder.encode(content),
    metadata: { title: `Title ${id}`, source: "synthetic fixture" },
    provenance,
  };
}

function service(
  storage: DocumentStorage = new InMemoryDocumentStorage(),
  summarizer: FactualSummaryProvider = libraryProvider(),
) {
  let clock = 0;
  return createVault({
    storage,
    summarizer,
    generateId: () => "doc_generated",
    now: () => new Date(Date.UTC(2026, 10, 26, 12, 0, clock++)),
  });
}

function libraryProvider(): FactualSummaryProvider {
  return {
    summarize: vi.fn(async () => ({
      assertions: [{
        text: "The document records a synthetic follow-up.",
        evidence: ["Synthetic document alpha"],
      }],
    })),
  };
}

describe("factual summaries", () => {
  test("stores, retrieves, and factually summarizes a document", async () => {
    const summarizer = provider();
    const service = createVault(dependencies({ summarizer }));

    const stored = await service.store(documentInput());
    const retrieved = await service.get("doc_generated");
    const summary = await service.summarize("doc_generated");

    expect(stored).toEqual({
      ok: true,
      value: {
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
      },
    });
    expect(retrieved).toEqual(stored);
    expect(summary).toEqual({
      ok: true,
      value: {
        documentId: "doc_generated",
        assertions: [{
          text: "The note requests a blood test before the next appointment.",
          evidence: [evidence],
        }],
        generatedAt: "2026-11-23T20:00:00.000Z",
      },
    });
    expect(summarizer.summarize).toHaveBeenCalledWith({
      document: {
        id: "doc_generated",
        fileName: "consultation-note.md",
        mimeType: "text/markdown",
        text,
      },
      rules: factualSummaryRules,
    });
  });

  test("returns multiple assertions with their own source evidence", async () => {
    const firstEvidence = "Consultation on 12 November.";
    const summarizer = provider({
      assertions: [
        { text: "The consultation is dated 12 November.", evidence: [firstEvidence] },
        {
          text: "The note requests a blood test before the next appointment.",
          evidence: [evidence],
        },
      ],
    });
    const service = createVault(dependencies({ summarizer }));
    await service.store(documentInput());

    const result = await service.summarize("doc_generated");

    expect(result).toMatchObject({
      ok: true,
      value: {
        assertions: [
          { text: "The consultation is dated 12 November.", evidence: [firstEvidence] },
          {
            text: "The note requests a blood test before the next appointment.",
            evidence: [evidence],
          },
        ],
      },
    });
  });
});

describe("summary validation boundaries", () => {
  async function summarizeOutput(source: string, output: unknown) {
    const service = createVault(dependencies({ summarizer: provider(output) }));
    await service.store(documentInput({ content: encoder.encode(source) }));
    return service.summarize("doc_generated");
  }

  test("accepts the maximum assertion and evidence counts", async () => {
    const excerpts = Array.from(
      { length: vaultLimits.summaryAssertions },
      (_, assertionIndex) => Array.from(
        { length: vaultLimits.evidencePerAssertion },
        (_, evidenceIndex) => `Evidence ${assertionIndex}-${evidenceIndex}.`,
      ),
    );
    const assertions = excerpts.map((items, index) => ({
      text: `Assertion ${index}.`,
      evidence: items,
    }));

    const result = await summarizeOutput(excerpts.flat().join(" "), { assertions });

    expect(result).toMatchObject({ ok: true, value: { assertions } });
  });

  test("rejects one assertion or evidence item over the limits", async () => {
    const tooManyAssertions = Array.from(
      { length: vaultLimits.summaryAssertions + 1 },
      (_, index) => ({ text: `Assertion ${index}.`, evidence: [evidence] }),
    );
    const evidenceItems = Array.from(
      { length: vaultLimits.evidencePerAssertion + 1 },
      (_, index) => `Evidence item ${index}.`,
    );

    const assertionResult = await summarizeOutput(text, {
      assertions: tooManyAssertions,
    });
    const evidenceResult = await summarizeOutput(evidenceItems.join(" "), {
      assertions: [{ text: "Fact.", evidence: evidenceItems }],
    });

    expect(assertionResult).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
    expect(evidenceResult).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
  });

  test("accepts exact assertion and evidence lengths", async () => {
    const assertion = "a".repeat(vaultLimits.assertionCharacters);
    const excerpt = "e".repeat(vaultLimits.evidenceCharacters);

    const result = await summarizeOutput(excerpt, {
      assertions: [{ text: assertion, evidence: [excerpt] }],
    });

    expect(result).toMatchObject({
      ok: true,
      value: { assertions: [{ text: assertion, evidence: [excerpt] }] },
    });
  });

  test("rejects assertion and evidence lengths one over the limits", async () => {
    const longAssertion = "a".repeat(vaultLimits.assertionCharacters + 1);
    const longEvidence = "e".repeat(vaultLimits.evidenceCharacters + 1);

    const assertionResult = await summarizeOutput(evidence, {
      assertions: [{ text: longAssertion, evidence: [evidence] }],
    });
    const evidenceResult = await summarizeOutput(longEvidence, {
      assertions: [{ text: "Fact.", evidence: [longEvidence] }],
    });

    expect(assertionResult).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
    expect(evidenceResult).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
  });

  test("requires a meaningful eight-character evidence anchor", async () => {
    const exact = "abc12345";
    const short = "abc1234";
    const punctuation = "........";
    const source = `${exact} ${short} ${punctuation}`;

    const accepted = await summarizeOutput(source, {
      assertions: [{ text: "Fact.", evidence: [`  ${exact}  `] }],
    });
    const shortResult = await summarizeOutput(source, {
      assertions: [{ text: "Fact.", evidence: [short] }],
    });
    const punctuationResult = await summarizeOutput(source, {
      assertions: [{ text: "Fact.", evidence: [punctuation] }],
    });

    expect(accepted).toMatchObject({
      ok: true,
      value: { assertions: [{ evidence: [exact] }] },
    });
    expect(shortResult).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
    expect(punctuationResult).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
  });

  test("accepts a verbatim multi-line evidence excerpt", async () => {
    const excerpt = "Line one\nLine two";

    const result = await summarizeOutput(excerpt, {
      assertions: [{ text: "The document has two lines.", evidence: [excerpt] }],
    });

    expect(result).toMatchObject({
      ok: true,
      value: { assertions: [{ evidence: [excerpt] }] },
    });
  });
});

describe("untrusted summary output", () => {
  test("contains hostile summary objects and properties", async () => {
    const hostileObject = new Proxy({}, {
      ownKeys() {
        throw new Error("hostile summary object");
      },
    });
    const hostileProperty = Object.defineProperty({}, "assertions", {
      enumerable: true,
      get() {
        throw new Error("hostile summary property");
      },
    });
    const outputs = [
      hostileObject,
      hostileProperty,
    ];

    for (const output of outputs) {
      const service = createVault(dependencies({ summarizer: provider(output) }));
      await service.store(documentInput());

      const result = await service.summarize("doc_generated");

      expect(result).toEqual({
        ok: false,
        error: {
          code: "INVALID_SUMMARY",
          message: "Summary provider returned an invalid result.",
        },
      });
    }
  });

  test("ignores custom iterators and snapshots indexed arrays", async () => {
    const indexedEvidence = [evidence];
    Object.defineProperty(indexedEvidence, Symbol.iterator, {
      value: function* emptyEvidenceIterator() {
        return undefined;
      },
    });
    const indexedAssertions = [{ text: "Fact.", evidence: indexedEvidence }];
    Object.defineProperty(indexedAssertions, Symbol.iterator, {
      value: function* emptyAssertionIterator() {
        return undefined;
      },
    });
    const service = createVault(
      dependencies({ summarizer: provider({ assertions: indexedAssertions }) }),
    );
    await service.store(documentInput());

    const result = await service.summarize("doc_generated");

    expect(result).toMatchObject({
      ok: true,
      value: { assertions: [{ text: "Fact.", evidence: [evidence] }] },
    });
  });

  test("rejects sparse arrays even when a custom iterator yields values", async () => {
    const sparseAssertions: unknown[] = [];
    sparseAssertions.length = 1;
    Object.defineProperty(sparseAssertions, Symbol.iterator, {
      value: function* customIterator() {
        yield { text: "Fact.", evidence: [evidence] };
      },
    });
    const service = createVault(
      dependencies({ summarizer: provider({ assertions: sparseAssertions }) }),
    );
    await service.store(documentInput());

    const result = await service.summarize("doc_generated");

    expect(result).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
  });

  test("snapshots changing summary getters once", async () => {
    let assertionsReads = 0;
    let textReads = 0;
    let evidenceReads = 0;
    const assertion = Object.defineProperty({}, "text", {
      enumerable: true,
      get() {
        textReads += 1;
        return textReads === 1 ? "Fact." : "Changed fact.";
      },
    });
    Object.defineProperty(assertion, "evidence", {
      enumerable: true,
      get() {
        evidenceReads += 1;
        return evidenceReads === 1 ? [evidence] : [];
      },
    });
    const output = Object.defineProperty({}, "assertions", {
      enumerable: true,
      get() {
        assertionsReads += 1;
        return assertionsReads === 1 ? [assertion] : [];
      },
    });
    const service = createVault(dependencies({ summarizer: provider(output) }));
    await service.store(documentInput());

    const result = await service.summarize("doc_generated");

    expect(result).toMatchObject({
      ok: true,
      value: { assertions: [{ text: "Fact.", evidence: [evidence] }] },
    });
    expect({ assertionsReads, textReads, evidenceReads }).toEqual({
      assertionsReads: 1,
      textReads: 1,
      evidenceReads: 1,
    });
  });

  test.each([
    ["null", null],
    ["unknown field", {
      assertions: [{ text: "Fact.", evidence: [evidence] }],
      extra: true,
    }],
    ["blank assertion", { assertions: [{ text: " ", evidence: [evidence] }] }],
    [
      "long assertion",
      {
        assertions: [{
          text: "s".repeat(vaultLimits.assertionCharacters + 1),
          evidence: [evidence],
        }],
      },
    ],
    ["no assertions", { assertions: [] }],
    ["no evidence", { assertions: [{ text: "Fact.", evidence: [] }] }],
    ["invented evidence", {
      assertions: [{ text: "Fact.", evidence: ["Not in the source."] }],
    }],
    ["duplicate evidence", {
      assertions: [{ text: "Fact.", evidence: [evidence, evidence] }],
    }],
    ["evidence reused by another assertion", {
      assertions: [
        { text: "First fact.", evidence: [evidence] },
        { text: "Second fact.", evidence: [evidence] },
      ],
    }],
    ["duplicate assertion text", {
      assertions: [
        { text: "Same fact.", evidence: ["Consultation on 12 November."] },
        { text: "Same fact.", evidence: [evidence] },
      ],
    }],
    ["unknown assertion field", {
      assertions: [{ text: "Fact.", evidence: [evidence], confidence: 1 }],
    }],
  ])("rejects %s", async (_name, output) => {
    const service = createVault(dependencies({ summarizer: provider(output) }));
    await service.store(documentInput());

    const result = await service.summarize("doc_generated");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "INVALID_SUMMARY",
        message: "Summary provider returned an invalid result.",
      },
    });
  });

  test("maps provider exceptions without leaking contents", async () => {
    const summarizer: FactualSummaryProvider = {
      summarize: vi.fn(async (request) => {
        throw new Error(`provider rejected ${request.document.text}`);
      }),
    };
    const service = createVault(dependencies({ summarizer }));
    await service.store(documentInput());

    const result = await service.summarize("doc_generated");

    expect(result).toEqual({
      ok: false,
      error: {
        code: "SUMMARIZATION_FAILURE",
        message: "Document summarization failed.",
      },
    });
    expect(JSON.stringify(result)).not.toContain(text);
  });
});


describe("summary cache", () => {
  test("coalesces concurrent requests and returns defensive cached copies", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const summarizer: FactualSummaryProvider = {
      summarize: vi.fn(async () => {
        await gate;
        return {
          assertions: [{
            text: "The document records a synthetic follow-up.",
            evidence: ["Synthetic document alpha"],
          }],
        };
      }),
    };
    const vault = service(new InMemoryDocumentStorage(), summarizer);
    await vault.store(libraryInput("doc_alpha"));

    const pending = [
      vault.summarize("doc_alpha"),
      vault.summarize("doc_alpha"),
      vault.summarize("doc_alpha"),
    ];
    await vi.waitFor(() => {
      expect(summarizer.summarize).toHaveBeenCalledTimes(1);
    });
    release();
    const results = await Promise.all(pending);
    const cached = await vault.summarize("doc_alpha");

    expect(results.every((result) => result.ok)).toBe(true);
    expect(cached).toMatchObject({ ok: true });
    expect(summarizer.summarize).toHaveBeenCalledTimes(1);
    if (!cached.ok) {
      throw new Error("cached summary fixture failed");
    }
    Reflect.set(cached.value.assertions[0] ?? {}, "text", "Changed");
    await expect(vault.summarize("doc_alpha")).resolves.toMatchObject({
      ok: true,
      value: {
        assertions: [{
          text: "The document records a synthetic follow-up.",
        }],
      },
    });
  });

  test("does not retain an in-flight summary after deletion", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const summarizer: FactualSummaryProvider = {
      summarize: vi.fn(async () => {
        await gate;
        return {
          assertions: [{
            text: "The document records a synthetic follow-up.",
            evidence: ["Synthetic document alpha"],
          }],
        };
      }),
    };
    const vault = service(new InMemoryDocumentStorage(), summarizer);
    await vault.store(libraryInput("doc_alpha"));
    const pending = vault.summarize("doc_alpha");
    await vi.waitFor(() => {
      expect(summarizer.summarize).toHaveBeenCalledTimes(1);
    });

    await vault.delete("doc_alpha");
    release();
    await pending;
    await vault.store(libraryInput("doc_alpha"));
    await vault.summarize("doc_alpha");

    expect(summarizer.summarize).toHaveBeenCalledTimes(2);
  });

  test("does not join an old in-flight summary after delete and re-store", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const oldText = "The old pending summary.";
    const newText = "The new document summary.";
    const reply = (summary: string) => ({
      assertions: [{ text: summary, evidence: ["Synthetic document alpha"] }],
    });
    const summarizer: FactualSummaryProvider = {
      summarize: vi.fn()
        .mockImplementationOnce(async () => {
          await gate;
          return reply(oldText);
        })
        .mockImplementation(async () => reply(newText)),
    };
    const vault = service(new InMemoryDocumentStorage(), summarizer);
    await vault.store(libraryInput("doc_alpha"));
    const pending = vault.summarize("doc_alpha");
    await vi.waitFor(() => {
      expect(summarizer.summarize).toHaveBeenCalledTimes(1);
    });

    await vault.delete("doc_alpha");
    await vault.store(libraryInput("doc_alpha"));
    const fresh = await vault.summarize("doc_alpha");
    release();
    await pending;

    expect(summarizer.summarize).toHaveBeenCalledTimes(2);
    expect(fresh).toMatchObject({
      ok: true,
      value: { assertions: [{ text: newText }] },
    });
    const again = await vault.summarize("doc_alpha");
    expect(again).toMatchObject({
      ok: true,
      value: { assertions: [{ text: newText }] },
    });
    expect(summarizer.summarize).toHaveBeenCalledTimes(2);
  });

  test("does not cache invalid summary output", async () => {
    const summarizer: FactualSummaryProvider = {
      summarize: vi.fn(async () => ({ assertions: [] })),
    };
    const vault = service(new InMemoryDocumentStorage(), summarizer);
    await vault.store(libraryInput("doc_alpha"));

    const first = await vault.summarize("doc_alpha");
    const second = await vault.summarize("doc_alpha");

    expect(first).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
    expect(second).toMatchObject({
      ok: false,
      error: { code: "INVALID_SUMMARY" },
    });
    expect(summarizer.summarize).toHaveBeenCalledTimes(2);
  });
});


describe("absent summarizer", () => {
  test("returns a typed error and keeps the rest of the vault working", async () => {
    const vault = createVault({
      storage: new InMemoryDocumentStorage(),
      generateId: () => "doc_generated",
      now: () => new Date("2026-11-23T20:00:00.000Z"),
    });
    await vault.store(documentInput());

    await expect(vault.summarize("doc_generated")).resolves.toEqual({
      ok: false,
      error: {
        code: "SUMMARIZER_UNAVAILABLE",
        message: "No summarizer is configured.",
      },
    });
    await expect(vault.summarize("")).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_DOCUMENT", field: "id" },
    });
    await expect(vault.summarize("doc_missing")).resolves.toMatchObject({
      ok: false,
      error: { code: "DOCUMENT_NOT_FOUND" },
    });
    await expect(vault.get("doc_generated")).resolves.toMatchObject({ ok: true });
    await expect(vault.list()).resolves.toMatchObject({ ok: true });
    await expect(vault.delete("doc_generated")).resolves.toEqual({
      ok: true,
      value: { id: "doc_generated" },
    });
  });
});

describe("shared diagnostic-phrase check", () => {
  const invalid = {
    ok: false,
    error: {
      code: "INVALID_SUMMARY",
      message: "Summary provider returned an invalid result.",
    },
  };

  test("rejects a flagged assertion and does not cache it", async () => {
    const summarizer = provider({
      assertions: [{
        text: "You have anemia. The report lists it.",
        evidence: [evidence],
      }],
    });
    const vault = createVault(dependencies({ summarizer }));
    await vault.store(documentInput());

    await expect(vault.summarize("doc_generated")).resolves.toEqual(invalid);
    await expect(vault.summarize("doc_generated")).resolves.toEqual(invalid);
    expect(summarizer.summarize).toHaveBeenCalledTimes(2);
  });

  test("rejects a flag in any assertion and a case or punctuation variant", async () => {
    for (const flagged of ["DIAGNOSIS, of x", "Fact. Diagnosed -- with y"]) {
      const vault = createVault(dependencies({
        summarizer: provider({
          assertions: [
            { text: "Fine fact.", evidence: ["Consultation on 12 November."] },
            { text: flagged, evidence: [evidence] },
          ],
        }),
      }));
      await vault.store(documentInput());

      await expect(vault.summarize("doc_generated")).resolves.toEqual(invalid);
    }
  });

  test("accepts high or low wording because only the shared check applies", async () => {
    const vault = createVault(dependencies({
      summarizer: provider({
        assertions: [
          { text: "The report lists a value flagged high.", evidence: ["Consultation on 12 November."] },
          { text: "The report lists a value flagged low.", evidence: [evidence] },
        ],
      }),
    }));
    await vault.store(documentInput());

    await expect(vault.summarize("doc_generated")).resolves.toMatchObject({ ok: true });
  });

  test("scripted summary has zero diagnostic hits and verbatim evidence", async () => {
    const summarizer = new ScriptedSummarizer([{
      documentId: "doc_generated",
      output: {
        assertions: [
          { text: "The consultation is dated 12 November.", evidence: ["Consultation on 12 November."] },
          { text: "The note requests a blood test before the next appointment.", evidence: [evidence] },
        ],
      },
    }]);
    const vault = createVault(dependencies({ summarizer }));
    await vault.store(documentInput());

    const result = await vault.summarize("doc_generated");

    if (!result.ok) {
      throw new Error("scripted summary fixture failed");
    }
    const { assertions } = result.value;
    expect(assertions.length).toBeGreaterThanOrEqual(1);
    expect(assertions.length).toBeLessThanOrEqual(vaultLimits.summaryAssertions);
    for (const assertion of assertions) {
      expect(findDiagnosticPhrase(assertion.text)).toBeUndefined();
      expect(assertion.evidence.length).toBeGreaterThanOrEqual(1);
      expect(assertion.evidence.length).toBeLessThanOrEqual(vaultLimits.evidencePerAssertion);
      for (const excerpt of assertion.evidence) {
        expect(text.includes(excerpt)).toBe(true);
      }
    }
  });
});

describe("summary cache digest", () => {
  test("does not return a cached summary for a different content digest", async () => {
    const summarizer = libraryProvider();
    const stored = [storedDocument({
      id: "doc_alpha",
      fileName: "doc_alpha.txt",
      mimeType: "text/plain",
      sizeBytes: encoder.encode(firstText).byteLength,
      content: encoder.encode(firstText),
      extractedText: firstText,
      contentDigest: firstDigest,
    })];
    const storage: DocumentStorage = {
      create: vi.fn(async () => "created" as const),
      get: vi.fn(async () => stored[0] ?? null),
      list: vi.fn(async () => []),
      delete: vi.fn(async () => "deleted" as const),
    };
    const vault = service(storage, summarizer);

    await vault.summarize("doc_alpha");
    await vault.summarize("doc_alpha");
    expect(summarizer.summarize).toHaveBeenCalledTimes(1);

    const content = encoder.encode(revisedText);
    const digest = Array.from(new Uint8Array(
      await globalThis.crypto.subtle.digest("SHA-256", content),
    )).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(digest).not.toBe(firstDigest);
    stored[0] = storedDocument({
      id: "doc_alpha",
      fileName: "doc_alpha.txt",
      mimeType: "text/plain",
      sizeBytes: content.byteLength,
      content,
      extractedText: revisedText,
      contentDigest: digest,
    });
    await vault.summarize("doc_alpha");

    expect(summarizer.summarize).toHaveBeenCalledTimes(2);
  });
});
