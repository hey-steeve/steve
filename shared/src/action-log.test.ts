import { describe, expect, expectTypeOf, it } from "vitest";
import {
  actionActorKinds,
  actionKinds,
  actionOutcomes,
  actionSubjectKinds,
  parseActionLogEntry,
  parseNewActionLogEntry,
} from "./index.js";
import { isIsoTimestamp } from "./contract-error.js";
import type {
  ActionActor,
  ActionLogAppendError,
  ActionLogEntry,
  ActionLogWriter,
  ContractError,
  NewActionLogEntry,
} from "./index.js";

const newEntry = {
  actor: { kind: "partner", partnerId: "partner-1", simulated: true },
  action: "call",
  at: "2026-12-03T09:30:00Z",
  outcome: { status: "failure", detail: "no-answer" },
  subject: { kind: "call", id: "call-1" },
} satisfies NewActionLogEntry;

const entry = { ...newEntry, id: "entry-1", seq: 1 } satisfies ActionLogEntry;

function paths(result: {
  readonly ok: boolean;
  readonly error?: ContractError;
}): readonly string[] {
  return result.error?.issues.map((issue) => issue.path) ?? [];
}

function withPatch(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...base, ...patch };
}

describe("parseNewActionLogEntry", () => {
  it("returns a deep-equal copy, not the input", () => {
    const result = parseNewActionLogEntry(newEntry);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(newEntry);
    expect(result.value).not.toBe(newEntry);
    expect(result.value.actor).not.toBe(newEntry.actor);
    expect(result.value.outcome).not.toBe(newEntry.outcome);
    expect(result.value.subject).not.toBe(newEntry.subject);
  });

  it("accepts steve and user actors and an outcome without detail", () => {
    for (const actor of [{ kind: "steve" }, { kind: "user" }]) {
      const result = parseNewActionLogEntry({
        ...newEntry,
        actor,
        outcome: { status: "success" },
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.actor).toEqual(actor);
        expect(result.value.outcome).toEqual({ status: "success" });
        expect("detail" in result.value.outcome).toBe(false);
      }
    }
  });

  it.each<[string, unknown, string]>([
    ["non-object input", "nope", ""],
    ["null input", null, ""],
    ["array input", [], ""],
    ["unknown top-level key", withPatch(newEntry, { extra: 1 }), "extra"],
    ["missing actor", withPatch(newEntry, { actor: undefined }), "actor"],
    ["actor wrong type", withPatch(newEntry, { actor: "steve" }), "actor"],
    [
      "bad actor kind",
      withPatch(newEntry, { actor: { kind: "robot" } }),
      "actor.kind",
    ],
    [
      "partner without partnerId",
      withPatch(newEntry, { actor: { kind: "partner", simulated: true } }),
      "actor.partnerId",
    ],
    [
      "partner with empty partnerId",
      withPatch(newEntry, {
        actor: { kind: "partner", partnerId: "", simulated: true },
      }),
      "actor.partnerId",
    ],
    [
      "partner simulated false",
      withPatch(newEntry, {
        actor: { kind: "partner", partnerId: "p", simulated: false },
      }),
      "actor.simulated",
    ],
    [
      "partner simulated missing",
      withPatch(newEntry, { actor: { kind: "partner", partnerId: "p" } }),
      "actor.simulated",
    ],
    [
      "partner unknown key",
      withPatch(newEntry, {
        actor: { kind: "partner", partnerId: "p", simulated: true, x: 1 },
      }),
      "actor.x",
    ],
    [
      "steve with extra key",
      withPatch(newEntry, { actor: { kind: "steve", partnerId: "p" } }),
      "actor.partnerId",
    ],
    [
      "user with extra key",
      withPatch(newEntry, { actor: { kind: "user", simulated: true } }),
      "actor.simulated",
    ],
    ["missing action", withPatch(newEntry, { action: undefined }), "action"],
    ["action wrong type", withPatch(newEntry, { action: 3 }), "action"],
    ["bad action value", withPatch(newEntry, { action: "delete" }), "action"],
    ["missing at", withPatch(newEntry, { at: undefined }), "at"],
    ["at wrong type", withPatch(newEntry, { at: 1764754200000 }), "at"],
    [
      "at without zone",
      withPatch(newEntry, { at: "2026-12-03T09:30:00" }),
      "at",
    ],
    [
      "at not a date",
      withPatch(newEntry, { at: "2026-13-45T09:30:00Z" }),
      "at",
    ],
    ["at free text", withPatch(newEntry, { at: "tomorrow" }), "at"],
    ["missing outcome", withPatch(newEntry, { outcome: undefined }), "outcome"],
    ["outcome wrong type", withPatch(newEntry, { outcome: "ok" }), "outcome"],
    [
      "bad outcome status",
      withPatch(newEntry, { outcome: { status: "maybe" } }),
      "outcome.status",
    ],
    [
      "empty detail",
      withPatch(newEntry, { outcome: { status: "failure", detail: "" } }),
      "outcome.detail",
    ],
    [
      "detail wrong type",
      withPatch(newEntry, { outcome: { status: "failure", detail: 4 } }),
      "outcome.detail",
    ],
    [
      "outcome unknown key",
      withPatch(newEntry, { outcome: { status: "success", why: "x" } }),
      "outcome.why",
    ],
    ["missing subject", withPatch(newEntry, { subject: undefined }), "subject"],
    ["subject wrong type", withPatch(newEntry, { subject: 1 }), "subject"],
    [
      "bad subject kind",
      withPatch(newEntry, { subject: { kind: "vault", id: "x" } }),
      "subject.kind",
    ],
    [
      "empty subject id",
      withPatch(newEntry, { subject: { kind: "call", id: "" } }),
      "subject.id",
    ],
    [
      "subject id wrong type",
      withPatch(newEntry, { subject: { kind: "call", id: 1 } }),
      "subject.id",
    ],
    [
      "subject unknown key",
      withPatch(newEntry, { subject: { kind: "call", id: "c", x: 1 } }),
      "subject.x",
    ],
    ["unexpected id", withPatch(newEntry, { id: "entry-1" }), "id"],
    ["unexpected seq", withPatch(newEntry, { seq: 1 }), "seq"],
  ])("rejects %s", (_name, input, path) => {
    const result = parseNewActionLogEntry(input);
    expect(result.ok).toBe(false);
    expect(paths(result.ok ? { ok: true } : result)).toEqual([path]);
  });
});

describe("parseActionLogEntry", () => {
  it("returns a deep-equal copy, not the input", () => {
    const result = parseActionLogEntry(entry);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(entry);
    expect(result.value).not.toBe(entry);
    expect(result.value.actor).not.toBe(entry.actor);
  });

  it("ignores inherited properties", () => {
    const result = parseActionLogEntry(Object.create(entry));
    expect(result.ok).toBe(false);
    expect(paths(result.ok ? { ok: true } : result)).toEqual([
      "actor",
      "action",
      "at",
      "outcome",
      "subject",
      "id",
      "seq",
    ]);
  });

  it("rejects an own __proto__ key", () => {
    const result = parseNewActionLogEntry(
      JSON.parse(
        `{"__proto__":{"x":1},"actor":{"kind":"user"},"action":"call","at":"2026-12-03T09:30:00Z","outcome":{"status":"success"},"subject":{"kind":"call","id":"c"}}`,
      ),
    );
    expect(result.ok).toBe(false);
    expect(paths(result.ok ? { ok: true } : result)).toEqual(["__proto__"]);
  });

  it.each<[string, unknown, string]>([
    ["non-object input", 42, ""],
    ["unknown key", withPatch(entry, { extra: true }), "extra"],
    ["missing id", withPatch(entry, { id: undefined }), "id"],
    ["empty id", withPatch(entry, { id: "" }), "id"],
    ["id wrong type", withPatch(entry, { id: 7 }), "id"],
    ["missing seq", withPatch(entry, { seq: undefined }), "seq"],
    ["seq wrong type", withPatch(entry, { seq: "1" }), "seq"],
    ["seq zero", withPatch(entry, { seq: 0 }), "seq"],
    ["seq negative", withPatch(entry, { seq: -1 }), "seq"],
    ["seq fractional", withPatch(entry, { seq: 1.5 }), "seq"],
    ["seq NaN", withPatch(entry, { seq: Number.NaN }), "seq"],
    ["seq Infinity", withPatch(entry, { seq: Infinity }), "seq"],
    ["bad action", withPatch(entry, { action: "x" }), "action"],
    ["bad at", withPatch(entry, { at: "nope" }), "at"],
    [
      "partner simulated false",
      withPatch(entry, {
        actor: { kind: "partner", partnerId: "p", simulated: false },
      }),
      "actor.simulated",
    ],
  ])("rejects %s", (_name, input, path) => {
    const result = parseActionLogEntry(input);
    expect(result.ok).toBe(false);
    expect(paths(result.ok ? { ok: true } : result)).toEqual([path]);
  });
});

describe("new action and subject kinds", () => {
  it.each([
    "document-stored",
    "document-summarized",
    "email-received",
    "document-sent",
    "email-confirmation-received",
    "email-confirmation-validated",
  ])("accepts action kind %s", (action) => {
    expect(parseNewActionLogEntry({ ...newEntry, action }).ok).toBe(true);
  });

  it.each(["document", "email"])("accepts subject kind %s", (kind) => {
    const result = parseNewActionLogEntry({
      ...newEntry,
      subject: { kind, id: "s-1" },
    });
    expect(result.ok).toBe(true);
  });

  it("still rejects unknown kinds", () => {
    const action = parseNewActionLogEntry({
      ...newEntry,
      action: "document-deleted",
    });
    expect(paths(action.ok ? { ok: true } : action)).toEqual(["action"]);
    const subject = parseNewActionLogEntry({
      ...newEntry,
      subject: { kind: "vault", id: "s-1" },
    });
    expect(paths(subject.ok ? { ok: true } : subject)).toEqual([
      "subject.kind",
    ]);
  });
});

describe("types", () => {
  it("lists the closed value sets", () => {
    expect(actionActorKinds).toEqual(["steve", "partner", "user"]);
    expect(actionKinds).toEqual([
      "proposal",
      "call",
      "booking",
      "notification-sent",
      "answer",
      "synthesis",
      "document-stored",
      "document-summarized",
      "email-received",
      "document-sent",
      "email-confirmation-received",
      "email-confirmation-validated",
    ]);
    expect(actionOutcomes).toEqual(["success", "failure"]);
    expect(actionSubjectKinds).toEqual([
      "proposal",
      "call",
      "booking",
      "appointment",
      "notification",
      "answer",
      "observation",
      "synthesis",
      "document",
      "email",
    ]);
  });

  it("keeps the writer append-only", () => {
    expectTypeOf<keyof ActionLogWriter>().toEqualTypeOf<"append">();
    expectTypeOf<ActionLogAppendError>().toEqualTypeOf<
      ContractError | { readonly kind: "full" }
    >();
  });

  it("forbids illegal actors", () => {
    // @ts-expect-error partner must be simulated
    const missing: ActionActor = { kind: "partner", partnerId: "p" };
    const notSimulated: ActionActor = {
      kind: "partner",
      partnerId: "p",
      // @ts-expect-error simulated can only be true
      simulated: false,
    };
    // @ts-expect-error steve takes no partnerId
    const extra: ActionActor = { kind: "steve", partnerId: "p" };
    expect([missing, notSimulated, extra]).toHaveLength(3);
  });
});

describe("calendar-valid timestamps", () => {
  it.each([
    ["30 Feb 2026", "2026-02-30T09:30:00Z", false],
    ["31 Apr", "2026-04-31T09:30:00Z", false],
    ["31 Jun", "2026-06-31T09:30:00Z", false],
    ["31 Sep", "2026-09-31T09:30:00Z", false],
    ["31 Nov", "2026-11-31T09:30:00Z", false],
    ["29 Feb 2025 (not leap)", "2025-02-29T09:30:00Z", false],
    ["29 Feb 2100 (not leap)", "2100-02-29T09:30:00Z", false],
    ["29 Feb 2028 (leap)", "2028-02-29T09:30:00Z", true],
    ["29 Feb 2000 (leap)", "2000-02-29T09:30:00Z", true],
    ["31 Jan", "2026-01-31T09:30:00Z", true],
    ["30 Apr", "2026-04-30T09:30:00Z", true],
    ["31 Jan with offset", "2026-01-31T23:30:00+02:00", true],
    ["fractional seconds", "2026-01-31T23:30:00.123-05:00", true],
  ])("%s", (_name, at, valid) => {
    expect(isIsoTimestamp(at)).toBe(valid);
    const result = parseNewActionLogEntry(withPatch(newEntry, { at }));
    expect(result.ok).toBe(valid);
    if (!valid) expect(paths(result.ok ? { ok: true } : result)).toEqual(["at"]);
  });
});
