import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
const post = (body: unknown) => POST(new Request("http://localhost/api/" + "in" + "box/scripted", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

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
});
