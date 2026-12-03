import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createActionLog } from "@steve/action-log";
import type { NewActionLogEntry } from "@steve/shared";
import { createFileActionLogStorage, writeAllSync } from "./action-log-file.ts";

const input: NewActionLogEntry = {
  actor: { kind: "steve" },
  action: "call",
  at: "2026-12-01T10:00:00Z",
  outcome: { status: "success", detail: "synthetic" },
  subject: { kind: "call", id: "call-1" },
};

let dir = "";
let path = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "action-log-"));
  path = join(dir, "nested", "log.jsonl");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function open(maxEntries?: number) {
  let n = 0;
  const storage = createFileActionLogStorage(
    maxEntries === undefined ? { path } : { path, maxEntries },
  );
  return createActionLog({ storage, generateId: () => `id-${++n}-${Date.now()}` });
}

describe("file action log storage", () => {
  it("keeps entries after a restart and continues seq", async () => {
    const first = open();
    await first.append(input);
    await first.append(input);
    const before = await first.read();
    const second = open();
    expect(await second.read()).toEqual(before);
    const res = await second.append(input);
    expect(res.ok && res.value.seq).toBe(3);
  });

  it("returns full at the cap and leaves the file byte-identical", async () => {
    const log = open(1);
    await log.append(input);
    const before = readFileSync(path);
    expect(await log.append(input)).toEqual({ ok: false, error: { kind: "full" } });
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("creates the file with mode 0o600", async () => {
    await open().append(input);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it.each([
    ["bad JSON", "not-json PRIVATE-TEXT"],
    ["contract failure", JSON.stringify({ secret: "PRIVATE-TEXT" })],
  ])("throws the line number without the line content on %s", async (_n, bad) => {
    const log = open();
    await log.append(input);
    const good = readFileSync(path, "utf8");
    writeFileSync(path, `${good}${bad}\n`);
    const error = await log.read().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : "";
    expect(message).toContain("line 2");
    expect(message).not.toContain("PRIVATE-TEXT");
  });

  it("reads a missing file as an empty list", async () => {
    expect(await open().read()).toEqual([]);
  });

  it("stores a blank detail so the file stays readable", async () => {
    const log = open();
    await log.append({ ...input, outcome: { status: "success", detail: "   " } });
    expect(await log.read()).toHaveLength(1);
    const res = await open().append(input);
    expect(res.ok && res.value.seq).toBe(2);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5])(
    "rejects maxEntries %s",
    (maxEntries) => {
      expect(() => createFileActionLogStorage({ path, maxEntries })).toThrow(RangeError);
    },
  );

  describe("torn trailing line", () => {
    async function seeded() {
      const log = open();
      await log.append(input);
      await log.append(input);
      return readFileSync(path, "utf8");
    }

    it("ignores a torn fragment on read and repairs it on append", async () => {
      const good = await seeded();
      appendFileSync(path, '{"id":"id-9","seq":3,"ac');
      const log = open();
      expect(await log.read()).toHaveLength(2);
      const res = await log.append(input);
      expect(res.ok && res.value.seq).toBe(3);
      const text = readFileSync(path, "utf8");
      expect(text.startsWith(good)).toBe(true);
      expect(text.endsWith("\n")).toBe(true);
      expect(text.slice(good.length)).not.toContain("id-9");
      expect(await open().read()).toHaveLength(3);
    });

    it("keeps a valid entry that only misses its newline", async () => {
      const good = await seeded();
      writeFileSync(path, good.slice(0, -1));
      const log = open();
      expect(await log.read()).toHaveLength(2);
      const res = await log.append(input);
      expect(res.ok && res.value.seq).toBe(3);
      expect(await open().read()).toHaveLength(3);
    });

    it("still throws on a newline-terminated corrupt line", async () => {
      const good = await seeded();
      writeFileSync(path, `${good}{"torn\n`);
      await expect(open().read()).rejects.toThrow("line 3");
    });
  });

  it("accepts a CRLF blank line", async () => {
    const log = open();
    await log.append(input);
    appendFileSync(path, "\r\n");
    expect(await log.read()).toHaveLength(1);
  });

  it("throws the line number when seq does not increase", async () => {
    const log = open();
    await log.append(input);
    await log.append(input);
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    writeFileSync(path, `${[lines[1], lines[0]].join("\n")}\n`);
    await expect(log.read()).rejects.toThrow("line 2");
  });

  it("creates the directory with mode 0o700", async () => {
    await open().append(input);
    expect(statSync(join(dir, "nested")).mode & 0o777).toBe(0o700);
  });
});

describe("writeAllSync", () => {
  it("retries short writes until every byte is written, across a multi-byte character", () => {
    const input = "a\u00e9\u20ac\ud83d\ude00z\n";
    const chunks: Buffer[] = [];
    const calls: Array<[number, number]> = [];
    writeAllSync(7, input, (_fd, buffer, offset, length) => {
      const n = Math.min(2, length);
      calls.push([offset, length]);
      chunks.push(Buffer.from(buffer.buffer, buffer.byteOffset + offset, n).subarray());
      return n;
    });
    expect(Buffer.concat(chunks).toString("utf8")).toBe(input);
    expect(Buffer.concat(chunks).equals(Buffer.from(input, "utf8"))).toBe(true);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every(([offset], i) => offset === i * 2)).toBe(true);
  });

  it("throws when the writer makes no progress and does not call it again", () => {
    let calls = 0;
    expect(() =>
      writeAllSync(7, "abc", () => {
        calls += 1;
        return 0;
      }),
    ).toThrow("action log: write made no progress");
    expect(calls).toBe(1);
  });

  it.each([
    ["a fractional count", () => 0.5],
    ["more than the remaining bytes", (length: number) => length + 1],
  ])("throws when the writer returns %s", (_name, count) => {
    expect(() => writeAllSync(7, "abc", (_fd, _buffer, _offset, length) => count(length))).toThrow(
      "action log: write made no progress",
    );
  });
});
