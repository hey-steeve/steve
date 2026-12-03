import { parseActionLogEntry, parseNewActionLogEntry } from "@steve/shared";
import type {
  ActionActor,
  ActionLogEntry,
  ActionLogWriter,
  ActionSubject,
  NewActionLogEntry,
} from "@steve/shared";
import { sanitizeDetail } from "./sanitize-detail.ts";
import type { ActionLogStorage } from "./storage.ts";

export type ActionLogQuery = {
  readonly actorKind?: ActionActor["kind"];
  readonly subject?: ActionSubject;
};

export type ActionLog = ActionLogWriter & {
  readonly read: (
    query?: ActionLogQuery,
  ) => Promise<readonly ActionLogEntry[]>;
};

export function createActionLog(options: {
  readonly storage: ActionLogStorage;
  readonly generateId: () => string;
}): ActionLog {
  const { storage, generateId } = options;
  return {
    async append(input: NewActionLogEntry) {
      const parsed = parseNewActionLogEntry(input);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const { outcome, ...rest } = parsed.value;
      const seq = (storage.readAll().at(-1)?.seq ?? 0) + 1;
      const detail =
        outcome.detail === undefined ? "" : sanitizeDetail(outcome.detail);
      const entry: ActionLogEntry = {
        ...rest,
        outcome:
          detail === ""
            ? { status: outcome.status }
            : { status: outcome.status, detail },
        id: generateId(),
        seq,
      };
      if (!parseActionLogEntry(entry).ok) {
        throw new Error("action log: generateId returned an invalid id");
      }
      if (!storage.append(entry).ok) {
        return { ok: false, error: { kind: "full" } };
      }
      return { ok: true, value: structuredClone(entry) };
    },
    async read(query = {}) {
      return storage
        .readAll()
        .filter(
          (e) =>
            (query.actorKind === undefined ||
              e.actor.kind === query.actorKind) &&
            (query.subject === undefined ||
              (e.subject.kind === query.subject.kind &&
                e.subject.id === query.subject.id)),
        )
        .map((e) => structuredClone(e));
    },
  };
}
