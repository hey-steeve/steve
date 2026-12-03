import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLogger,
  sensitive,
  type LogLevel,
  type LogRecord,
  log,
} from "./logger.ts";

const SECRET = "SECRET-VALUE-123";
const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

function capture() {
  const records: LogRecord[] = [];
  const logger = createLogger({
    sink: (r) => records.push(r),
    now: () => new Date("2026-12-03T10:00:00.000Z"),
  });
  return { records, logger };
}

afterEach(() => vi.restoreAllMocks());

describe("logger", () => {
  it.each<LogLevel>(["info", "warn", "error"])("passes %s through", (level) => {
    const { records, logger } = capture();
    logger(level, "evt", { a: 1, b: "x", c: null, d: true });
    expect(records).toEqual([
      {
        level,
        event: "evt",
        context: { a: 1, b: "x", c: null, d: true },
        at: "2026-12-03T10:00:00.000Z",
      },
    ]);
  });

  it("redacts sensitive fields before the sink", () => {
    const { records, logger } = capture();
    logger("info", "evt", { patient: sensitive(SECRET), count: 2 });
    expect(records[0]?.context["patient"]).toBe("[redacted]");
    expect(records[0]?.context["count"]).toBe(2);
    expect(JSON.stringify(records[0])).not.toContain(SECRET);
  });

  it.each([
    ["String", (s: unknown) => String(s)],
    ["JSON.stringify", (s: unknown) => JSON.stringify(s)],
    ["template", (s: unknown) => `${s}`],
  ])("sensitive value does not leak through %s", (_name, render) => {
    expect(render(sensitive(SECRET))).not.toContain(SECRET);
  });

  it("redacts by marker, not by key name", () => {
    const { records, logger } = capture();
    logger("info", "evt", { token: "plain", note: sensitive(SECRET) });
    expect(records[0]?.context).toEqual({
      token: "plain",
      note: "[redacted]",
    });
  });

  it("default sink writes one JSON line to stderr", () => {
    const write = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    log("info", "x", { a: 1, p: sensitive(SECRET) });
    expect(write).toHaveBeenCalledTimes(1);
    const line = String(write.mock.calls[0]?.[0]);
    expect(line.endsWith("\n")).toBe(true);
    expect(line).not.toContain(SECRET);
    expect(JSON.parse(line)).toMatchObject({
      level: "info",
      event: "x",
      context: { a: 1, p: "[redacted]" },
    });
  });

  it("swallows a throwing sink", () => {
    const logger = createLogger({
      sink: () => {
        throw new Error("boom");
      },
    });
    expect(() => logger("error", "evt")).not.toThrow();
  });
});

describe("logger types", () => {
  // Compile-time guard: typecheck fails if Sensitive becomes structural again.
  // Never called, so the raw objects never reach a sink.
  it("rejects look-alikes of Sensitive", () => {
    const neverCalled = () => {
      // @ts-expect-error a Date has toString and toJSON but is not Sensitive
      log("info", "x", { when: new Date() });
      // @ts-expect-error a duck-typed object is not Sensitive
      log("info", "x", { fake: { toString: () => "a", toJSON: () => "b" } });
    };
    expect(neverCalled).toBeTypeOf("function");
  });
});

describe("logger module contract", () => {
  it("has no console, node: import or require", () => {
    const src = read("./logger.ts");
    expect(src).not.toMatch(/\bconsole\b/);
    expect(src).not.toMatch(/from "node:/);
    expect(src).not.toMatch(/require\(/);
  });

  it("is a subpath export", () => {
    const pkg: { exports: Record<string, string> } = JSON.parse(
      read("../package.json"),
    );
    expect(pkg.exports["./logger"]).toBe("./src/logger.ts");
    expect(pkg.exports["."]).toBe("./src/index.ts");
  });

  it("is not exported from the barrel", () => {
    expect(read("./index.ts")).not.toMatch(/logger/);
  });
});
