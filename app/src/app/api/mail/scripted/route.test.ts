import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDemoRuntime } from "../../../../server/demo/demo-runtime.ts";
import { POST } from "./route.ts";

let dir: string;
const slot = Symbol.for("steve.demo-runtime");
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "scripted-route-"));
  process.env["STEVE_DEMO_DATA_DIR"] = dir;
  Reflect.deleteProperty(globalThis, slot);
  vi.stubEnv("STEVE_DEMO_MODE", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  Reflect.deleteProperty(globalThis, slot);
  delete process.env["STEVE_DEMO_DATA_DIR"];
  rmSync(dir, { recursive: true, force: true });
});
const post = (body: unknown) => POST(new Request("http://localhost/api/mail/scripted", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

describe("scripted mail route POST", () => {
  it("a catalog mail reaches pending confirmations", async () => {
    const response = await post({ mailId: "demo-mail-confirmation-1" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ source: "scripted", status: "processed" });
    const pending: { id: string }[] = JSON.parse(readFileSync(join(dir, "pending-confirmations.json"), "utf8"));
    expect(pending.map((p) => p.id)).toEqual(["demo-mail-confirmation-1"]);
    const again = await post({ mailId: "demo-mail-confirmation-1" });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ status: "duplicate-finished" });
  });

  it.each([{ mailId: "nope" }, { mailId: "demo-mail-confirmation-1", extra: 1 }, {}, { mailId: 1 }, "not json", []])("rejects %j with 400", async (body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
  });

  it("an oversized body gives 400", async () => {
    const response = await post(JSON.stringify({ mailId: "x".repeat(5000) }));
    expect(response.status).toBe(400);
  });

  it("a body stream that errors gives 400", async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("boom"));
      },
    });
    const init = { method: "POST", body, duplex: "half" };
    const request = new Request("http://localhost/api/mail/scripted", init);
    expect((await POST(request)).status).toBe(400);
  });

  it("replacing the demo slot gives a runtime bound to the new data dir", async () => {
    await post({ mailId: "demo-mail-confirmation-1" });
    const other = mkdtempSync(join(tmpdir(), "scripted-route-other-"));
    try {
      await getDemoRuntime().close();
      Reflect.deleteProperty(globalThis, slot);
      process.env["STEVE_DEMO_DATA_DIR"] = other;
      expect(getDemoRuntime().dataDir).toBe(other);
      const response = await post({ mailId: "demo-mail-confirmation-2" });
      expect(response.status).toBe(200);
      const pending: { id: string }[] = JSON.parse(readFileSync(join(other, "pending-confirmations.json"), "utf8"));
      expect(pending.map((p) => p.id)).toEqual(["demo-mail-confirmation-2"]);
    } finally {
      await getDemoRuntime().close();
      Reflect.deleteProperty(globalThis, slot);
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("returns 202 retry-needed when the handoff fails, then 200 after the fix", async () => {
    mkdirSync(join(dir, "pending-confirmations.json"));
    const first = await post({ mailId: "demo-mail-confirmation-1" });
    expect(first.status).toBe(202);
    expect(await first.json()).toMatchObject({ source: "scripted", status: "retry-needed" });
    rmSync(join(dir, "pending-confirmations.json"), { recursive: true });
    const second = await post({ mailId: "demo-mail-confirmation-1" });
    expect(second.status).toBe(200);
    const pending: { id: string }[] = JSON.parse(readFileSync(join(dir, "pending-confirmations.json"), "utf8"));
    expect(pending.map((p) => p.id)).toEqual(["demo-mail-confirmation-1"]);
  });

  it("accepts a body of exactly 1024 bytes and rejects 1025", async () => {
    const base = JSON.stringify({ mailId: "demo-mail-confirmation-1" });
    const exact = base + " ".repeat(1024 - Buffer.byteLength(base));
    expect(Buffer.byteLength(exact)).toBe(1024);
    expect((await post(exact)).status).toBe(200);
    const over = exact + " ";
    expect(Buffer.byteLength(over)).toBe(1025);
    expect((await post(over)).status).toBe(400);
  });
});

describe("scripted mail route demo gate", () => {
  const expectNoState = () => {
    expect(Reflect.has(globalThis, slot)).toBe(false);
    expect(existsSync(join(dir, "inbound-confirmation-outbox.json"))).toBe(false);
    expect(existsSync(join(dir, "pending-confirmations.json"))).toBe(false);
  };

  it("flag unset gives 404 and no state change", async () => {
    vi.stubEnv("STEVE_DEMO_MODE", undefined);
    const response = await post({ mailId: "demo-mail-confirmation-1" });
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
    expectNoState();
  });

  it.each(["", "0", "true", "TRUE", " 1", "1 ", "01", "yes"])("flag %j gives 404 and no state change", async (value) => {
    vi.stubEnv("STEVE_DEMO_MODE", value);
    expect((await post({ mailId: "demo-mail-confirmation-1" })).status).toBe(404);
    expectNoState();
  });

  it("reads the flag on every request", async () => {
    expect((await post({ mailId: "demo-mail-confirmation-1" })).status).toBe(200);
    vi.stubEnv("STEVE_DEMO_MODE", undefined);
    expect((await post({ mailId: "demo-mail-confirmation-1" })).status).toBe(404);
  });
});
