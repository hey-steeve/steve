import {
  vaultLimits,
  type DocumentStorage,
  type DocumentStorageCreateResult,
  type DocumentStorageDeleteResult,
  type StoredDocument,
  type VaultDocumentListItem,
} from "./contracts.ts";
import { copyDocument, copyListItem } from "./document-copy.ts";

export class InMemoryDocumentStorage implements DocumentStorage {
  readonly #documents = new Map<string, StoredDocument>();
  readonly #documentIdsByDigest = new Map<string, string>();

  async create(
    document: StoredDocument,
  ): Promise<DocumentStorageCreateResult> {
    const snapshot = copyDocument(document);
    if (this.#documents.has(snapshot.id)) {
      return "duplicate";
    }
    if (this.#documentIdsByDigest.has(snapshot.contentDigest)) {
      return "duplicate-content";
    }
    if (this.#documents.size >= vaultLimits.listedDocuments) {
      return "capacity-exceeded";
    }
    this.#documents.set(snapshot.id, snapshot);
    this.#documentIdsByDigest.set(snapshot.contentDigest, snapshot.id);
    return "created";
  }

  async get(id: string): Promise<StoredDocument | null> {
    const document = this.#documents.get(id);
    return document === undefined ? null : copyDocument(document);
  }

  async list(limit: number): Promise<readonly VaultDocumentListItem[]> {
    return [...this.#documents.values()]
      .sort((left, right) => (
        right.storedAt.localeCompare(left.storedAt) ||
        left.id.localeCompare(right.id)
      ))
      .slice(0, limit)
      .map((document) => copyListItem(document));
  }

  async delete(id: string): Promise<DocumentStorageDeleteResult> {
    const document = this.#documents.get(id);
    if (document === undefined) {
      return "not-found";
    }
    const contentDigest = document.contentDigest;
    this.#documents.delete(id);
    this.#documentIdsByDigest.delete(contentDigest);
    return "deleted";
  }
}
