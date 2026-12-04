import { describe, expect, it } from "vitest";
import {
  gatewayRequestOf,
  parseMailGatewayRequest,
  parseMailGatewayResponse,
  parseSendDocumentRequest,
} from "./validation.ts";

const attachment = () => ({
  id: "synthetic-document-1",
  fileName: "synthetic-report.pdf",
  mimeType: "application/pdf",
  bytes: new Uint8Array([4, 5, 6]),
});

function sendRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    requestId: "delivery-request-1",
    practitionerEmail: "practitioner@example.test",
    subject: "Synthetic document",
    attachments: [attachment()],
    authorization: { authorized: true },
    ...overrides,
  };
}

function gatewayRequest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    requestId: "delivery-request-1",
    to: "practitioner@example.test",
    subject: "Synthetic document",
    attachments: [attachment()],
    ...overrides,
  };
}

describe("parseSendDocumentRequest", () => {
  it("accepts a valid request", () => {
    expect(parseSendDocumentRequest(sendRequest())).toMatchObject({ ok: true });
  });

  it.each([
    ["non-record", "text", "invalid"],
    ["array", [], "invalid"],
    ["unknown key", sendRequest({ cc: "other@example.test" }), "invalid"],
    [
      "authorization with extra key",
      sendRequest({ authorization: { authorized: true, role: "admin" } }),
      "not-authorized",
    ],
    ["string authorized", sendRequest({ authorization: { authorized: "true" } }), "not-authorized"],
  ])("rejects %s", (_label, value, reason) => {
    expect(parseSendDocumentRequest(value)).toEqual({ ok: false, reason });
  });
});

describe("gatewayRequestOf", () => {
  it("copies attachment bytes", () => {
    const parsed = parseSendDocumentRequest(sendRequest());
    if (!parsed.ok) {
      throw new Error("expected a valid request");
    }
    const copy = gatewayRequestOf(parsed.request);
    copy.attachments[0]?.bytes.fill(0);
    expect(parsed.request.attachments[0]?.bytes).toEqual(new Uint8Array([4, 5, 6]));
    expect(copy.to).toBe("practitioner@example.test");
  });
});

describe("parseMailGatewayRequest", () => {
  it("accepts a valid request", () => {
    expect(parseMailGatewayRequest(gatewayRequest())).toMatchObject({
      to: "practitioner@example.test",
    });
  });

  it.each([
    ["unknown key", gatewayRequest({ cc: "other@example.test" })],
    ["empty attachment list", gatewayRequest({ attachments: [] })],
    [
      "empty attachment",
      gatewayRequest({ attachments: [{ ...attachment(), bytes: new Uint8Array() }] }),
    ],
  ])("rejects %s", (_label, value) => {
    expect(parseMailGatewayRequest(value)).toBeUndefined();
  });
});

describe("parseMailGatewayResponse", () => {
  const sent = {
    status: "sent",
    providerMessageId: "gateway-message-1",
    sentAt: "2026-11-27T11:00:00.000Z",
  };

  it("accepts sent and not-sent", () => {
    expect(parseMailGatewayResponse(sent)).toEqual(sent);
    expect(parseMailGatewayResponse({ status: "not-sent" })).toEqual({ status: "not-sent" });
  });

  it.each([
    ["extra key on sent", { ...sent, extra: true }],
    ["calendar-invalid sentAt", { ...sent, sentAt: "2026-02-30T10:00:00Z" }],
    ["extra key on not-sent", { status: "not-sent", extra: true }],
  ])("rejects %s", (_label, value) => {
    expect(parseMailGatewayResponse(value)).toBeUndefined();
  });
});
