import { describe, expect, it } from "vitest";
import {
  documentProvenanceKinds,
  supportedDocumentMimeTypes,
  vaultLimits,
} from "./contracts.ts";

describe("vault contracts", () => {
  it("lists the provenance kinds in order", () => {
    expect([...documentProvenanceKinds]).toEqual([
      "profile-fixture",
      "inbox-attachment",
      "synthetic-upload",
    ]);
  });

  it("lists the supported MIME types", () => {
    expect([...supportedDocumentMimeTypes]).toEqual([
      "text/plain",
      "text/markdown",
      "application/pdf",
    ]);
  });

  it("pins the limits", () => {
    expect(vaultLimits).toEqual({
      documentIdCharacters: 64,
      fileNameCharacters: 255,
      contentBytes: 1_048_576,
      pdfPages: 50,
      extractedTextCharacters: 100_000,
      concurrentPdfExtractions: 2,
      listedDocuments: 500,
      metadataTitleCharacters: 200,
      metadataSourceCharacters: 100,
      summaryAssertions: 8,
      assertionCharacters: 500,
      evidencePerAssertion: 4,
      evidenceMinimumCharacters: 8,
      evidenceCharacters: 500,
    });
  });
});
