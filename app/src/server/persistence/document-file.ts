/** Server only. One JSON file per document, content in base64. Single process, single writer per instance. */
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { vaultLimits } from "@steve/vault";
import type { DocumentStorage, StoredDocument, VaultDocumentListItem } from "@steve/vault";
import { writeJsonAtomic } from "./atomic-json.ts";

const idPattern = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$/;
const isMissing = (error: unknown): boolean => typeof error === "object" && error !== null && Reflect.get(error, "code") === "ENOENT";

function toFile(document: StoredDocument): unknown {
  return { ...document, content: Buffer.from(document.content).toString("base64") };
}

type FileShape = Omit<StoredDocument, "content"> & { readonly content: string };

function isFileShape(raw: unknown): raw is FileShape {
  if (typeof raw !== "object" || raw === null) return false;
  const text = ["id", "fileName", "mimeType", "extractedText", "contentDigest", "storedAt", "content"];
  const object = ["metadata", "provenance"];
  return (
    text.every((key) => typeof Reflect.get(raw, key) === "string") &&
    typeof Reflect.get(raw, "sizeBytes") === "number" &&
    object.every((key) => typeof Reflect.get(raw, key) === "object" && Reflect.get(raw, key) !== null)
  );
}

const maxFileBytes = Math.ceil(vaultLimits.contentBytes / 3) * 4 + vaultLimits.extractedTextCharacters * 6 + 65_536;
const fileNameOf = (id: string): string => `${Buffer.from(id, "utf8").toString("hex")}.json`;

function fromFile(raw: FileShape): StoredDocument {
  return { ...raw, content: new Uint8Array(Buffer.from(raw.content, "base64")) };
}

const toListItem = ({ content: _content, extractedText: _text, ...item }: FileShape | StoredDocument): VaultDocumentListItem => item;
type IndexEntry = { readonly contentDigest: string; readonly listItem: VaultDocumentListItem };

export function createFileDocumentStorage(dir: string, options: { readonly maxDocuments?: number } = {}): DocumentStorage {
  const maxDocuments = options.maxDocuments ?? vaultLimits.listedDocuments;
  if (!Number.isInteger(maxDocuments) || maxDocuments < 1) throw new TypeError("document file: maxDocuments must be a positive integer");
  let index: Map<string, IndexEntry> | null = null;
  const pathOf = (id: string): string => {
    if (!idPattern.test(id)) throw new Error("document file: invalid id");
    return join(dir, fileNameOf(id));
  };
  const read = (path: string): FileShape | null => {
    let text: string;
    try {
      if (statSync(path).size > maxFileBytes) throw new Error("too large");
      text = readFileSync(path, "utf8");
    } catch (error) {
      if (isMissing(error)) return null;
      throw new Error("document file: unreadable");
    }
    try {
      const raw: unknown = JSON.parse(text);
      if (!isFileShape(raw)) throw new Error("corrupt");
      return raw;
    } catch {
      throw new Error("document file: corrupt");
    }
  };
  const load = (): Map<string, IndexEntry> => {
    if (index !== null) return index;
    let names: string[];
    try {
      names = readdirSync(dir).filter((name) => name.endsWith(".json") && !name.startsWith("."));
    } catch (error) {
      if (!isMissing(error)) throw new Error("document file: unreadable");
      names = [];
    }
    const loaded = new Map<string, IndexEntry>();
    for (const name of names) {
      const file = read(join(dir, name));
      if (file === null || fileNameOf(file.id) !== name) throw new Error("document file: corrupt");
      loaded.set(file.id, { contentDigest: file.contentDigest, listItem: toListItem(file) });
    }
    index = loaded;
    return loaded;
  };
  return {
    async create(document) {
      const path = pathOf(document.id);
      const entries = load();
      if (entries.has(document.id)) return "duplicate";
      if ([...entries.values()].some((entry) => entry.contentDigest === document.contentDigest)) return "duplicate-content";
      if (entries.size >= maxDocuments) return "capacity-exceeded";
      writeJsonAtomic(path, toFile(document));
      entries.set(document.id, { contentDigest: document.contentDigest, listItem: toListItem(document) });
      return "created";
    },
    async get(id) {
      const file = read(pathOf(id));
      return file === null || file.id !== id ? null : fromFile(file);
    },
    async list(limit) {
      return [...load().values()]
        .map((entry) => entry.listItem)
        .sort((a, b) => b.storedAt.localeCompare(a.storedAt) || a.id.localeCompare(b.id))
        .slice(0, limit);
    },
    async delete(id) {
      const path = pathOf(id);
      const file = read(path);
      if (file === null || file.id !== id) return "not-found";
      rmSync(path);
      load().delete(id);
      return "deleted";
    },
  };
}
