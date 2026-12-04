import { describe, expect, it } from "vitest";
import { inboxLimits } from "./contracts.ts";
import { InMemoryInboxStorage } from "./storage.ts";

const original = {
  providerMessageId: "provider-message-1",
  processedAt: "2026-11-27T10:00:00.000Z",
};

describe("InMemoryInboxStorage", () => {
  it("bounds storage and never replaces an existing record", async () => {
    const storage = new InMemoryInboxStorage({ maximumInboundMessages: 1 });
    expect(await storage.createInbound(original)).toBe("created");
    expect(
      await storage.createInbound({ ...original, processedAt: "2026-11-27T11:00:00.000Z" }),
    ).toBe("duplicate");
    await expect(
      storage.createInbound({ ...original, providerMessageId: "provider-message-2" }),
    ).rejects.toThrow("capacity");
    expect(await storage.getInbound("provider-message-1")).toEqual(original);
  });

  it.each([0, -1, 1.5, inboxLimits.trackedInboundMessages + 1])(
    "rejects capacity %s",
    (maximumInboundMessages) => {
      expect(() => new InMemoryInboxStorage({ maximumInboundMessages })).toThrow("capacity");
    },
  );

  it("copies records on write and on read", async () => {
    const storage = new InMemoryInboxStorage();
    const written = { ...original };
    await storage.createInbound(written);
    written.processedAt = "mutated-after-write";
    const read = await storage.getInbound("provider-message-1");
    expect(read).toEqual(original);
    Object.assign(read ?? {}, { processedAt: "mutated-after-read" });
    expect(await storage.getInbound("provider-message-1")).toEqual(original);
  });
});
