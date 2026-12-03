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
    ["65-char id", { ...base, id: `a${"b".repeat(64)}` }],
    ["leading digit id", { ...base, id: "1abc" }],
    ["id with a space", { ...base, id: "a b" }],
    ["id that forges an outcome", { ...base, id: "x outcome=confirmed" }],
    ["sparse turns", { ...base, turns: new Array(1) }],
    ["partly sparse turns", { ...base, turns: [turn, , turn] }],
    ["hole filled by the prototype", { ...base, turns: Object.setPrototypeOf(new Array(1), [turn]) }],
    ["inherited script fields", Object.create(base)],
    ["inherited turn fields", { ...base, turns: [Object.create(turn)] }],
    ["inherited result fields", { ...base, result: Object.create({ kind: "declined" }) }],
    [
      "inherited confirmed fields",
      { ...base, result: Object.create({ kind: "confirmed", confirmationId: "c", slot }) },
    ],
  ];

  it.each(rows)("rejects %s", (_name, script) => {
    expect(() => copyValidScript(script)).toThrow(TypeError);
  });

  it("accepts a 64-char id", () => {
    const id = `a${"b".repeat(63)}`;
    expect(copyValidScript({ ...base, id }).id).toBe(id);
  });

  it("reads each field once, so a changing getter yields one validated copy", () => {
    let reads = 0;
    const script = {
      id: "s",
      get turns() {
        reads += 1;
        return reads === 1 ? [turn] : [];
      },
      result: { kind: "declined" },
    };

    const copy = copyValidScript(script);

    expect(copy).toEqual({ id: "s", turns: [turn], result: { kind: "declined" } });
    expect(reads).toBe(1);
  });

  it("reads turn and result fields once", () => {
    let reads = 0;
    const flipping = {
      speaker: "steve",
      get text() {
        reads += 1;
        return reads === 1 ? "Hello" : "";
      },
    };
    const result = {
      get kind() {
        reads += 1;
        return reads === 2 ? "declined" : "busy";
      },
    };

    const copy = copyValidScript({ id: "s", turns: [flipping], result });

    expect(copy).toEqual({ id: "s", turns: [turn], result: { kind: "declined" } });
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

describe("copyValidScript slot snapshot", () => {
  it("returns the slot value it validated when a getter changes later", () => {
    let reads = 0;
    const changing = {
      get startsAt() {
        reads += 1;
        return reads === 1 ? slot.startsAt : "not a time";
      },
      endsAt: slot.endsAt,
    };
    const copy = copyValidScript({
      ...base,
      result: { kind: "confirmed", confirmationId: "c", slot: changing },
    });
    expect(copy.result).toEqual({ kind: "confirmed", confirmationId: "c", slot });
  });
});
