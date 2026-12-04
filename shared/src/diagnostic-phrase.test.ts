import { describe, expect, it } from "vitest";
import { findDiagnosticPhrase } from "./index.js";

describe("findDiagnosticPhrase", () => {
  it.each([
    ["you have", "you have"],
    ["diagnosis of", "diagnosis of"],
    ["diagnosed with", "diagnosed with"],
    ["souffrez de", "souffrez de"],
    ["vous avez", "vous avez"],
    ["diagnostic de", "diagnostic de"],
    ["you suffer from", "you suffer from"],
  ])("finds %s", (phrase, expected) => {
    expect(findDiagnosticPhrase(`x ${phrase} y`)).toBe(expected);
  });

  it("ignores case, punctuation and repeated spaces", () => {
    expect(findDiagnosticPhrase("A DIAGNOSIS, of x")).toBe("diagnosis of");
    expect(findDiagnosticPhrase("you   suffer...from x")).toBe(
      "you suffer from",
    );
  });

  it("normalises with NFKC", () => {
    expect(findDiagnosticPhrase("Ｙｏｕ ｈａｖｅ x")).toBe("you have");
  });

  it("treats an ASCII apostrophe as a word character", () => {
    expect(findDiagnosticPhrase("you'have x")).toBeUndefined();
  });

  it("matches whole words in sequence only", () => {
    expect(findDiagnosticPhrase("Others have a result")).toBeUndefined();
    expect(findDiagnosticPhrase("you can have it read")).toBeUndefined();
    expect(findDiagnosticPhrase("you have")).toBe("you have");
  });

  it("returns the first phrase in list order", () => {
    expect(findDiagnosticPhrase("vous avez, you have")).toBe("you have");
    expect(findDiagnosticPhrase("you suffer from, diagnosis of")).toBe(
      "diagnosis of",
    );
  });

  it("returns undefined for empty or letterless text", () => {
    expect(findDiagnosticPhrase("")).toBeUndefined();
    expect(findDiagnosticPhrase("12 34 !?")).toBeUndefined();
  });
});
