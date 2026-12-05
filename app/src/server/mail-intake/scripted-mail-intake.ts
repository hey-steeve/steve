/** Server only. Scripted inbound mail to pending confirmations, through one entry point. */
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

export type ScriptedMailIntake = { receive(message: unknown): Promise<ScriptedMailIntakeResult> };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A missing file is empty. Any other problem throws: a corrupt outbox is never replaced. */
function readOutbox(path: string): Held[] {
  if (!existsSync(path)) return [];
  if (statSync(path).size > maxOutboxBytes) throw new Error("outbox: too large");
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed) || parsed.length > maxHeldConfirmations + 1) throw new Error("outbox: invalid");
  return parsed.map((item: unknown): Held => {
    const id: unknown = isRecord(item) ? item["id"] : undefined;
    const event: unknown = isRecord(item) ? item["event"] : undefined;
    if (typeof id !== "string" || !isRecord(event)) throw new Error("outbox: invalid");
    // The journey validates the event itself on handoff.
    return { id, event };
  });
}

const eventId = (event: AppointmentConfirmationReceivedEvent): string => event.provenance.providerMessageId;

export function createScriptedMailIntake(options: { readonly demo: Pick<DemoRuntime, "mutate">; readonly dataDir: string }): ScriptedMailIntake {
  const { demo, dataDir } = options;
  if (typeof dataDir !== "string" || !isAbsolute(dataDir) || dataDir.includes("\0")) throw new TypeError("scripted mail intake: invalid data dir");
  const path = join(dataDir, OUTBOX_FILE);
  // Used only when the outbox file cannot be written. A restart loses it.
  const memory = new Map<string, Held>();

  const failure = (reason: string, inbound: ScriptedMailIntakeResult["inbound"] = "not-run"): ScriptedMailIntakeResult => ({
    source: "scripted",
    status: "error",
    inbound,
    handoffs: [],
    reason,
  });

  return {
    receive: (message) =>
      demo.mutate(async (runtime): Promise<ScriptedMailIntakeResult> => {
        // Fail closed before any inbound work.
        let held: Held[];
        try {
          held = readOutbox(path);
        } catch {
          return failure("outbox-unreadable");
        }
        // Memory holds the newer event after a failed write: it replaces a disk row with the same id.
        for (const entry of memory.values()) {
          const index = held.findIndex((h) => h.id === entry.id);
          if (index === -1) held.push(entry);
          else held[index] = entry;
        }
        // Fail closed before the inbox commits: a committed message with no room for its event would be lost.
        if (held.length >= maxHeldConfirmations) return failure("outbox-full");
        const inbound = await runtime.receiveInboundMessage(message);
        if (inbound.status === "error") return failure(inbound.reason, "error");
        if (inbound.status === "unsupported") return { source: "scripted", status: "unsupported", inbound: "unsupported", handoffs: [] };
        for (const event of inbound.status === "duplicate" ? [] : inbound.confirmations) {
          const id = eventId(event);
          // One message yields at most one confirmation: the cap may be exceeded by that one.
          // The inbox just committed this event: it replaces a held row with the same id, which may be corrupt.
          const index = held.findIndex((h) => h.id === id);
          if (index === -1) held.push({ id, event });
          else held[index] = { id, event };
        }
        // Remaining window: process death between the inbox commit and this write loses the event.
        try {
          writeJsonAtomic(path, held);
          memory.clear();
        } catch {
          for (const entry of held) memory.set(entry.id, entry);
        }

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
