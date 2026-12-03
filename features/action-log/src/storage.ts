import type { ActionLogEntry } from "@steve/shared";

export const DEFAULT_MAX_ENTRIES = 10_000;

export type ActionLogStorage = {
  readonly append: (
    entry: ActionLogEntry,
  ) => { readonly ok: true } | { readonly ok: false; readonly reason: "full" };
  readonly readAll: () => readonly ActionLogEntry[];
};

export function createInMemoryActionLogStorage(
  options: { readonly maxEntries?: number } = {},
): ActionLogStorage {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const entries: ActionLogEntry[] = [];
  return {
    append(entry) {
      if (entries.length >= maxEntries) return { ok: false, reason: "full" };
      entries.push(entry);
      return { ok: true };
    },
    readAll: () => [...entries],
  };
}
