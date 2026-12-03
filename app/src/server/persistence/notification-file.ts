import { readFileSync } from "node:fs";
import { compareNotifications, reminderLimits } from "@steve/reminders";
import type { NotificationStorage } from "@steve/reminders";
import { parseNotification } from "@steve/shared";
import type { Notification } from "@steve/shared";
import { writeJsonAtomic } from "./atomic-json.ts";

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function readNotifications(path: string): Notification[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return [];
    throw new Error("notification file: unreadable");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("notification file: corrupt");
  }
  if (!Array.isArray(parsed)) throw new Error("notification file: corrupt");
  const items: Notification[] = [];
  const ids = new Set<string>();
  for (const raw of parsed) {
    const result = parseNotification(raw);
    if (!result.ok) throw new Error("notification file: invalid entry");
    if (ids.has(result.value.id)) throw new Error("notification file: duplicate id");
    ids.add(result.value.id);
    items.push(result.value);
  }
  return items;
}

/** File-backed notification storage. Single process, single writer: no cross-process lock. */
export function createFileNotificationStorage(options: {
  readonly path: string;
  readonly maxEntries?: number;
}): NotificationStorage {
  const { path } = options;
  const maxEntries = options.maxEntries ?? reminderLimits.storedReminders;
  if (
    !Number.isSafeInteger(maxEntries) ||
    maxEntries < 1 ||
    maxEntries > reminderLimits.storedReminders
  ) {
    throw new RangeError("notification file: invalid maxEntries");
  }
  const checked = (notification: Notification): Notification => {
    const result = parseNotification(structuredClone(notification));
    if (!result.ok) throw new Error("notification file: invalid entry");
    return result.value;
  };
  return {
    async create(notification) {
      const copy = checked(notification);
      const items = readNotifications(path);
      if (items.some((item) => item.id === copy.id)) return "duplicate";
      if (items.length >= maxEntries) return "full";
      writeJsonAtomic(path, [...items, copy]);
      return "created";
    },
    async get(id) {
      return structuredClone(readNotifications(path).find((item) => item.id === id) ?? null);
    },
    async list() {
      return structuredClone(readNotifications(path).sort(compareNotifications));
    },
    async replace(id, expectedStatus, notification) {
      const items = readNotifications(path);
      const current = items.find((item) => item.id === id);
      if (current === undefined) return "not-found";
      const copy = checked(notification);
      if (copy.id !== id) return "state-conflict";
      if (current.state.status !== expectedStatus) return "state-conflict";
      writeJsonAtomic(
        path,
        items.map((item) => (item.id === id ? copy : item)),
      );
      return "updated";
    },
  };
}
