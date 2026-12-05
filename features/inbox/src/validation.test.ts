import { describe, expect, it } from "vitest";
import { inboxLimits } from "./contracts.ts";
import {
  parseMailGatewayResponse,
  parseNormalizedMessage,
  parseScriptedClassificationStep,
} from "./validation.ts";

function validMessage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    providerMessageId: "provider-message-1",
    from: "practice@example.test",
    to: "user@steve.example.test",
    subject: "Synthetic appointment confirmation",
    textBody: "This is synthetic test content.",
    attachments: [],
    receivedAt: "2026-11-27T09:00:00+01:00",
    ...overrides,
  };
}

function attachment(id = "attachment-1", bytes = new Uint8Array([1, 2, 3])) {
  return { id, fileName: `${id}.pdf`, mimeType: "application/pdf", bytes };
}

function withAttachment(overrides: Record<string, unknown>) {
  return { attachments: [{ ...attachment(), ...overrides }] };
}

describe("parseNormalizedMessage", () => {
  it("returns a snapshot of a valid message with a body", () => {
    const input = validMessage({ attachments: [attachment()] });
    expect(parseNormalizedMessage(input)).toEqual(input);
  });

  it("keeps an absent textBody absent", () => {
    const { textBody: _omitted, ...input } = validMessage();
    const parsed = parseNormalizedMessage(input);
    expect(parsed).toEqual(input);
    expect(parsed).not.toHaveProperty("textBody");
  });

  it("copies attachment bytes", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const parsed = parseNormalizedMessage(validMessage({ attachments: [attachment("a", bytes)] }));
    bytes[0] = 99;
    expect(Array.from(parsed?.attachments[0]?.bytes ?? [])).toEqual([1, 2, 3]);
  });

  it.each([
    ["unknown message key", { extra: true }],
    ["unknown attachment key", withAttachment({ extra: true })],
    ["empty provider id", { providerMessageId: "" }],
    ["malformed provider id", { providerMessageId: "bad id" }],
    ["invalid sender", { from: "not-an-email" }],
    ["sender header injection", { from: "safe@example.test\r\nBcc:x@example.test" }],
    ["recipient header injection", { to: "safe@example.test\r\nBcc:x@example.test" }],
    ["subject header injection", { subject: "hello\r\nBcc: x@example.test" }],
    ["subject control character", { subject: "hello\u0007world" }],
    ["oversized subject", { subject: "s".repeat(inboxLimits.subjectCharacters + 1) }],
    ["oversized body", { textBody: "b".repeat(inboxLimits.textBodyCharacters + 1) }],
    ["body not a string", { textBody: 42 }],
    ["receivedAt without timezone", { receivedAt: "2026-11-27T09:00:00" }],
    ["receivedAt impossible date", { receivedAt: "2026-02-30T09:00:00Z" }],
    ["receivedAt hour 24", { receivedAt: "2026-11-27T24:00:00Z" }],
    ["receivedAt century non-leap day", { receivedAt: "2100-02-29T09:00:00Z" }],
    ["receivedAt 1900 non-leap day", { receivedAt: "1900-02-29T09:00:00Z" }],
    ["receivedAt 2025 non-leap day", { receivedAt: "2025-02-29T09:00:00Z" }],
    ["receivedAt April 31", { receivedAt: "2026-04-31T09:00:00Z" }],
    [
      "too many attachments",
      {
        attachments: Array.from({ length: inboxLimits.attachmentCount + 1 }, (_, index) =>
          attachment(`attachment-${index}`),
        ),
      },
    ],
    ["empty attachment bytes", { attachments: [attachment("empty", new Uint8Array())] }],
    [
      "oversized attachment",
      { attachments: [attachment("large", new Uint8Array(inboxLimits.attachmentBytes + 1))] },
    ],
    [
      "oversized attachment total",
      {
        attachments: Array.from({ length: 6 }, (_, index) =>
          attachment(`large-${index}`, new Uint8Array(inboxLimits.attachmentBytes)),
        ),
      },
    ],
    ["duplicate attachment ids", { attachments: [attachment("same"), attachment("same")] }],
    ["file name with ..", withAttachment({ fileName: "../x.pdf" })],
    ["file name with /", withAttachment({ fileName: "a/b.pdf" })],
    ["file name with backslash", withAttachment({ fileName: "a\\b.pdf" })],
    ["file name .", withAttachment({ fileName: "." })],
    ["file name ..", withAttachment({ fileName: ".." })],
    ["MIME type without slash", withAttachment({ mimeType: "pdf" })],
    ["MIME type with two slashes", withAttachment({ mimeType: "a/b/c" })],
    ["attachments not an array", { attachments: "none" }],
    ["bytes not a Uint8Array", withAttachment({ bytes: [1, 2, 3] })],
  ])("rejects %s", (_label, overrides) => {
    expect(parseNormalizedMessage(validMessage(overrides))).toBeUndefined();
  });

  it.each([
    ["subject at the limit", { subject: "s".repeat(inboxLimits.subjectCharacters) }],
    [
      "attachment count at the limit",
      {
        attachments: Array.from({ length: inboxLimits.attachmentCount }, (_, index) =>
          attachment(`attachment-${index}`),
        ),
      },
    ],
    [
      "attachment bytes at the limit",
      { attachments: [attachment("max", new Uint8Array(inboxLimits.attachmentBytes))] },
    ],
    ["receivedAt leap day in 2000", { receivedAt: "2000-02-29T09:00:00Z" }],
    ["receivedAt leap day in 2028", { receivedAt: "2028-02-29T09:00:00Z" }],
    ["receivedAt leap day in 2024", { receivedAt: "2024-02-29T09:00:00Z" }],
    ["receivedAt April 30", { receivedAt: "2026-04-30T09:00:00Z" }],
  ])("accepts %s", (_label, overrides) => {
    expect(parseNormalizedMessage(validMessage(overrides))).toBeDefined();
  });

  it("rejects a non-object message", () => {
    expect(parseNormalizedMessage(null)).toBeUndefined();
  });

  describe("attachment array copy", () => {
    const numericKey = /^(0|[1-9][0-9]*)$/;

    function indexReads(target: unknown[], length?: () => unknown) {
      const reads: number[] = [];
      const proxy = new Proxy(target, {
        get(object, key, receiver) {
          if (typeof key === "string" && numericKey.test(key)) {
            reads.push(Number(key));
          }
          if (key === "length" && length !== undefined) {
            return length();
          }
          return Reflect.get(object, key, receiver);
        },
      });
      return { proxy, reads };
    }

    it.each([
      ["undefined elements", () => undefined],
      ["valid attachments", () => attachment()],
    ])("checks the length before reading any index (%s)", (_label, element) => {
      const target = Array.from({ length: inboxLimits.attachmentCount + 1 }, element);
      const { proxy, reads } = indexReads(target);
      expect(parseNormalizedMessage(validMessage({ attachments: proxy }))).toBeUndefined();
      expect(reads).toEqual([]);
    });

    it("reads the length once and never reads indices at or beyond the limit", () => {
      let lengthReads = 0;
      const { proxy, reads } = indexReads(
        Array.from({ length: inboxLimits.attachmentCount }, () => undefined),
        () => {
          lengthReads += 1;
          return lengthReads === 1 ? inboxLimits.attachmentCount : 1_000_000;
        },
      );
      expect(parseNormalizedMessage(validMessage({ attachments: proxy }))).toBeUndefined();
      expect(reads.length).toBeGreaterThan(0);
      expect(Math.max(...reads)).toBeLessThan(inboxLimits.attachmentCount);
    });

    it("rejects a non-number length without reading any index", () => {
      let coercions = 0;
      const length = {
        valueOf: () => {
          coercions += 1;
          return coercions === 1 ? 0 : 1_000_000;
        },
      };
      const { proxy, reads } = indexReads(
        Array.from({ length: 3 }, () => undefined),
        () => length,
      );
      expect(parseNormalizedMessage(validMessage({ attachments: proxy }))).toBeUndefined();
      expect(reads).toEqual([]);
    });

    it("accepts exactly the attachment count limit", () => {
      const attachments = Array.from({ length: inboxLimits.attachmentCount }, (_, index) =>
        attachment(`attachment-${index}`),
      );
      expect(parseNormalizedMessage(validMessage({ attachments }))?.attachments).toHaveLength(
        inboxLimits.attachmentCount,
      );
    });
  });
});

describe("parseScriptedClassificationStep", () => {
  const confirmation = {
    type: "appointment-confirmation",
    reference: "synthetic-ref",
    startsAt: "2026-12-01T09:00:00+01:00",
    endsAt: "2026-12-01T09:30:00+01:00",
  };

  it.each([
    ["confirmation without practitionerName", confirmation],
    ["confirmation with practitionerName", { ...confirmation, practitionerName: "Dr Synthetic" }],
    ["report", { type: "report", attachmentIds: ["attachment-1", "attachment-2"] }],
    ["report naming ids on no message", { type: "report", attachmentIds: ["not-on-any-message"] }],
    ["unsupported", { type: "unsupported" }],
    ["failure", { type: "failure" }],
  ])("accepts %s", (_label, step) => {
    expect(parseScriptedClassificationStep(step)).toEqual(step);
  });

  it.each([
    ["a non-object", "failure"],
    ["null", null],
    ["an array", [{ type: "failure" }]],
    ["an unknown type", { type: "other" }],
    ["failure with extra keys", { type: "failure", reason: "x" }],
    ["unsupported with extra keys", { type: "unsupported", reason: "x" }],
    ["a report with empty attachmentIds", { type: "report", attachmentIds: [] }],
    [
      "a report with duplicate attachmentIds",
      { type: "report", attachmentIds: ["attachment-1", "attachment-1"] },
    ],
    ["a confirmation with equal dates", { ...confirmation, endsAt: confirmation.startsAt }],
  ])("rejects %s", (_label, step) => {
    expect(parseScriptedClassificationStep(step)).toBeUndefined();
  });
});

describe("parseMailGatewayResponse single reads", () => {
  function countedResponse(fields: Record<string, unknown>) {
    const reads: Record<string, number> = {};
    const response: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      Object.defineProperty(response, key, {
        enumerable: true,
        get() {
          reads[key] = (reads[key] ?? 0) + 1;
          return value;
        },
      });
    }
    return { response, reads };
  }

  it("reads each field of a sent response once", () => {
    const { response, reads } = countedResponse({
      status: "sent",
      providerMessageId: "synthetic-provider-message-1",
      sentAt: "2026-11-27T12:00:00.000Z",
    });
    expect(parseMailGatewayResponse(response)?.status).toBe("sent");
    expect(reads).toEqual({ status: 1, providerMessageId: 1, sentAt: 1 });
  });

  it("reads the status of a not-sent response once", () => {
    const { response, reads } = countedResponse({ status: "not-sent" });
    expect(parseMailGatewayResponse(response)).toEqual({ status: "not-sent" });
    expect(reads).toEqual({ status: 1 });
  });
});
