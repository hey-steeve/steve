import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  truncateSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { resolveMaxEntries } from "@steve/action-log";
import type { ActionLogStorage } from "@steve/action-log";
import { parseActionLogEntry } from "@steve/shared";
import type { ActionLogEntry } from "@steve/shared";

function parseLine(line: string): ActionLogEntry | undefined {
  try {
    const parsed = parseActionLogEntry(JSON.parse(line));
    return parsed.ok ? parsed.value : undefined;
  } catch {
    return undefined;
  }
}

function readEntries(path: string): ActionLogEntry[] {
  if (!existsSync(path)) return [];
  const entries: ActionLogEntry[] = [];
  const lines = readFileSync(path, "utf8").split("\n");
  const last = lines.length - 1;
  lines.forEach((raw, index) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line === "") return;
    const entry = parseLine(line);
    if (entry === undefined) {
      if (index === last) return;
      throw new Error(`action log line ${index + 1}: invalid entry`);
    }
    const previous = entries.at(-1);
    if (previous !== undefined && entry.seq <= previous.seq) {
      throw new Error(`action log line ${index + 1}: seq not increasing`);
    }
    entries.push(entry);
  });
  return entries;
}

function repairTail(path: string): string {
  if (!existsSync(path)) return "";
  const text = readFileSync(path, "utf8");
  if (text === "" || text.endsWith("\n")) return "";
  const cut = text.lastIndexOf("\n") + 1;
  const tail = text.slice(cut).replace(/\r$/, "");
  if (tail !== "" && parseLine(tail) !== undefined) return "\n";
  truncateSync(path, Buffer.byteLength(text.slice(0, cut)));
  return "";
}

export type SyncWriter = (
  fd: number,
  buffer: NodeJS.ArrayBufferView,
  offset: number,
  length: number,
) => number;

export function writeAllSync(
  fd: number,
  data: string,
  write: SyncWriter = (file, buffer, offset, length) =>
    writeSync(file, buffer, offset, length),
): void {
  const buffer = Buffer.from(data, "utf8");
  let offset = 0;
  while (offset < buffer.length) {
    const remaining = buffer.length - offset;
    const written = write(fd, buffer, offset, remaining);
    if (!Number.isInteger(written) || written < 1 || written > remaining) {
      throw new Error("action log: write made no progress");
    }
    offset += written;
  }
}

export function createFileActionLogStorage(options: {
  readonly path: string;
  readonly maxEntries?: number;
}): ActionLogStorage {
  const { path } = options;
  const maxEntries = resolveMaxEntries(options.maxEntries);
  return {
    append(entry) {
      if (readEntries(path).length >= maxEntries) {
        return { ok: false, reason: "full" };
      }
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      const prefix = repairTail(path);
      const fd = openSync(path, "a", 0o600);
      try {
        writeAllSync(fd, `${prefix}${JSON.stringify(entry)}\n`);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      return { ok: true };
    },
    readAll: () => readEntries(path),
  };
}
