import { describe, expect, it } from "vitest";
import { demoTagRequired, isScripted, live, provenanceOf, scripted } from "./provenance";

describe("constructors", () => {
  it("stamp the source", () => {
    expect(live({ id: "a" }).source).toBe("live");
    expect(scripted({ id: "a" }).source).toBe("scripted");
  });

  it.each([live, scripted])("freeze the result %#", (make) => {
    expect(Object.isFrozen(make({ id: "a" }))).toBe(true);
  });

  it.each([live, scripted])("throw on an own source property %#", (make) => {
    // @ts-expect-error the type rejects a payload that declares source
    expect(() => make({ id: "a", source: "live" })).toThrow(/source/);
  });
});

describe("demoTagRequired", () => {
  it.each([
    ["live", false],
    ["scripted", true],
    ["Scripted", true],
    ["Live", true],
    ["", true],
    [undefined, true],
    [null, true],
    [0, true],
  ])("source %j gives %s", (source, expected) => {
    expect(demoTagRequired(source)).toBe(expected);
    expect(demoTagRequired({ source })).toBe(expected);
    expect(isScripted({ source })).toBe(expected);
  });

  it("treats an item without source as scripted", () => {
    expect(demoTagRequired({})).toBe(true);
  });
});

describe("provenanceOf", () => {
  it("counts and flags mixed", () => {
    expect(provenanceOf([live({}), scripted({}), scripted({})])).toEqual({ live: 1, scripted: 2, mixed: true });
  });
  it("is not mixed when uniform or empty", () => {
    expect(provenanceOf([live({})])).toEqual({ live: 1, scripted: 0, mixed: false });
    expect(provenanceOf([scripted({})])).toEqual({ live: 0, scripted: 1, mixed: false });
    expect(provenanceOf([])).toEqual({ live: 0, scripted: 0, mixed: false });
  });
  it("counts a bad value as scripted", () => {
    expect(provenanceOf([{ source: "x" }, live({})])).toEqual({ live: 1, scripted: 1, mixed: true });
  });
});
