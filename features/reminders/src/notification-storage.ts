import { reminderLimits } from "./contracts.ts";
import type { Notification } from "@steve/shared";

export type NotificationStorageCreateResult = "created" | "duplicate" | "full";
export type NotificationStorageReplaceResult =
  | "updated"
  | "not-found"
  | "state-conflict";

export interface NotificationStorage {
  create(notification: Notification): Promise<NotificationStorageCreateResult>;
  get(id: string): Promise<Notification | null>;
  list(): Promise<readonly Notification[]>;
  replace(
    id: string,
    expectedStatus: Notification["state"]["status"],
    notification: Notification,
  ): Promise<NotificationStorageReplaceResult>;
}

export function compareNotifications(a: Notification, b: Notification): number {
  const delta = Date.parse(a.dueAt) - Date.parse(b.dueAt);
  if (Number.isFinite(delta) && delta !== 0) return delta;
  if (a.dueAt !== b.dueAt) return a.dueAt < b.dueAt ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export class InMemoryNotificationStorage implements NotificationStorage {
  readonly #items = new Map<string, Notification>();
  readonly #capacity: number;

  constructor(capacity: number = reminderLimits.storedReminders) {
    if (
      !Number.isSafeInteger(capacity) ||
      capacity < 1 ||
      capacity > reminderLimits.storedReminders
    ) {
      throw new RangeError(
        `capacity must be between 1 and ${reminderLimits.storedReminders}.`,
      );
    }
    this.#capacity = capacity;
  }

  async create(
    notification: Notification,
  ): Promise<NotificationStorageCreateResult> {
    if (this.#items.has(notification.id)) return "duplicate";
    if (this.#items.size >= this.#capacity) return "full";
    this.#items.set(notification.id, structuredClone(notification));
    return "created";
  }

  async get(id: string): Promise<Notification | null> {
    const item = this.#items.get(id);
    return item === undefined ? null : structuredClone(item);
  }

  async list(): Promise<readonly Notification[]> {
    return [...this.#items.values()]
      .map((item) => structuredClone(item))
      .sort(compareNotifications);
  }

  async replace(
    id: string,
    expectedStatus: Notification["state"]["status"],
    notification: Notification,
  ): Promise<NotificationStorageReplaceResult> {
    const current = this.#items.get(id);
    if (current === undefined) return "not-found";
    if (notification.id !== id) return "state-conflict";
    if (current.state.status !== expectedStatus) return "state-conflict";
    this.#items.set(id, structuredClone(notification));
    return "updated";
  }
}
