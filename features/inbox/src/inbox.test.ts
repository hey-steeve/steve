import { describe, expect, it, vi } from "vitest";
import {
  InMemoryInboxStorage,
  createInbox,
  inboxLimits,
  type InboxStorage,
  type InboundMessageClassifier,
  type NormalizedInboundMessage,
} from "./index.ts";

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

const fixedClock = { now: () => "2026-11-27T10:00:00.000Z" };

function inboxWith(
  classify: InboundMessageClassifier["classify"],
  storage?: InboxStorage,
  clock = fixedClock,
) {
  return createInbox({
    classifier: { classify },
    storage: storage ?? new InMemoryInboxStorage(),
    clock,
  });
}

const storageFailure = {
  status: "failed",
  error: { code: "STORAGE_FAILURE", message: "Inbox storage is unavailable." },
};

describe("inbound Inbox lifecycle", () => {
  it("returns an explicit appointment confirmation for owner validation", async () => {
    const result = await inboxWith(async () => ({
      type: "appointment-confirmation",
      reference: "synthetic-ref-1",
      startsAt: "2026-12-01T09:00:00+01:00",
      endsAt: "2026-12-01T09:30:00+01:00",
      practitionerName: "Dr Synthetic",
    })).ingestMessage(validMessage());

    expect(result).toEqual({
      status: "processed",
      events: [
        {
          type: "appointment-confirmation-received",
          provenance: {
            providerMessageId: "provider-message-1",
            from: "practice@example.test",
            to: "user@steve.example.test",
            subject: "Synthetic appointment confirmation",
            receivedAt: "2026-11-27T09:00:00+01:00",
          },
          confirmation: {
            reference: "synthetic-ref-1",
            startsAt: "2026-12-01T09:00:00+01:00",
            endsAt: "2026-12-01T09:30:00+01:00",
            practitionerName: "Dr Synthetic",
          },
          requiresOwnerValidation: true,
        },
      ],
    });
  });

  it("returns unverified document events only for attachments named by a report", async () => {
    const result = await inboxWith(async () => ({
      type: "report",
      attachmentIds: ["attachment-2"],
    })).ingestMessage(
      validMessage({ attachments: [attachment("attachment-1"), attachment("attachment-2")] }),
    );

    expect(result.status).toBe("processed");
    if (result.status !== "processed") return;
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      type: "document-received",
      verification: "unverified",
      document: { id: "attachment-2" },
    });
  });

  it("maps explicit unsupported and invalid classifier output", async () => {
    const explicit = await inboxWith(async () => ({ type: "unsupported" })).ingestMessage(
      validMessage(),
    );
    const ambiguous = await inboxWith(async () => ({
      type: "unsupported",
      attachmentIds: ["attachment-1"],
    })).ingestMessage(validMessage());
    const invalid = await inboxWith(async () => ({
      type: "report",
      attachmentIds: "not-an-array",
    })).ingestMessage(validMessage());
    const unknown = await inboxWith(async () => ({ type: "mystery" })).ingestMessage(
      validMessage(),
    );

    expect(explicit).toMatchObject({ status: "unsupported", reason: "message-unsupported" });
    for (const result of [ambiguous, invalid, unknown]) {
      expect(result).toMatchObject({
        status: "unsupported",
        reason: "invalid-classifier-output",
      });
    }
  });

  it("contains classifier exceptions without recording and permits a retry", async () => {
    let attempts = 0;
    const inbox = inboxWith(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("sensitive classifier detail");
      }
      return { type: "unsupported" };
    });

    const first = await inbox.ingestMessage(validMessage());
    const retry = await inbox.ingestMessage(validMessage());

    expect(first).toEqual({
      status: "failed",
      error: {
        code: "CLASSIFICATION_FAILURE",
        message: "The inbound message could not be classified.",
      },
    });
    expect(JSON.stringify(first)).not.toContain("sensitive classifier detail");
    expect(retry.status).toBe("unsupported");
    expect(attempts).toBe(2);
  });

  it("returns duplicate with no events and classifies once", async () => {
    const classify = vi.fn(async () => ({
      type: "appointment-confirmation",
      reference: "synthetic-ref-1",
      startsAt: "2026-12-01T09:00:00+01:00",
      endsAt: "2026-12-01T09:30:00+01:00",
    }));
    const inbox = inboxWith(classify);

    expect((await inbox.ingestMessage(validMessage())).status).toBe("processed");
    const second = await inbox.ingestMessage(validMessage());
    expect(second).toEqual({ status: "duplicate" });
    expect(second).not.toHaveProperty("events");
    expect(classify).toHaveBeenCalledTimes(1);
  });

  it("lets only one concurrent ingestion publish events", async () => {
    const inbox = inboxWith(async () => ({ type: "unsupported" }));
    const results = await Promise.all([
      inbox.ingestMessage(validMessage()),
      inbox.ingestMessage(validMessage()),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["duplicate", "unsupported"]);
    expect(results.find((result) => result.status === "duplicate")).toEqual({
      status: "duplicate",
    });
  });

  it("lets only one concurrent ingestion publish a confirmation event", async () => {
    const inbox = inboxWith(async () => ({
      type: "appointment-confirmation",
      reference: "synthetic-ref-1",
      startsAt: "2026-12-01T09:00:00+01:00",
      endsAt: "2026-12-01T09:30:00+01:00",
    }));
    const results = await Promise.all([
      inbox.ingestMessage(validMessage()),
      inbox.ingestMessage(validMessage()),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["duplicate", "processed"]);
    const processed = results.find((result) => result.status === "processed");
    expect(processed).toMatchObject({
      events: [
        { type: "appointment-confirmation-received", requiresOwnerValidation: true },
      ],
    });
    expect(processed !== undefined && "events" in processed ? processed.events : []).toHaveLength(1);
    const duplicate = results.find((result) => result.status === "duplicate");
    expect(duplicate).toEqual({ status: "duplicate" });
    expect(duplicate).not.toHaveProperty("events");
  });

  it("contains storage exceptions on get and on create", async () => {
    const onGet: InboxStorage = {
      getInbound: async () => {
        throw new Error("database connection string");
      },
      createInbound: async () => "created",
      claimOutbound: async () => ({ status: "claimed" }),
      completeOutbound: async () => undefined,
      releaseOutbound: async () => undefined,
    };
    const onCreate: InboxStorage = {
      getInbound: async () => undefined,
      createInbound: async () => {
        throw new Error("database connection string");
      },
      claimOutbound: async () => ({ status: "claimed" }),
      completeOutbound: async () => undefined,
      releaseOutbound: async () => undefined,
    };
    for (const storage of [onGet, onCreate]) {
      const result = await inboxWith(async () => ({ type: "unsupported" }), storage).ingestMessage(
        validMessage(),
      );
      expect(result).toEqual(storageFailure);
      expect(JSON.stringify(result)).not.toContain("database connection string");
    }
  });

  it.each([
    ["empty provider id", { providerMessageId: "" }],
    ["malformed provider id", { providerMessageId: "bad id" }],
    ["invalid sender", { from: "not-an-email" }],
    ["sender header injection", { from: "safe@example.test\r\nBcc:x@example.test" }],
    ["subject header injection", { subject: "hello\r\nBcc: x@example.test" }],
    ["oversized body", { textBody: "b".repeat(inboxLimits.textBodyCharacters + 1) }],
    [
      "too many attachments",
      {
        attachments: Array.from({ length: inboxLimits.attachmentCount + 1 }, (_, index) =>
          attachment(`attachment-${index}`),
        ),
      },
    ],
    ["empty attachment", { attachments: [attachment("empty", new Uint8Array())] }],
    ["path-like file name", { attachments: [{ ...attachment(), fileName: "../synthetic.pdf" }] }],
  ])("rejects %s", async (_label, overrides) => {
    const classify = vi.fn(async () => ({ type: "unsupported" }));
    const result = await inboxWith(classify).ingestMessage(validMessage(overrides));
    expect(result).toMatchObject({ status: "failed", error: { code: "INVALID_MESSAGE" } });
    expect(classify).not.toHaveBeenCalled();
  });

  it.each([
    ["missing report attachment", { type: "report", attachmentIds: ["absent"] }],
    [
      "empty confirmation reference",
      {
        type: "appointment-confirmation",
        reference: "",
        startsAt: "2026-12-01T09:00:00+01:00",
        endsAt: "2026-12-01T09:30:00+01:00",
      },
    ],
    [
      "confirmation without timezone",
      {
        type: "appointment-confirmation",
        reference: "synthetic-ref",
        startsAt: "2026-12-01T09:00:00",
        endsAt: "2026-12-01T09:30:00",
      },
    ],
    [
      "confirmation with reversed dates",
      {
        type: "appointment-confirmation",
        reference: "synthetic-ref",
        startsAt: "2026-12-01T10:00:00+01:00",
        endsAt: "2026-12-01T09:30:00+01:00",
      },
    ],
    [
      "confirmation with an impossible calendar date",
      {
        type: "appointment-confirmation",
        reference: "synthetic-ref",
        startsAt: "2026-02-30T09:00:00+01:00",
        endsAt: "2026-02-30T09:30:00+01:00",
      },
    ],
    ["report with empty attachmentIds", { type: "report", attachmentIds: [] }],
    [
      "report with duplicate attachmentIds",
      { type: "report", attachmentIds: ["attachment-1", "attachment-1"] },
    ],
    [
      "confirmation with equal dates",
      {
        type: "appointment-confirmation",
        reference: "synthetic-ref",
        startsAt: "2026-12-01T09:00:00+01:00",
        endsAt: "2026-12-01T09:00:00+01:00",
      },
    ],
  ])("treats %s as invalid classifier output", async (_label, classification) => {
    const result = await inboxWith(async () => classification).ingestMessage(
      validMessage({ attachments: [attachment()] }),
    );
    expect(result).toMatchObject({ status: "unsupported", reason: "invalid-classifier-output" });
  });

  it("fails with a storage failure on an invalid clock value and does not record", async () => {
    const storage = new InMemoryInboxStorage();
    const classify = vi.fn(async () => ({ type: "unsupported" }));
    const badClock = { now: () => "not-a-date" };
    const result = await inboxWith(classify, storage, badClock).ingestMessage(validMessage());
    expect(result).toEqual(storageFailure);
    expect(await storage.getInbound("provider-message-1")).toBeUndefined();

    const later = await inboxWith(classify, storage).ingestMessage(validMessage());
    expect(later.status).toBe("unsupported");
  });

  it.each([
    "2026-02-30T09:30:00Z",
    "2026-04-31T10:00:00+01:00",
    "2025-02-29T10:00:00Z",
    "2100-02-29T10:00:00Z",
    "2026-13-01T10:00:00Z",
    "2026-01-01T24:00:00Z",
  ])("fails with a storage failure on calendar-invalid clock value %s", async (value) => {
    const storage = new InMemoryInboxStorage();
    const classify = vi.fn(async () => ({ type: "unsupported" }));
    const result = await inboxWith(classify, storage, { now: () => value }).ingestMessage(
      validMessage(),
    );
    expect(result).toEqual(storageFailure);
    expect(await storage.getInbound("provider-message-1")).toBeUndefined();
  });

  it.each(["2028-02-29T10:00:00Z", "2000-02-29T10:00:00Z"])(
    "accepts the valid leap day clock value %s",
    async (value) => {
      const storage = new InMemoryInboxStorage();
      const result = await inboxWith(async () => ({ type: "unsupported" }), storage, {
        now: () => value,
      }).ingestMessage(validMessage());
      expect(result.status).toBe("unsupported");
      expect(await storage.getInbound("provider-message-1")).toEqual({
        providerMessageId: "provider-message-1",
        processedAt: value,
      });
    },
  );

  it("defensively copies input, classifier snapshots, and returned bytes", async () => {
    const inputBytes = new Uint8Array([7, 8, 9]);
    const input = validMessage({ attachments: [attachment("attachment-1", inputBytes)] });
    const classifier: InboundMessageClassifier = {
      async classify(message: NormalizedInboundMessage) {
        message.attachments[0]?.bytes.fill(0);
        return { type: "report", attachmentIds: ["attachment-1"] };
      },
    };
    const result = await createInbox({
      classifier,
      storage: new InMemoryInboxStorage(),
      clock: fixedClock,
    }).ingestMessage(input);

    expect(inputBytes).toEqual(new Uint8Array([7, 8, 9]));
    if (result.status === "processed" && result.events[0]?.type === "document-received") {
      expect(result.events[0].document.bytes).toEqual(new Uint8Array([7, 8, 9]));
    } else {
      expect.unreachable("Expected a document event");
    }
  });

  it("works without a mail gateway", async () => {
    const inbox = createInbox({
      classifier: { classify: async () => ({ type: "unsupported" }) },
      storage: new InMemoryInboxStorage(),
    });
    expect((await inbox.ingestMessage(validMessage())).status).toBe("unsupported");
  });
});
