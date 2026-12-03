import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEFAULT_MAX_ENTRIES } from "@steve/action-log";
import type { ActionLogStorage } from "@steve/action-log";
import { parseActionLogEntry } from "@steve/shared";
import type { ActionLogEntry } from "@steve/shared";

function readEntries(path: string): ActionLogEntry[] {
  if (!existsSync(path)) return [];
  const entries: ActionLogEntry[] = [];
  const lines = readFileSync(path, "utf8").split("\n");
  lines.forEach((line, index) => {
    if (line === "") return;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      throw new Error(`action log line ${index + 1}: invalid JSON`);
    }
    const parsed = parseActionLogEntry(json);
    if (!parsed.ok) {
      throw new Error(`action log line ${index + 1}: invalid entry`);
    }
    entries.push(parsed.value);
  });
  return entries;
}

export function createFileActionLogStorage(options: {
  readonly path: string;
  readonly maxEntries?: number;
}): ActionLogStorage {
  const { path } = options;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  return {
    append(entry) {
      if (readEntries(path).length >= maxEntries) {
        return { ok: false, reason: "full" };
      }
      mkdirSync(dirname(path), { recursive: true });
      appendFileSync(path, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      return { ok: true };
    },
    readAll: () => readEntries(path),
  };
}
