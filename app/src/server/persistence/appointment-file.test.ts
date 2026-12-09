import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfirmedAppointment } from "@steve/agenda";
import { createFileAppointmentStorage } from "./appointment-file.ts";

const hooks = vi.hoisted(() => {
  const state: {
    fdPaths: Map<number, string>;
    tempPaths: string[];
    removed: string[];
    dirFsyncs: string[];
    failOpen: boolean;
    failRename: boolean;
    dirFsyncCode: string | undefined;
  } = {
    fdPaths: new Map(),
    tempPaths: [],
    removed: [],
    dirFsyncs: [],
    failOpen: false,
    failRename: false,
    dirFsyncCode: undefined,
  };
  return state;
});

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    openSync: (path: string, ...rest: [string, number?]) => {
      if (rest[0] === "wx") {
        if (hooks.failOpen) throw Object.assign(new Error("open"), { code: "EACCES" });
        hooks.tempPaths.push(path);
      }
      const fd = actual.openSync(path, ...rest);
      hooks.fdPaths.set(fd, path);
      return fd;
    },
    renameSync: (from: string, to: string) => {
      if (hooks.failRename) throw Object.assign(new Error("rename"), { code: "EIO" });
      actual.renameSync(from, to);
    },
    rmSync: (path: string, options?: { force?: boolean }) => {
      hooks.removed.push(path);
      actual.rmSync(path, options);
    },
    fsyncSync: (fd: number) => {
      const target = hooks.fdPaths.get(fd);
      if (target !== undefined && statSync(target).isDirectory()) {
        hooks.dirFsyncs.push(target);
        if (hooks.dirFsyncCode !== undefined) {
          throw Object.assign(new Error("fsync"), { code: hooks.dirFsyncCode });
        }
      }
      actual.fsyncSync(fd);
    },
  };
});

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
  hooks.fdPaths.clear();
  hooks.tempPaths.length = 0;
  hooks.removed.length = 0;
  hooks.dirFsyncs.length = 0;
  hooks.failOpen = false;
  hooks.failRename = false;
  hooks.dirFsyncCode = undefined;
  dir = mkdtempSync(join(tmpdir(), "appointments-"));
  path = join(dir, "nested", "appointments.json");
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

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

  it("stores the id it checked when an id getter changes between reads", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    const ids = ["fresh", "a"];
    let reads = 0;
    const changing: ConfirmedAppointment = {
      ...make("x"),
      get id() {
        return ids[Math.min(reads++, ids.length - 1)] ?? "a";
      },
    };
    expect(storage.create(changing)).toEqual({ status: "created" });
    expect(storage.list().map((item) => item.id)).toEqual(["a", "fresh"]);
    expect(storage.get("fresh")?.id).toBe("fresh");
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

  it("throws on a file with duplicate ids", () => {
    const content = JSON.stringify([good, good]);
    createFileAppointmentStorage({ path }).create(good);
    writeFileSync(path, content);
    const storage = createFileAppointmentStorage({ path });
    expect(() => storage.list()).toThrow("appointment file: duplicate id");
    expect(readFileSync(path, "utf8")).toBe(content);
  });

  it("uses a different temp name for two writes in the same millisecond", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    storage.create(make("b"));
    expect(hooks.tempPaths).toHaveLength(2);
    expect(new Set(hooks.tempPaths).size).toBe(2);
    for (const temp of hooks.tempPaths) {
      expect(temp).toMatch(/\.appointments\.json\.\d+\.[0-9a-f]{16}\.tmp$/);
    }
  });

  it("removes its own temp file and keeps a foreign one when the rename fails", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    const foreign = join(dirname(path), ".appointments.json.1.foreign.tmp");
    writeFileSync(foreign, "foreign");
    hooks.tempPaths.length = 0;
    hooks.failRename = true;
    expect(() => storage.create(make("b"))).toThrow("rename");
    expect(hooks.tempPaths).toHaveLength(1);
    expect(hooks.removed).toEqual(hooks.tempPaths);
    expect(readdirSync(dirname(path)).sort()).toEqual([
      ".appointments.json.1.foreign.tmp",
      "appointments.json",
    ]);
    expect(readFileSync(foreign, "utf8")).toBe("foreign");
    expect(storage.list()).toEqual([make("a")]);
  });

  it("deletes nothing when the open fails", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(make("a"));
    const foreign = join(dirname(path), ".appointments.json.1.foreign.tmp");
    writeFileSync(foreign, "foreign");
    hooks.failOpen = true;
    expect(() => storage.create(make("b"))).toThrow("open");
    expect(hooks.removed).toEqual([]);
    expect(readFileSync(foreign, "utf8")).toBe("foreign");
  });

  it("fsyncs the parent directory after the rename", () => {
    createFileAppointmentStorage({ path }).create(make("a"));
    expect(hooks.dirFsyncs).toEqual([dirname(path)]);
  });

  it.each(["EINVAL", "EPERM"])("ignores %s from the directory fsync", (code) => {
    hooks.dirFsyncCode = code;
    const storage = createFileAppointmentStorage({ path });
    expect(storage.create(make("a"))).toEqual({ status: "created" });
    expect(hooks.dirFsyncs).toHaveLength(1);
    expect(storage.list()).toEqual([make("a")]);
  });

  it("rethrows EIO from the directory fsync", () => {
    hooks.dirFsyncCode = "EIO";
    expect(() => createFileAppointmentStorage({ path }).create(make("a"))).toThrow("fsync");
  });

  it("allows more than 1,000 entries by default", () => {
    const entries = Array.from({ length: 1_000 }, (_, i) => make(`e${i}`));
    createFileAppointmentStorage({ path }).create(make("seed"));
    writeFileSync(path, JSON.stringify(entries));
    expect(createFileAppointmentStorage({ path }).create(make("last"))).toEqual({
      status: "created",
    });
  });
});

describe("file appointment specialty", () => {
  const withSpecialty = (id: string): ConfirmedAppointment => ({
    ...make(id),
    practitioner: { name: "Dr Synthetic", specialty: "Ophtalmologie" },
  });
  const rawFile = (practitioner: unknown) =>
    JSON.stringify([{ ...make("a"), practitioner }]);
  const writeRaw = (text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };

  it("parses and round trips a stored file without specialty unchanged", () => {
    writeRaw(rawFile({ name: "Dr Synthetic" }));
    const storage = createFileAppointmentStorage({ path });
    expect(storage.list()).toEqual([make("a")]);
    expect(Object.keys(storage.list()[0]?.practitioner ?? {})).toEqual(["name"]);
    storage.create(make("b"));
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([make("a"), make("b")]);
  });

  it("stores and returns the specialty", () => {
    const storage = createFileAppointmentStorage({ path });
    storage.create(withSpecialty("a"));
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual([withSpecialty("a")]);
    expect(storage.get("a")).toEqual(withSpecialty("a"));
  });

  it.each([
    ["wrong type", { name: "Dr Synthetic", specialty: 3 }],
    ["null", { name: "Dr Synthetic", specialty: null }],
    ["unknown key", { name: "Dr Synthetic", specialty: "x", extra: "y" }],
  ])("rejects a stored practitioner with %s", (_label, practitioner) => {
    writeRaw(rawFile(practitioner));
    expect(() => createFileAppointmentStorage({ path }).list()).toThrow("appointment file: invalid entry");
  });
});
