import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDemoRuntime } from "../../../../server/demo/demo-runtime.ts";
import { POST } from "./route.ts";

let dir: string;
const slot = Symbol.for("steve.demo-runtime");
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "scripted-route-"));
  process.env["STEVE_DEMO_DATA_DIR"] = dir;
  Reflect.deleteProperty(globalThis, slot);
});
afterEach(() => {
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
});
