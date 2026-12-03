import type { ActionLogEntry } from "@steve/shared";

export const DEFAULT_MAX_ENTRIES = 10_000;

export function resolveMaxEntries(value: number | undefined): number {
  const maxEntries = value ?? DEFAULT_MAX_ENTRIES;
  if (!Number.isInteger(maxEntries) || maxEntries < 0) {
    throw new RangeError("maxEntries must be a non-negative integer");
  }
  return maxEntries;
}

export type ActionLogStorage = {
  readonly append: (
    entry: ActionLogEntry,
  ) => { readonly ok: true } | { readonly ok: false; readonly reason: "full" };
  readonly readAll: () => readonly ActionLogEntry[];
};

export function createInMemoryActionLogStorage(
  options: { readonly maxEntries?: number } = {},
): ActionLogStorage {
  const maxEntries = resolveMaxEntries(options.maxEntries);
  const entries: ActionLogEntry[] = [];
  return {
    append(entry) {
      if (entries.length >= maxEntries) return { ok: false, reason: "full" };
      entries.push(structuredClone(entry));
      return { ok: true };
    },
    readAll: () => structuredClone(entries),
  };
}
