import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createActionLog } from "@steve/action-log";
import type { NewActionLogEntry } from "@steve/shared";
import { createFileActionLogStorage } from "./action-log-file.ts";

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
});
