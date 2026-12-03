import { describe, expect, it } from "vitest";
import { MAX_DETAIL_LENGTH, sanitizeDetail } from "./sanitize-detail.ts";

const key = `${["xai", "-"].join("")}abcd1234efgh`;

describe("sanitizeDetail", () => {
  it.each([
    ["key", `failed with ${key} today`, "failed with [redacted] today"],
    ["bearer", "sent Bearer abc.def-123 now", "sent [redacted] now"],
    ["email", "mail to jane.doe@example.org ok", "mail to [redacted] ok"],
    ["9-digit run", "id 123456789 seen", "id [redacted] seen"],
    ["phone with spaces", "call 06 12 34 56 78 now", "call [redacted] now"],
    ["phone with dots and dashes", "06.12.34.56.78 / 06-12-34-56-78", "[redacted] / [redacted]"],
    ["8 digits kept", "ref 12345678 ok", "ref 12345678 ok"],
    ["control characters", "a\u0000b\n\n c\t\td", "a b c d"],
    ["empty string", "", ""],
    ["no secret", "Booking confirmed with the practice.", "Booking confirmed with the practice."],
  ])("%s", (_name, input, expected) => {
    expect(sanitizeDetail(input)).toBe(expected);
  });

  it("keeps a text of exactly 200 characters", () => {
    const text = "a".repeat(MAX_DETAIL_LENGTH);
    expect(sanitizeDetail(text)).toBe(text);
  });

  it("cuts a text of 201 characters to 200 ending with an ellipsis", () => {
    const out = sanitizeDetail("a".repeat(MAX_DETAIL_LENGTH + 1));
    expect(out).toBe(`${"a".repeat(MAX_DETAIL_LENGTH - 1)}…`);
    expect(out).toHaveLength(MAX_DETAIL_LENGTH);
  });

  it("redacts a key that straddles the cap boundary before the cut", () => {
    const out = sanitizeDetail(`${"a".repeat(MAX_DETAIL_LENGTH - 6)} ${key}`);
    expect(out).toBe(`${"a".repeat(MAX_DETAIL_LENGTH - 6)} [redacted]`.slice(0, MAX_DETAIL_LENGTH - 1) + "…");
    expect(out).not.toContain("xai");
    expect(out).not.toContain("abcd");
  });

  it("does not leave a lone surrogate when an emoji sits at the cut", () => {
    const out = sanitizeDetail(`${"a".repeat(MAX_DETAIL_LENGTH - 2)}😀😀`);
    expect(out).toBe(`${"a".repeat(MAX_DETAIL_LENGTH - 2)}…`);
    expect(() => encodeURIComponent(out)).not.toThrow();
  });
});
