import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { demoAppointments } from "../../../../../server/demo/demo-seeds.ts";
import { getDemoRuntime } from "../../../../../server/demo/demo-runtime.ts";
import { GET } from "./route.ts";

let dir: string;
const slot = Symbol.for("steve.demo-runtime");
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agenda-ics-route-"));
  process.env["STEVE_DEMO_DATA_DIR"] = dir;
  Reflect.deleteProperty(globalThis, slot);
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, slot);
  delete process.env["STEVE_DEMO_DATA_DIR"];
  rmSync(dir, { recursive: true, force: true });
});
const get = (id: string) => GET(new Request("http://localhost/api/agenda/x/ics"), { params: Promise.resolve({ id }) });

describe("agenda ics route GET", () => {
  it("serves the calendar file of a seeded appointment", async () => {
    const response = await get("demo-apt-1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar;charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="demo-apt-1.ics"');
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("Dr Synthetic Alpha");
  });

  it("404 for an unknown id", async () => {
    const response = await get("demo-apt-unknown");
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each([["../etc/passwd"], [".."], ["."], ["a".repeat(129)], ["a b"], ['a"b'], ["a\r\nb"], ["a/b"], ["a\\b"], [""], ["é"], ["-a"]])("400 for the invalid id %j", async (id) => {
    const response = await get(id);
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("accepts up to the agenda id limit", async () => {
    expect((await get("a".repeat(128))).status).toBe(404);
  });

  it("lets agenda decide: an id with a colon is a lookup, not a 400", async () => {
    expect((await get("demo:apt-unknown")).status).toBe(404);
  });

  it("sanitizes the filename for an id that agenda accepts but a header must not carry", async () => {
    const seed = demoAppointments[0];
    if (seed === undefined) throw new Error("no seed");
    await getDemoRuntime().mutate((runtime) => {
      runtime.agenda.register({ ...seed, id: "demo:apt.1", confirmation: { status: "confirmed", reference: "DEMO-COLON" } });
    });
    const response = await get("demo:apt.1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="demo_apt.1.ics"');
  });
});
