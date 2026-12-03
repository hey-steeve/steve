import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ConfirmedAppointment } from "@steve/agenda";
import { createFileAppointmentStorage } from "./appointment-file.ts";

const make = (id: string): ConfirmedAppointment => ({
  id,
  confirmation: { status: "confirmed", reference: "ref" },
  practitioner: { name: "Dr Synthetic" },
  startsAt: "2026-12-01T10:00:00+01:00",
  endsAt: "2026-12-01T10:30:00+01:00",
  location: { kind: "physical", address: "1 Synthetic Street" },
});

let dir = "";
let path = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "appointments-"));
  path = join(dir, "nested", "appointments.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("file appointment storage", () => {
  it("round trips create, get, list and delete", () => {
    const storage = createFileAppointmentStorage({ path });
    expect(storage.create(make("a"))).toEqual({ status: "created" });
    expect(storage.create(make("b"))).toEqual({ status: "created" });
    expect(storage.get("a")).toEqual(make("a"));
    expect(storage.get("zzz")).toBeUndefined();
    expect(storage.list()).toEqual([make("a"), make("b")]);
    expect(storage.delete("a")).toEqual({ status: "deleted", appointment: make("a") });
    expect(storage.delete("a")).toEqual({ status: "not-found" });
    expect(storage.list()).toEqual([make("b")]);
  });

  it("refuses a duplicate id", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    expect(storage.create(make("a"))).toEqual({ status: "already-exists" });
    expect(storage.list()).toHaveLength(1);
  });

  it("treats a missing file as empty", () => {
    expect(createFileAppointmentStorage({ path }).list()).toEqual([]);
  });

  it("keeps entries across a new storage on the same path", () => {
    createFileAppointmentStorage({ path }).create(make("a"));
    expect(createFileAppointmentStorage({ path }).list()).toEqual([make("a")]);
  });

  const remote = { ...make("r"), location: { kind: "remote" as const } };
  it("round trips a remote location", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(remote);
    expect(storage.get("r")).toEqual(remote);
  });

  const good = make("a");
  it.each([
    ["not json", "{nope"],
    ["not an array", JSON.stringify({})],
    ["null entry", JSON.stringify([null])],
    ["wrong status", JSON.stringify([{ ...good, confirmation: { status: "provisional", reference: "r" } }])],
    ["missing field", JSON.stringify([{ ...good, endsAt: undefined }])],
    ["extra key", JSON.stringify([{ ...good, extra: 1 }])],
    ["wrong type", JSON.stringify([{ ...good, id: 5 }])],
    ["bad location", JSON.stringify([{ ...good, location: { kind: "physical" } }])],
    ["extra location key", JSON.stringify([{ ...good, location: { kind: "remote", address: "x" } }])],
  ])("throws on a corrupt file (%s)", (_name, content) => {
    createFileAppointmentStorage({ path }).create(good);
    writeFileSync(path, content);
    const storage = createFileAppointmentStorage({ path });
    expect(() => storage.list()).toThrow(Error);
    expect(() => storage.get("a")).toThrow(Error);
    expect(() => storage.create(make("b"))).toThrow(Error);
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  it("writes the file with mode 0600 and the directory with 0700", () => {
    createFileAppointmentStorage({ path }).create(make("a"));
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
  });

  it("leaves no temp file after writes", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    storage.delete("a");
    expect(readdirSync(dirname(path))).toEqual(["appointments.json"]);
  });

  it("enforces maxEntries", () => {
    const storage = createFileAppointmentStorage({ path, maxEntries: 1 });
    storage.create(make("a"));
    expect(() => storage.create(make("b"))).toThrow(Error);
    expect(storage.list()).toEqual([make("a")]);
  });

  it("returns copies", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    const listed = storage.list()[0];
    if (listed !== undefined) listed.practitioner.name = "changed";
    const got = storage.get("a");
    if (got !== undefined) got.practitioner.name = "changed";
    expect(storage.get("a")).toEqual(make("a"));
  });
});
