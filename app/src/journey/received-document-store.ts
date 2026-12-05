import { readFileSync } from "node:fs";
import { inboxLimits } from "@steve/inbox";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";

export type ReceivedDocument = {
  readonly attachmentId: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
};

export type ReceivedMessageRecord = {
  readonly providerMessageId: string;
  readonly documents: readonly ReceivedDocument[];
};

export const maxReceivedMessages = 50;

export type ReceivedDocumentStore = {
  get(providerMessageId: string): ReceivedMessageRecord | undefined;
  count(): number;
  add(record: ReceivedMessageRecord): "added" | "exists";
  remove(providerMessageId: string): "removed" | "not-found";
};

const corrupt = (): never => {
  throw new TypeError("received documents: invalid record");
};

const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);
const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObject(value: unknown, required: readonly string[]): Record<string, unknown> {
  if (!isRecord(value)) return corrupt();
  const keys = Object.keys(value);
  if (keys.some((key) => forbiddenKeys.has(key) || !required.includes(key)) || !required.every((key) => keys.includes(key))) return corrupt();
  return value;
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) return corrupt();
  return value;
}

function decodeBytes(value: unknown): Uint8Array {
  if (typeof value !== "string" || !base64Pattern.test(value)) return corrupt();
  const bytes = Buffer.from(value, "base64");
  if (bytes.length === 0 || bytes.length > inboxLimits.attachmentBytes) return corrupt();
  if (bytes.toString("base64") !== value) return corrupt();
  return new Uint8Array(bytes);
}

function parseStored(input: unknown): ReceivedMessageRecord {
  const root = asObject(input, ["providerMessageId", "documents"]);
  const idValue = root["providerMessageId"];
  const documentsValue = root["documents"];
  const providerMessageId = text(idValue, inboxLimits.providerMessageIdCharacters);
  if (!Array.isArray(documentsValue) || documentsValue.length < 1 || documentsValue.length > inboxLimits.attachmentCount) {
    return corrupt();
  }
  const items: readonly unknown[] = documentsValue;
  const documents: ReceivedDocument[] = [];
  for (const item of items) {
    const d = asObject(item, ["attachmentId", "fileName", "mimeType", "bytes"]);
    documents.push({
      attachmentId: text(d["attachmentId"], inboxLimits.attachmentIdCharacters),
      fileName: text(d["fileName"], inboxLimits.attachmentFileNameCharacters),
      mimeType: text(d["mimeType"], inboxLimits.attachmentMimeTypeCharacters),
      bytes: decodeBytes(d["bytes"]),
    });
  }
  return { providerMessageId, documents };
}

function toStored(record: ReceivedMessageRecord): unknown {
  return {
    providerMessageId: record.providerMessageId,
    documents: record.documents.map((d) => ({
      attachmentId: d.attachmentId,
      fileName: d.fileName,
      mimeType: d.mimeType,
      bytes: Buffer.from(d.bytes).toString("base64"),
    })),
  };
}

function readAll(path: string): ReceivedMessageRecord[] {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > maxReceivedMessages) throw new TypeError("received documents: corrupt file");
  const ids = new Set<string>();
  const records: ReceivedMessageRecord[] = [];
  const items: readonly unknown[] = parsed;
  for (const item of items) {
    const record = parseStored(item);
    if (ids.has(record.providerMessageId)) throw new TypeError("received documents: duplicate id");
    ids.add(record.providerMessageId);
    records.push(record);
  }
  return records;
}

type WriteJson = (path: string, data: unknown) => void;

export function createFileReceivedDocumentStore(options: {
  readonly path: string;
  readonly spillPath: string;
  readonly writeJson?: WriteJson;
}): ReceivedDocumentStore {
  const { path, spillPath, writeJson = writeJsonAtomic } = options;
  if (path === spillPath) throw new TypeError("received documents: path and spillPath must differ");
  /** Pure read: never writes. Drops identical spill duplicates in memory. `stale` says the spill file still holds them. */
  const readBoth = () => {
    const primary = readAll(path);
    const spill = readAll(spillPath);
    const primaryById = new Map(primary.map((p) => [p.providerMessageId, p]));
    const isDuplicate = (s: ReceivedMessageRecord) => primaryById.has(s.providerMessageId);
    const duplicates = spill.filter(isDuplicate);
    if (duplicates.length === 0) return { primary, spill, stale: false };
    const differs = (s: ReceivedMessageRecord): boolean => {
      const primaryRecord = primaryById.get(s.providerMessageId);
      return primaryRecord === undefined || JSON.stringify(toStored(primaryRecord)) !== JSON.stringify(toStored(s));
    };
    if (duplicates.some(differs)) {
      throw new TypeError("received documents: duplicate id across files");
    }
    return { primary, spill: spill.filter((s) => !isDuplicate(s)), stale: true };
  };
  /** Only add and remove call this: it rewrites the spill file without the duplicates, before they change anything. */
  const heal = () => {
    const view = readBoth();
    if (view.stale) save(spillPath, view.spill);
    return view;
  };
  const committed = (id: string) => {
    try {
      return readAll(path).some((r) => r.providerMessageId === id);
    } catch {
      return false;
    }
  };
  const save = (file: string, records: readonly ReceivedMessageRecord[]) => writeJson(file, records.map(toStored));
  return {
    get(id) {
      const { primary, spill } = readBoth();
      return [...primary, ...spill].find((r) => r.providerMessageId === id);
    },
    count() {
      const { primary, spill } = readBoth();
      return primary.length + spill.length;
    },
    add(input) {
      const record = parseStored(toStored(input));
      const { primary, spill } = heal();
      if ([...primary, ...spill].some((r) => r.providerMessageId === record.providerMessageId)) return "exists";
      if (primary.length + spill.length >= maxReceivedMessages) throw new TypeError("received documents: store is full");
      try {
        save(path, [...primary, record]);
      } catch {
        if (committed(record.providerMessageId)) return "added";
        save(spillPath, [...spill, record]);
      }
      return "added";
    },
    remove(id) {
      const { primary, spill } = heal();
      for (const [file, records] of [[path, primary], [spillPath, spill]] as const) {
        const kept = records.filter((r) => r.providerMessageId !== id);
        if (kept.length === records.length) continue;
        save(file, kept);
        return "removed";
      }
      return "not-found";
    },
  };
}
