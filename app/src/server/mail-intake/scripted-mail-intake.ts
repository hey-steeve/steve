/**
 * Server only. Scripted inbound mail to pending confirmations, through one entry point.
 *
 * Crash window: the inbox commits a message, then the event goes to the outbox. A write-ahead intent
 * file keeps each message until its event is in the outbox. The next receive replays the intents.
 * Limit: replay recovers a crash only while the inbox has not committed the message (the demo inbox
 * is in memory, so a restart re-ingests it). A persistent inbox returns `duplicate`: the event
 * cannot be rebuilt.
 *
 * Messages must be plain JSON (no binary attachment bytes): intents are stored as JSON.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { AppointmentConfirmationReceivedEvent } from "@steve/inbox";
import type { ReceiveEmailConfirmationResult } from "../../journey/email-confirmation.ts";
import type { ReceiveInboundMessageResult } from "../../journey/received-documents.ts";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { writeJsonAtomic } from "../persistence/atomic-json.ts";

/** New mail is refused when this many events are held. One accepted message may add one more. */
export const maxHeldConfirmations = 64;
const maxOutboxBytes = 256 * 1024;
const OUTBOX_FILE = "inbound-confirmation-outbox.json";
const INTENT_FILE = "inbound-confirmation-intents.json";

export type HandoffOutcome = {
  readonly id: string;
  readonly status: "pending" | "duplicate" | "rejected" | "retry-needed";
  readonly reason?: string;
};

export type ScriptedMailIntakeResult = {
  readonly source: "scripted";
  /** `retry-needed`: a handoff is still held, or the inbound step asks for a retry. */
  readonly status: "processed" | "duplicate-finished" | "retry-needed" | "unsupported" | "error";
  readonly inbound: ReceiveInboundMessageResult["status"] | "not-run";
  readonly providerMessageId?: string;
  readonly handoffs: readonly HandoffOutcome[];
  readonly reason?: string;
};

type Held = { readonly id: string; readonly event: unknown };
type Intent = { readonly id: string; readonly message: Record<string, unknown> };

export type ScriptedMailIntake = { receive(message: unknown): Promise<ScriptedMailIntakeResult> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A missing file is empty. Any other problem throws: a corrupt file is never replaced. */
function readRows(path: string): unknown[] {
  if (!existsSync(path)) return [];
  if (statSync(path).size > maxOutboxBytes) throw new Error("outbox: too large");
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed) || parsed.length > maxHeldConfirmations + 1) throw new Error("outbox: invalid");
  return parsed;
}

function readIntents(path: string): Intent[] {
  const seen = new Set<string>();
  return readRows(path).flatMap((item: unknown): Intent[] => {
    const id: unknown = isRecord(item) ? item["id"] : undefined;
    const message: unknown = isRecord(item) ? item["message"] : undefined;
    if (typeof id !== "string" || id === "" || !isRecord(message)) throw new Error("intents: invalid");
    if (seen.has(id)) return [];
    seen.add(id);
    return [{ id, message }];
  });
}

function readOutbox(path: string): Held[] {
  const rows = readRows(path).map((item: unknown): Held => {
    const id: unknown = isRecord(item) ? item["id"] : undefined;
    const event: unknown = isRecord(item) ? item["event"] : undefined;
    if (typeof id !== "string" || !isRecord(event)) throw new Error("outbox: invalid");
    // The journey validates the event itself on handoff.
    return { id, event };
  });
  // A hand-edited file may repeat an id: the last row wins, at the first position.
  return rows.reduce<Held[]>((out, row) => upsert(out, row), []);
}

/** Keeps one row per id: the first row with that id takes the entry, the other rows with that id go. */
export function upsert(held: Held[], entry: Held): Held[] {
  const first = held.findIndex((h) => h.id === entry.id);
  if (first === -1) return [...held, entry];
  return held.flatMap((h, index) => (index === first ? [entry] : h.id === entry.id ? [] : [h]));
}

const eventId = (event: AppointmentConfirmationReceivedEvent): string => event.provenance.providerMessageId;

export function createScriptedMailIntake(options: { readonly demo: Pick<DemoRuntime, "mutate">; readonly dataDir: string }): ScriptedMailIntake {
  const { demo, dataDir } = options;
  if (typeof dataDir !== "string" || !isAbsolute(dataDir) || dataDir.includes("\0")) throw new TypeError("scripted mail intake: invalid data dir");
  const path = join(dataDir, OUTBOX_FILE);
  const intentPath = join(dataDir, INTENT_FILE);
  // Used only when the outbox file cannot be written. A restart loses it.
  const memory = new Map<string, Held>();

  const failure = (reason: string, inbound: ScriptedMailIntakeResult["inbound"] = "not-run"): ScriptedMailIntakeResult => ({
    source: "scripted",
    status: "error",
    inbound,
    handoffs: [],
    reason,
  });

  /** True when the outbox file holds `rows`. Otherwise memory keeps them: a restart loses it. */
  const writeHeld = (rows: Held[]): boolean => {
    try {
      writeJsonAtomic(path, rows);
      memory.clear();
      return true;
    } catch {
      for (const entry of rows) memory.set(entry.id, entry);
      return false;
    }
  };
  /** A failed rewrite is harmless: the intent stays and a later replay sees `duplicate`. */
  const dropIntents = (intents: Intent[], ids: ReadonlySet<string>): Intent[] => {
    const rest = intents.filter((i) => !ids.has(i.id));
    try {
      writeJsonAtomic(intentPath, rest);
    } catch {
      // keep
    }
    return rest;
  };
  /** Nothing more can be recovered from these results. */
  const settled = (result: ReceiveInboundMessageResult): boolean =>
    result.status === "duplicate" || result.status === "unsupported" || (result.status === "error" && result.reason === "invalid-message");

  return {
    receive: (message) =>
      demo.mutate(async (runtime): Promise<ScriptedMailIntakeResult> => {
        // Fail closed before any inbound work.
        let held: Held[];
        let intents: Intent[];
        try {
          held = readOutbox(path);
          intents = readIntents(intentPath);
        } catch {
          return failure("outbox-unreadable");
        }
        // Memory holds the newer event after a failed write: it replaces a disk row with the same id.
        for (const entry of memory.values()) held = upsert(held, entry);
        const current = isRecord(message) && typeof message["providerMessageId"] === "string" ? { id: message["providerMessageId"], message } : undefined;
        const currentId = current?.id ?? "";

        // Replay messages whose event may be lost. An intent leaves only after its event is in the outbox.
        // An intent whose event lives only in memory is already in `held`: it leaves after a successful outbox write.
        const recovered = new Set(intents.filter((i) => i.id !== currentId && memory.has(i.id)).map((i) => i.id));
        const dropped = new Set<string>();
        for (const intent of intents) {
          if (recovered.has(intent.id) || intent.id === currentId || held.length >= maxHeldConfirmations) continue;
          try {
            const replay = await runtime.receiveInboundMessage(intent.message);
            if (replay.status === "processed" || replay.status === "retry-needed") {
              for (const event of replay.confirmations) held = upsert(held, { id: eventId(event), event });
              recovered.add(intent.id);
            } else if (settled(replay)) dropped.add(intent.id);
          } catch {
            // Keep the intent: the next receive tries again.
          }
        }
        if (recovered.size > 0 && writeHeld(held)) for (const id of recovered) dropped.add(id);
        if (dropped.size > 0) intents = dropIntents(intents, dropped);
        // Fail closed before the inbox commits: a committed message with no room for its event would be lost.
        if (held.length >= maxHeldConfirmations) return failure("outbox-full");
        if (current !== undefined && current.id !== "" && !intents.some((i) => i.id === currentId)) {
          if (intents.length >= maxHeldConfirmations) return failure("outbox-full");
          intents = [...intents, current];
          let serialized: string;
          try {
            serialized = JSON.stringify(intents);
          } catch {
            return failure("invalid-message");
          }
          if (Buffer.byteLength(serialized) > maxOutboxBytes) return failure("outbox-full");
          try {
            writeJsonAtomic(intentPath, intents);
          } catch {
            return failure("outbox-unreadable");
          }
        }
        const inbound = await runtime.receiveInboundMessage(message);
        if (inbound.status === "error" || inbound.status === "unsupported") {
          if (settled(inbound) && currentId !== "") dropIntents(intents, new Set([currentId]));
          return inbound.status === "error" ? failure(inbound.reason, "error") : { source: "scripted", status: "unsupported", inbound: "unsupported", handoffs: [] };
        }
        for (const event of inbound.status === "duplicate" ? [] : inbound.confirmations) {
          const id = eventId(event);
          // One message yields at most one confirmation: the cap may be exceeded by that one.
          // The inbox just committed this event: it replaces a held row with the same id, which may be corrupt.
          held = upsert(held, { id, event });
        }
        // The outbox is written BEFORE the intent leaves: a crash between the two only causes a replay.
        if (writeHeld(held) && currentId !== "") dropIntents(intents, new Set([currentId]));

        const handoffs: HandoffOutcome[] = [];
        const keep: Held[] = [];
        for (const entry of held) {
          let result: ReceiveEmailConfirmationResult;
          try {
            result = await runtime.receiveEmailConfirmation(entry.event);
          } catch {
            result = { status: "error", reason: "store-failed" };
          }
          if (result.status === "error") {
            keep.push(entry);
            handoffs.push({ id: entry.id, status: "retry-needed", reason: result.reason });
          } else {
            handoffs.push({ id: entry.id, status: result.status });
          }
        }
        try {
          writeJsonAtomic(path, keep);
          memory.clear();
        } catch {
          // Keep what is still owed in memory. The file may still list finished entries: the journey treats them as duplicate.
          memory.clear();
          for (const entry of keep) memory.set(entry.id, entry);
        }
        const retry = keep.length > 0 || inbound.status === "retry-needed";
        const status = retry ? "retry-needed" : inbound.status === "duplicate" ? "duplicate-finished" : "processed";
        return {
          source: "scripted",
          status,
          inbound: inbound.status,
          ...(inbound.status === "duplicate" ? {} : { providerMessageId: inbound.providerMessageId }),
          handoffs,
        };
      }),
  };
}
