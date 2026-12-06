/** Server only. One JSON file per document, content in base64. Single process, single writer. */
import { readdirSync, readFileSync, rmSync } from "node:fs";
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

function fromFile(raw: unknown): StoredDocument {
  if (!isFileShape(raw)) throw new Error("document file: corrupt");
  return { ...raw, content: new Uint8Array(Buffer.from(raw.content, "base64")) };
}

const toListItem = ({ content: _content, extractedText: _text, ...item }: StoredDocument): VaultDocumentListItem => item;

export function createFileDocumentStorage(dir: string): DocumentStorage {
  const pathOf = (id: string): string => {
    if (!idPattern.test(id)) throw new Error("document file: invalid id");
    return join(dir, `${id}.json`);
  };
  const read = (path: string): StoredDocument | null => {
    let text: string;
    try {
      text = readFileSync(path, "utf8");
    } catch (error) {
      if (isMissing(error)) return null;
      throw new Error("document file: unreadable");
    }
    try {
      return fromFile(JSON.parse(text));
    } catch {
      throw new Error("document file: corrupt");
    }
  };
  const readAll = (): StoredDocument[] => {
    let names: string[];
    try {
      names = readdirSync(dir).filter((name) => name.endsWith(".json") && !name.startsWith("."));
    } catch (error) {
      if (isMissing(error)) return [];
      throw new Error("document file: unreadable");
    }
    return names.map((name) => {
      const document = read(join(dir, name));
      if (document === null || `${document.id}.json` !== name) throw new Error("document file: corrupt");
      return document;
    });
  };
  return {
    async create(document) {
      const path = pathOf(document.id);
      const all = readAll();
      if (all.some((item) => item.id === document.id)) return "duplicate";
      if (all.some((item) => item.contentDigest === document.contentDigest)) return "duplicate-content";
      if (all.length >= vaultLimits.listedDocuments) return "capacity-exceeded";
      writeJsonAtomic(path, toFile(document));
      return "created";
    },
    async get(id) {
      return read(pathOf(id));
    },
    async list(limit) {
      return readAll()
        .sort((a, b) => b.storedAt.localeCompare(a.storedAt) || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map(toListItem);
    },
    async delete(id) {
      const path = pathOf(id);
      if (read(path) === null) return "not-found";
      rmSync(path);
      return "deleted";
    },
  };
}
