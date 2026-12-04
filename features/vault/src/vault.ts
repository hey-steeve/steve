import {
  vaultLimits,
  type DocumentStorageCreateResult,
  type StoredDocument,
  type Vault,
  type VaultDependencies,
  type VaultDocumentInput,
  type VaultError,
  type VaultResult,
} from "./contracts.ts";
import { digestContent } from "./content-digest.ts";
import { copyDocument, copyListItem } from "./document-copy.ts";
import { extractPdfText } from "./document-text.ts";
import {
  validateDocumentInput,
  validateDocumentList,
  validateLookupId,
  validateStoredDocument,
} from "./validation.ts";

function failure<T>(
  code: VaultError["code"],
  message: string,
  field?: string,
): VaultResult<T> {
  const error = field === undefined ? { code, message } : { code, message, field };
  return { ok: false, error };
}

function timestamp(now: () => Date): string | null {
  try {
    const value = now();
    return Number.isNaN(value.valueOf()) ? null : value.toISOString();
  } catch {
    return null;
  }
}

export function createVault(dependencies: VaultDependencies): Vault {
  const storage = dependencies.storage;
  const generateId =
    dependencies.generateId ?? (() => `doc_${globalThis.crypto.randomUUID()}`);
  const now = dependencies.now ?? (() => new Date());
  async function load(id: string): Promise<VaultResult<{
    readonly document: StoredDocument;
  }>> {
    const validId = validateLookupId(id);
    if (!validId.ok) {
      return validId;
    }

    let stored: StoredDocument | null;
    try {
      stored = await storage.get(validId.value);
    } catch {
      return failure("STORAGE_FAILURE", "Document storage failed.");
    }
    if (stored === null) {
      return failure("DOCUMENT_NOT_FOUND", "Document was not found.");
    }
    let validated: ReturnType<typeof validateStoredDocument>;
    try {
      validated = validateStoredDocument(stored);
    } catch {
      return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
    }
    if (!validated.ok || validated.value.document.id !== validId.value) {
      return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
    }
    const digest = await digestContent(validated.value.document.content);
    if (digest === null) {
      return failure("DEPENDENCY_FAILURE", "Document integrity check failed.");
    }
    if (digest !== validated.value.document.contentDigest) {
      return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
    }
    return {
      ok: true,
      value: { document: validated.value.document },
    };
  }

  return {
    async store(input: VaultDocumentInput): Promise<VaultResult<StoredDocument>> {
      const storedAt = timestamp(now);
      if (storedAt === null) {
        return failure("DEPENDENCY_FAILURE", "Document clock failed.");
      }
      let validated: ReturnType<typeof validateDocumentInput>;
      try {
        validated = validateDocumentInput(input, generateId, storedAt);
      } catch {
        return failure("INVALID_DOCUMENT", "Document input is invalid.");
      }
      if (!validated.ok) {
        return validated;
      }

      const contentDigest = await digestContent(
        validated.value.document.content,
      );
      if (contentDigest === null) {
        return failure("DEPENDENCY_FAILURE", "Document integrity check failed.");
      }
      let extractedText = validated.value.text;
      if (extractedText === null) {
        const extracted = await extractPdfText(validated.value.document.content);
        if (!extracted.ok) {
          return extracted;
        }
        extractedText = extracted.value;
      }
      const document: StoredDocument = {
        ...validated.value.document,
        extractedText,
        contentDigest,
      };

      let outcome: DocumentStorageCreateResult;
      try {
        outcome = await storage.create(copyDocument(document));
      } catch {
        return failure("STORAGE_FAILURE", "Document storage failed.");
      }
      if (outcome === "duplicate") {
        return failure(
          "DUPLICATE_DOCUMENT",
          "A document with this identifier already exists.",
        );
      }
      if (outcome === "duplicate-content") {
        return failure(
          "DUPLICATE_CONTENT",
          "This document content is already stored.",
        );
      }
      if (outcome === "capacity-exceeded") {
        return failure("CONTENT_TOO_LARGE", "Document storage is full.");
      }
      if (outcome !== "created") {
        return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
      }
      return { ok: true, value: copyDocument(document) };
    },

    async get(id: string): Promise<VaultResult<StoredDocument>> {
      const result = await load(id);
      if (!result.ok) {
        return result;
      }
      return { ok: true, value: copyDocument(result.value.document) };
    },

    async list() {
      let output: unknown;
      try {
        output = await storage.list(vaultLimits.listedDocuments);
      } catch {
        return failure("STORAGE_FAILURE", "Document storage failed.");
      }
      let validated: ReturnType<typeof validateDocumentList>;
      try {
        validated = validateDocumentList(output);
      } catch {
        return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
      }
      if (!validated.ok) {
        return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
      }
      return {
        ok: true,
        value: [...validated.value]
          .sort((left, right) => (
            right.storedAt.localeCompare(left.storedAt) ||
            left.id.localeCompare(right.id)
          ))
          .map((document) => copyListItem(document)),
      };
    },

    async delete(id: string) {
      const validId = validateLookupId(id);
      if (!validId.ok) {
        return validId;
      }
      let outcome: unknown;
      try {
        outcome = await storage.delete(validId.value);
      } catch {
        return failure("STORAGE_FAILURE", "Document storage failed.");
      }
      if (outcome === "not-found") {
        return failure("DOCUMENT_NOT_FOUND", "Document was not found.");
      }
      if (outcome !== "deleted") {
        return failure("STORAGE_FAILURE", "Document storage returned invalid data.");
      }
      return { ok: true, value: { id: validId.value } };
    },
  };
}
