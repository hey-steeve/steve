import { describe, expect, it } from "vitest";

import { copyScript, copyValidScript } from "./call-script.ts";
import { confirmedScript, declinedScript, noAnswerScript } from "./call-script-fixtures.ts";

const turn = { speaker: "steve", text: "Hello" };
const slot = {
  startsAt: "2026-12-01T10:00:00+01:00",
  endsAt: "2026-12-01T10:30:00+01:00",
};
const base = { id: "s", turns: [turn], result: { kind: "declined" } };

describe("copyValidScript", () => {
  const rows: readonly (readonly [string, unknown])[] = [
    ["empty id", { ...base, id: " " }],
    ["empty turns", { ...base, turns: [] }],
    ["21 turns", { ...base, turns: Array.from({ length: 21 }, () => turn) }],
    ["empty text", { ...base, turns: [{ speaker: "steve", text: "" }] }],
    ["long text", { ...base, turns: [{ speaker: "steve", text: "x".repeat(501) }] }],
    ["bad speaker", { ...base, turns: [{ speaker: "user", text: "Hi" }] }],
    ["bad result", { ...base, result: { kind: "busy" } }],
    ["bad slot", { ...base, result: { kind: "confirmed", confirmationId: "c", slot: { startsAt: "x", endsAt: "y" } } }],
    ["empty confirmation", { ...base, result: { kind: "confirmed", confirmationId: "", slot } }],
    ["not an object", null],
  ];

  it.each(rows)("rejects %s", (_name, script) => {
    expect(() => copyValidScript(script)).toThrow(TypeError);
  });

  it("accepts the fixtures and copies them deeply", () => {
    for (const script of [confirmedScript, declinedScript, noAnswerScript]) {
      const copy = copyValidScript(script);
      expect(copy).toEqual(script);
      expect(copy).not.toBe(script);
      expect(copyScript(copy)).toEqual(script);
    }
  });
});
