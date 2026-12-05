import { readFileSync } from "node:fs";
import { inboxLimits } from "@steve/inbox";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";

export const pendingReasons = [
  "missing-location",
  "missing-practitioner",
  "ambiguous-practitioner-time",
  "ambiguous-reference",
  "time-mismatch",
  "practitioner-mismatch",
  "log-failed",
] as const;

export type PendingReason = (typeof pendingReasons)[number];

export type PendingConfirmationStatus = "pending" | "validated" | "ignored";

export type PendingConfirmation = {
  /** The inbox `provenance.providerMessageId`. */
  readonly id: string;
  readonly confirmation: {
    readonly reference: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly practitionerName?: string;
  };
  readonly status: PendingConfirmationStatus;
  readonly pendingReason?: PendingReason;
  readonly appointmentId?: string;
};

export const maxPendingConfirmations = 1_000;

export class PendingConfirmationsFullError extends Error {
  constructor() {
    super("pending confirmations: store is full");
    this.name = "PendingConfirmationsFullError";
  }
}

export type PendingConfirmationStore = {
  list(): readonly PendingConfirmation[];
  get(id: string): PendingConfirmation | undefined;
  add(record: PendingConfirmation): "added" | "exists";
  update(record: PendingConfirmation): "updated" | "not-found";
  remove(id: string): "removed" | "not-found";
};

const corrupt = (): never => {
  throw new TypeError("pending confirmations: invalid record");
};

const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);
const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Real calendar date as written, not only `Date.parse` (it accepts 30 Feb). */
function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !isoPattern.test(value) || Number.isNaN(Date.parse(value))) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = month === 2 ? (leap ? 29 : 28) : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  return day <= days;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObject(value: unknown, required: readonly string[], optional: readonly string[]): Record<string, unknown> {
  if (!isRecord(value)) return corrupt();
  const keys = Object.keys(value);
  for (const key of keys) {
    if (forbiddenKeys.has(key) || !(required.includes(key) || optional.includes(key))) return corrupt();
  }
  if (!required.every((key) => keys.includes(key))) return corrupt();
  return value;
}

function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > max) return corrupt();
  return value;
}

function timestamp(value: unknown): string {
  return isIsoTimestamp(value) ? value : corrupt();
}

/** Each field is read once into a local. Returns a fresh plain copy. */
export function parsePendingConfirmation(input: unknown): PendingConfirmation {
  const root = asObject(input, ["id", "confirmation", "status"], ["pendingReason", "appointmentId"]);
  const idValue = root["id"];
  const confirmationValue = root["confirmation"];
  const statusValue = root["status"];
  const reasonValue = root["pendingReason"];
  const appointmentIdValue = root["appointmentId"];

  const id = text(idValue, inboxLimits.providerMessageIdCharacters);

  const c = asObject(confirmationValue, ["reference", "startsAt", "endsAt"], ["practitionerName"]);
  const practitionerValue = c["practitionerName"];
  const startsAt = timestamp(c["startsAt"]);
  const endsAt = timestamp(c["endsAt"]);
  if (Date.parse(endsAt) <= Date.parse(startsAt)) return corrupt();
  const reference = text(c["reference"], inboxLimits.confirmationReferenceCharacters);
  const confirmation =
    "practitionerName" in c
      ? { reference, startsAt, endsAt, practitionerName: text(practitionerValue, inboxLimits.practitionerNameCharacters) }
      : { reference, startsAt, endsAt };

  if (statusValue !== "pending" && statusValue !== "validated" && statusValue !== "ignored") return corrupt();
  const status: PendingConfirmationStatus = statusValue;
  const record: {
    id: string;
    confirmation: typeof confirmation;
    status: PendingConfirmationStatus;
    pendingReason?: PendingReason;
    appointmentId?: string;
  } = { id, confirmation, status };
  if ("pendingReason" in root) {
    const reason = pendingReasons.find((r) => r === reasonValue);
    if (reason === undefined) return corrupt();
    record.pendingReason = reason;
  }
  if ("appointmentId" in root) record.appointmentId = text(appointmentIdValue, 200);
  if (status === "validated" && (record.appointmentId === undefined || record.pendingReason !== undefined)) return corrupt();
  // Legacy ignored records may still carry a reason. Drop it on read.
  if (status === "ignored") delete record.pendingReason;
  if (status !== "validated" && record.appointmentId !== undefined) return corrupt();
  return record;
}

function readAll(path: string): PendingConfirmation[] {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > maxPendingConfirmations) {
    throw new TypeError("pending confirmations: corrupt file");
  }
  const ids = new Set<string>();
  const records: PendingConfirmation[] = [];
  for (const item of parsed) {
    const record = parsePendingConfirmation(item);
    if (ids.has(record.id)) throw new TypeError("pending confirmations: duplicate id");
    ids.add(record.id);
    records.push(record);
  }
  return records;
}

/** File store. Single process; the journey serializes writes with `runExclusive`. A corrupt file throws. */
export function createFilePendingConfirmationStore(options: { readonly path: string }): PendingConfirmationStore {
  const { path } = options;
  return {
    list: () => readAll(path),
    get: (id) => readAll(path).find((r) => r.id === id),
    add(input) {
      const record = parsePendingConfirmation(input);
      const records = readAll(path);
      if (records.some((r) => r.id === record.id)) return "exists";
      if (records.length >= maxPendingConfirmations) throw new PendingConfirmationsFullError();
      writeJsonAtomic(path, [...records, record]);
      return "added";
    },
    update(input) {
      const record = parsePendingConfirmation(input);
      const records = readAll(path);
      const index = records.findIndex((r) => r.id === record.id);
      if (index === -1) return "not-found";
      records[index] = record;
      writeJsonAtomic(path, records);
      return "updated";
    },
    remove(id) {
      const records = readAll(path);
      const kept = records.filter((r) => r.id !== id);
      if (kept.length === records.length) return "not-found";
      writeJsonAtomic(path, kept);
      return "removed";
    },
  };
}
