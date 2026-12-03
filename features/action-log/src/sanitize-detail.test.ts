import { describe, expect, it } from "vitest";
import { MAX_DETAIL_LENGTH, sanitizeDetail } from "./sanitize-detail.ts";

const key = `${["xai", "-"].join("")}abcd1234efgh`;
const antKey = `${["sk", "ant", "api03"].join("-")}-abcdefgh12345678`;

describe("sanitizeDetail", () => {
  it.each([
    ["key", `failed with ${key} today`, "failed with [redacted] today"],
    ["bearer", "sent Bearer abc.def-123 now", "sent [redacted] now"],
    ["email", "mail to jane.doe@example.org ok", "mail to [redacted] ok"],
    ["unicode domain", "mail to jane@exämple.org ok", "mail to [redacted] ok"],
    ["accented local part", "mail to hélène@example.org ok", "mail to [redacted] ok"],
    ["uppercase accented email", "HÉLÈNE@EXÄMPLE.ORG", "[redacted]"],
    ["devanagari tld", "mail to jane@example.भारत ok", "mail to [redacted] ok"],
    ["devanagari local part", "mail to नमस्ते@example.org ok", "mail to [redacted] ok"],
    ["decomposed accent local part", "h\u0301elene@example.org", "[redacted]"],
    ["punycode tld", "mail to jane@example.xn--p1ai ok", "mail to [redacted] ok"],
    ["uppercase punycode tld", "JANE@EXAMPLE.XN--P1AI", "[redacted]"],
    ["9-digit run", "id 123456789 seen", "id [redacted] seen"],
    ["phone with spaces", "call 06 12 34 56 78 now", "call [redacted] now"],
    ["phone with dots and dashes", "06.12.34.56.78 / 06-12-34-56-78", "[redacted] / [redacted]"],
    ["8 digits kept", "ref 12345678 ok", "ref 12345678 ok"],
    ["control characters", "a\u0000b\n\n c\t\td", "a b c d"],
    ["nbsp phone", "call 06\u00a012\u00a034\u00a056\u00a078", "call [redacted]"],
    ["narrow nbsp phone", "06\u202f12\u202f34\u202f56\u202f78", "[redacted]"],
    ["control after Bearer", "Bearer\u0000abc.def-123", "[redacted]"],
    ["zero width in key", `${key.slice(0, 4)}\u200b${key.slice(4)}`, "[redacted]"],
    ["fullwidth digits", "call ０６ １２ ３４ ５６ ７８", "call [redacted]"],
    ["uppercase key", key.toUpperCase(), "[redacted]"],
    ["anthropic key", `error ${antKey}`, "error [redacted]"],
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
