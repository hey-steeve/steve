import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeJsonAtomic } from "../server/persistence/atomic-json.ts";
import { createFileReceivedDocumentStore, maxReceivedMessages } from "./received-document-store.ts";
import type { ReceivedMessageRecord } from "./received-document-store.ts";

let dir: string;
let path: string;
let spillPath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "received-store-"));
  path = join(dir, "received-documents.json");
  spillPath = join(dir, "received-documents-spill.json");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const record = (id = "msg-1", bytes = new Uint8Array([0, 1, 2, 254, 255])): ReceivedMessageRecord => ({
  providerMessageId: id,
  documents: [{ attachmentId: "att-1", fileName: "a.txt", mimeType: "text/plain", bytes }],
});
const stored = (extra: Record<string, unknown> = {}, docExtra: Record<string, unknown> = {}) => ({
  providerMessageId: "msg-1",
  documents: [{ attachmentId: "att-1", fileName: "a.txt", mimeType: "text/plain", bytes: "AQI=", ...docExtra }],
  ...extra,
});

describe("readBoth serialization", () => {
  it("does not serialize primary records when the spill file is empty", () => {
    const store = createFileReceivedDocumentStore({ path, spillPath });
    for (const id of ["a", "b", "c"]) store.add(record(id));
    const stringify = vi.spyOn(JSON, "stringify");
    try {
      expect(store.count()).toBe(3);
      expect(store.get("b")).toEqual(record("b"));
      expect(stringify).not.toHaveBeenCalled();
    } finally {
      stringify.mockRestore();
    }
  });
});

describe("received document store", () => {
  it("round trips bytes as base64 and returns fresh copies", () => {
    const store = createFileReceivedDocumentStore({ path, spillPath });
    expect(store.get("msg-1")).toBeUndefined();
    expect(store.count()).toBe(0);
    expect(store.add(record())).toBe("added");
    expect(store.add(record())).toBe("exists");
    expect(JSON.parse(readFileSync(path, "utf8"))[0].documents[0].bytes).toBe("AAEC/v8=");
    const read = store.get("msg-1");
    expect(read).toEqual(record());
    expect(read?.documents[0]?.bytes).toBeInstanceOf(Uint8Array);
    expect(store.count()).toBe(1);
    expect(store.remove("other")).toBe("not-found");
    expect(store.remove("msg-1")).toBe("removed");
    expect(store.count()).toBe(0);
  });

  it("fails closed on a corrupt file", () => {
    const store = createFileReceivedDocumentStore({ path, spillPath });
    const cases: [string, string][] = [
      ["bad json", "{nope"],
      ["not an array", "{}"],
      ["bad base64 chars", JSON.stringify([stored({}, { bytes: "!!!!" })])],
      ["non canonical base64", JSON.stringify([stored({}, { bytes: "AQJ=" })])],
      ["unpadded base64", JSON.stringify([stored({}, { bytes: "AQI" })])],
      ["empty bytes", JSON.stringify([stored({}, { bytes: "" })])],
      ["unknown key", JSON.stringify([stored({ extra: 1 })])],
      ["unknown document key", JSON.stringify([stored({}, { extra: 1 })])],
      ["duplicate id", JSON.stringify([stored(), stored()])],
      ["__proto__ key", `[{"providerMessageId":"msg-1","documents":[{"attachmentId":"a","fileName":"a","mimeType":"text/plain","bytes":"AQI="}],"__proto__":{}}]`],
      ["no documents", JSON.stringify([{ providerMessageId: "msg-1", documents: [] }])],
      ["too many documents", JSON.stringify([{ providerMessageId: "msg-1", documents: Array.from({ length: 11 }, () => stored().documents[0]) }])],
      ["long id", JSON.stringify([stored({ providerMessageId: "x".repeat(201) })])],
      ["too many records", JSON.stringify(Array.from({ length: maxReceivedMessages + 1 }, (_, i) => stored({ providerMessageId: `m${i}` })))],
    ];
    for (const [name, content] of cases) {
      writeFileSync(path, content);
      expect(() => store.get("msg-1"), name).toThrow();
      expect(() => store.count(), name).toThrow();
      expect(() => store.add(record("other")), name).toThrow();
    }
  });

  it("throws at the cap", () => {
    const store = createFileReceivedDocumentStore({ path, spillPath });
    for (let i = 0; i < maxReceivedMessages; i += 1) store.add(record(`m${i}`));
    expect(() => store.add(record("one-more"))).toThrow("received documents: store is full");
    expect(store.add(record("m0"))).toBe("exists");
    expect(store.count()).toBe(maxReceivedMessages);
  });

  describe("spill file", () => {
    const failPrimary = (target: string) => (file: string, data: unknown) => {
      if (file === target) throw new Error("synthetic write failure");
      writeJsonAtomic(file, data);
    };
    const failAll = () => {
      throw new Error("synthetic write failure");
    };
    const ids = (file: string): unknown[] => {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      return Array.isArray(parsed) ? parsed.map((r: { providerMessageId?: unknown }) => r.providerMessageId) : [];
    };

    it("spills when the primary write fails, survives a new instance, and remove clears it", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath, writeJson: failPrimary(path) });
      expect(store.add(record())).toBe("added");
      expect(existsSync(path)).toBe(false);
      expect(ids(spillPath)).toEqual(["msg-1"]);
      const reopened = createFileReceivedDocumentStore({ path, spillPath });
      expect(reopened.get("msg-1")).toEqual(record());
      expect(reopened.count()).toBe(1);
      expect(reopened.add(record())).toBe("exists");
      expect(reopened.remove("msg-1")).toBe("removed");
      expect(JSON.parse(readFileSync(spillPath, "utf8"))).toEqual([]);
      expect(reopened.get("msg-1")).toBeUndefined();
      expect(reopened.remove("msg-1")).toBe("not-found");
    });

    it("keeps records in both files and removes each from its own file", () => {
      const healthy = createFileReceivedDocumentStore({ path, spillPath });
      healthy.add(record("in-primary"));
      const spilling = createFileReceivedDocumentStore({ path, spillPath, writeJson: failPrimary(path) });
      spilling.add(record("in-spill"));
      expect(ids(path)).toEqual(["in-primary"]);
      expect(ids(spillPath)).toEqual(["in-spill"]);
      expect(healthy.count()).toBe(2);
      expect(healthy.remove("in-spill")).toBe("removed");
      expect(ids(path)).toEqual(["in-primary"]);
      expect(ids(spillPath)).toEqual([]);
    });

    it("does not spill when the primary write commits and then throws", () => {
      let armed = true;
      const commitThenThrow = (file: string, data: unknown) => {
        writeJsonAtomic(file, data);
        if (armed && file === path) throw new Error("synthetic fsync failure");
      };
      const store = createFileReceivedDocumentStore({ path, spillPath, writeJson: commitThenThrow });
      expect(store.add(record())).toBe("added");
      armed = false;
      expect(existsSync(spillPath)).toBe(false);
      expect(ids(path)).toEqual(["msg-1"]);
      expect(store.get("msg-1")).toEqual(record());
      expect(store.remove("msg-1")).toBe("removed");
      expect(store.get("msg-1")).toBeUndefined();
    });

    it("rejects the same path for primary and spill", () => {
      expect(() => createFileReceivedDocumentStore({ path, spillPath: path })).toThrow(TypeError);
    });

    it("throws when both writes fail", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath, writeJson: failAll });
      expect(() => store.add(record())).toThrow("synthetic write failure");
      expect(existsSync(path)).toBe(false);
      expect(existsSync(spillPath)).toBe(false);
    });

    it("fails closed on a corrupt spill file", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath });
      writeFileSync(spillPath, "{nope");
      expect(() => store.get("msg-1")).toThrow();
      expect(() => store.count()).toThrow();
      expect(() => store.add(record())).toThrow();
      expect(() => store.remove("msg-1")).toThrow();
    });

    const other = (id: string) => ({ ...stored({ providerMessageId: id }) });
    const bytesOf = (file: string) => readFileSync(file);

    it("reads an equal duplicate without writing, and add and remove heal the spill file", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath });
      writeFileSync(path, JSON.stringify([stored()]));
      writeFileSync(spillPath, JSON.stringify([stored(), other("keep")]));
      const [p0, s0] = [bytesOf(path), bytesOf(spillPath)];
      expect(store.get("msg-1")).toBeDefined();
      expect(store.get("keep")).toBeDefined();
      expect(store.count()).toBe(2);
      expect(bytesOf(path).equals(p0)).toBe(true);
      expect(bytesOf(spillPath).equals(s0)).toBe(true);
      writeFileSync(spillPath, JSON.stringify([stored()]));
      expect(store.add(record("other"))).toBe("added");
      expect(ids(spillPath)).toEqual([]);
      writeFileSync(spillPath, JSON.stringify([stored()]));
      expect(store.remove("msg-1")).toBe("removed");
      expect(ids(path)).toEqual(["other"]);
      expect(ids(spillPath)).toEqual([]);
    });

    it("heals after commit, failed reread and spill write", () => {
      let armed = true;
      const commitThenBreak = (file: string, data: unknown) => {
        writeJsonAtomic(file, data);
        if (armed && file === path) {
          // A directory at `path` makes the reread fail with EISDIR, whatever the user.
          renameSync(path, `${path}.held`);
          mkdirSync(path);
          throw new Error("synthetic fsync failure");
        }
      };
      const store = createFileReceivedDocumentStore({ path, spillPath, writeJson: commitThenBreak });
      try {
        expect(store.add(record())).toBe("added");
      } finally {
        armed = false;
        rmSync(path, { recursive: true, force: true });
        renameSync(`${path}.held`, path);
      }
      expect(ids(path)).toEqual(["msg-1"]);
      expect(ids(spillPath)).toEqual(["msg-1"]);
      expect(store.get("msg-1")).toEqual(record());
      expect(store.count()).toBe(1);
      expect(ids(spillPath)).toEqual(["msg-1"]);
      expect(ids(path)).toEqual(["msg-1"]);
      expect(store.add(record("later"))).toBe("added");
      expect(ids(spillPath)).toEqual([]);
      expect(store.count()).toBe(2);
      expect(ids(path)).toEqual(["msg-1", "later"]);
    });

    it("fails closed on differing duplicates and writes nothing", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath });
      const variants = [{ bytes: "AQID" }, { fileName: "b.txt" }, { attachmentId: "att-2" }, { mimeType: "text/csv" }];
      for (const variant of variants) {
        writeFileSync(path, JSON.stringify([stored()]));
        writeFileSync(spillPath, JSON.stringify([stored({}, variant)]));
        const [p0, s0] = [bytesOf(path), bytesOf(spillPath)];
        expect(() => store.get("msg-1"), JSON.stringify(variant)).toThrow("duplicate id across files");
        expect(() => store.count()).toThrow("duplicate id across files");
        expect(() => store.add(record("other"))).toThrow("duplicate id across files");
        expect(() => store.remove("msg-1")).toThrow("duplicate id across files");
        expect(bytesOf(path).equals(p0)).toBe(true);
        expect(bytesOf(spillPath).equals(s0)).toBe(true);
      }
    });

    it("fails closed when the heal write fails: add and remove throw, reads do not write", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath, writeJson: failAll });
      writeFileSync(path, JSON.stringify([stored()]));
      writeFileSync(spillPath, JSON.stringify([stored()]));
      const [p0, s0] = [bytesOf(path), bytesOf(spillPath)];
      expect(store.get("msg-1")).toBeDefined();
      expect(store.count()).toBe(1);
      expect(() => store.add(record("other"))).toThrow("synthetic write failure");
      expect(() => store.remove("msg-1")).toThrow("synthetic write failure");
      expect(bytesOf(path).equals(p0)).toBe(true);
      expect(bytesOf(spillPath).equals(s0)).toBe(true);
    });

    it("writes nothing when one duplicate is equal and another differs", () => {
      const store = createFileReceivedDocumentStore({ path, spillPath });
      writeFileSync(path, JSON.stringify([stored(), other("m2")]));
      writeFileSync(spillPath, JSON.stringify([stored(), { ...other("m2"), documents: [{ ...stored().documents[0], fileName: "z.txt" }] }]));
      const [p0, s0] = [bytesOf(path), bytesOf(spillPath)];
      expect(() => store.get("msg-1")).toThrow("duplicate id across files");
      expect(() => store.count()).toThrow("duplicate id across files");
      expect(bytesOf(path).equals(p0)).toBe(true);
      expect(bytesOf(spillPath).equals(s0)).toBe(true);
    });

    it("applies the cap to both files together", () => {
      const spilling = createFileReceivedDocumentStore({ path, spillPath, writeJson: failPrimary(path) });
      for (let i = 0; i < 20; i += 1) spilling.add(record(`s${i}`));
      const store = createFileReceivedDocumentStore({ path, spillPath });
      for (let i = 0; i < maxReceivedMessages - 20; i += 1) store.add(record(`p${i}`));
      expect(store.count()).toBe(maxReceivedMessages);
      expect(() => store.add(record("one-more"))).toThrow("received documents: store is full");
      expect(store.add(record("s0"))).toBe("exists");
    });
  });
});
