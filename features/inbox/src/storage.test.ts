import { describe, expect, it } from "vitest";
import { inboxLimits } from "./contracts.ts";
import { InMemoryInboxStorage } from "./storage.ts";

const original = {
  providerMessageId: "provider-message-1",
  processedAt: "2026-11-27T10:00:00.000Z",
};

const sent = {
  requestId: "request-1",
  providerMessageId: "gateway-message-1",
  sentAt: "2026-11-27T11:00:00.000Z",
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

  it("bounds tracked outbound requests", async () => {
    const storage = new InMemoryInboxStorage({ maximumOutboundRequests: 1 });
    expect(await storage.claimOutbound("request-1")).toEqual({ status: "claimed" });
    await expect(storage.claimOutbound("request-2")).rejects.toThrow("capacity");
    await storage.releaseOutbound("request-1");
    expect(await storage.claimOutbound("request-2")).toEqual({ status: "claimed" });
  });

  it("reports in-progress for a pending outbound request", async () => {
    const storage = new InMemoryInboxStorage();
    await storage.claimOutbound("request-1");
    expect(await storage.claimOutbound("request-1")).toEqual({ status: "in-progress" });
  });

  it("returns a copy of a sent outbound record as duplicate", async () => {
    const storage = new InMemoryInboxStorage();
    await storage.claimOutbound("request-1");
    await storage.completeOutbound(sent);
    const claim = await storage.claimOutbound("request-1");
    expect(claim).toEqual({ status: "duplicate", record: sent });
    if (claim.status === "duplicate") {
      Object.assign(claim.record, { providerMessageId: "mutated" });
    }
    expect(await storage.claimOutbound("request-1")).toEqual({ status: "duplicate", record: sent });
  });

  it("rejects completion of a request that is not pending", async () => {
    const storage = new InMemoryInboxStorage();
    await expect(storage.completeOutbound(sent)).rejects.toThrow("not pending");
    await storage.claimOutbound("request-1");
    await storage.completeOutbound(sent);
    await expect(storage.completeOutbound(sent)).rejects.toThrow("not pending");
  });

  it("never releases a sent outbound record", async () => {
    const storage = new InMemoryInboxStorage();
    await storage.claimOutbound("request-1");
    await storage.completeOutbound(sent);
    await storage.releaseOutbound("request-1");
    expect(await storage.claimOutbound("request-1")).toEqual({ status: "duplicate", record: sent });
  });

  it("frees a pending outbound request on release", async () => {
    const storage = new InMemoryInboxStorage();
    await storage.claimOutbound("request-1");
    await storage.releaseOutbound("request-1");
    expect(await storage.claimOutbound("request-1")).toEqual({ status: "claimed" });
  });

  it.each([0, -1, 1.5, inboxLimits.trackedOutboundRequests + 1])(
    "rejects outbound capacity %s",
    (maximumOutboundRequests) => {
      expect(() => new InMemoryInboxStorage({ maximumOutboundRequests })).toThrow("capacity");
    },
  );
});
