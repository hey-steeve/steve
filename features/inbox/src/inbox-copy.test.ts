import { expect, it, vi } from "vitest";
import type { NormalizedInboundMessage } from "./contracts.ts";

const parsed: NormalizedInboundMessage[] = [];

vi.mock("./validation.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./validation.ts")>();
  return {
    ...actual,
    parseNormalizedMessage: (input: unknown) => {
      const message = actual.parseNormalizedMessage(input);
      if (message !== undefined) {
        parsed.push(message);
      }
      return message;
    },
  };
});

it("returns document bytes that do not alias the parsed message", async () => {
  const { InMemoryInboxStorage, createInbox } = await import("./index.ts");
  const result = await createInbox({
    classifier: { classify: async () => ({ type: "report", attachmentIds: ["attachment-1"] }) },
    storage: new InMemoryInboxStorage(),
  }).ingestMessage({
    providerMessageId: "provider-message-1",
    from: "practice@example.test",
    to: "user@steve.example.test",
    subject: "Synthetic report",
    attachments: [
      { id: "attachment-1", fileName: "a.pdf", mimeType: "application/pdf", bytes: new Uint8Array([1, 2, 3]) },
    ],
    receivedAt: "2026-11-27T09:00:00+01:00",
  });

  const event = result.status === "processed" ? result.events[0] : undefined;
  if (event?.type !== "document-received") {
    expect.unreachable("Expected a document event");
  }
  const internal = parsed[0]?.attachments[0]?.bytes;
  expect(internal).toBeDefined();
  event.document.bytes.fill(0);
  expect(Array.from(internal ?? [])).toEqual([1, 2, 3]);
});
