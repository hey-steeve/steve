import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

type Exec = (file: string, args: string[]) => Promise<{ code: number; output: string }>;
interface Deps {
  exec: Exec;
  download: (url: string) => Promise<string>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  jarExists: (jar: string) => boolean;
}
type Setup = { ok: false; message: string } | { ok: true; jar: string; java: string; schemaPath: string | undefined };
interface Validator {
  SCHEMA_URL: string;
  parseArgs: (argv: string[]) => { ok: false; message: string } | { ok: true; file: string };
  readSetup: (env: Record<string, string>) => Setup;
  buildCommand: (input: { java: string; jar: string; schema: string; file: string }) => { file: string; args: string[] };
  exitCodeFor: (code: number) => number;
  validate: (argv: string[], env: Record<string, string>, deps: Partial<Deps>) => Promise<number>;
  isEntryPoint: (argv1: string | undefined, moduleUrl: string) => boolean;
}

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "healthkit-validate.mjs");
const validator: Validator = await import(pathToFileURL(script).href);
const { SCHEMA_URL, buildCommand, exitCodeFor, isEntryPoint, parseArgs, readSetup, validate } = validator;

function harness(exec: Exec) {
  const log = { out: "", err: "", downloads: new Array<string>(), execs: new Array<string[]>() };
  const deps: Deps = {
    exec: (file, args) => {
      log.execs.push([file, ...args]);
      return exec(file, args);
    },
    download: async (url) => {
      log.downloads.push(url);
      return "schema";
    },
    stdout: (text) => void (log.out += text),
    stderr: (text) => void (log.err += text),
    jarExists: () => true,
  };
  return { log, deps };
}

describe("healthkit-validate pure parts", () => {
  it("pins the schema to the commit", () => {
    expect(SCHEMA_URL).toContain("/fa4d8f1a57c3c338da2c8d4783c090361d3fc406/healthkit.rnc");
  });

  it("parses arguments", () => {
    const none = parseArgs([]);
    expect(none.ok && none.file.endsWith("features/health/fixtures/demo-export.xml")).toBe(true);
    const one = parseArgs(["/tmp/a.xml"]);
    expect(one.ok && one.file).toBe("/tmp/a.xml");
    expect(parseArgs(["a", "b"]).ok).toBe(false);
  });

  it("reads the environment", () => {
    expect(readSetup({}).ok).toBe(false);
    expect(readSetup({ JING_JAR: "" }).ok).toBe(false);
    expect(readSetup({ JING_JAR: "/j.jar" })).toEqual({ ok: true, jar: "/j.jar", java: "java", schemaPath: undefined });
    expect(readSetup({ JING_JAR: "/j.jar", JAVA: "/jdk/java", HEALTHKIT_RNC: "/s.rnc" })).toEqual({
      ok: true,
      jar: "/j.jar",
      java: "/jdk/java",
      schemaPath: "/s.rnc",
    });
  });

  it("builds the command as an array", () => {
    expect(buildCommand({ java: "java", jar: "/j.jar", schema: "/s.rnc", file: "/e.xml" })).toEqual({
      file: "java",
      args: ["-jar", "/j.jar", "-c", "/s.rnc", "/e.xml"],
    });
  });

  it("maps exit codes", () => {
    expect([0, 1, 2, 127, -1].map(exitCodeFor)).toEqual([0, 1, 2, 2, 2]);
  });
});

describe("validate with stubs", () => {
  it("returns 2 without JING_JAR and runs nothing", async () => {
    const { log, deps } = harness(async () => ({ code: 0, output: "" }));
    expect(await validate([], {}, deps)).toBe(2);
    expect(log.execs).toEqual([]);
    expect(log.err).toContain("JING_JAR");
  });

  it("returns 2 naming JING_JAR when the jar is not a file, and runs nothing", async () => {
    const { log, deps } = harness(async () => ({ code: 0, output: "" }));
    const missing = { ...deps, jarExists: () => false };
    expect(await validate(["/e.xml"], { JING_JAR: "/j.jar", HEALTHKIT_RNC: "/s.rnc" }, missing)).toBe(2);
    expect(log.execs).toEqual([]);
    expect(log.downloads).toEqual([]);
    expect(log.err).toContain("JING_JAR");
  });

  it("checks the jar path it was given", async () => {
    const { deps } = harness(async () => ({ code: 0, output: "" }));
    const seen: string[] = [];
    const spy = { ...deps, jarExists: (jar: string) => (seen.push(jar), true) };
    await validate([], { JING_JAR: "/j.jar", HEALTHKIT_RNC: "/s.rnc" }, spy);
    expect(seen).toEqual(["/j.jar"]);
  });

  it("returns 0 when valid, using the local schema without download", async () => {
    const { log, deps } = harness(async () => ({ code: 0, output: "" }));
    const env = { JING_JAR: "/j.jar", HEALTHKIT_RNC: "/s.rnc" };
    expect(await validate(["/e.xml"], env, deps)).toBe(0);
    expect(log.downloads).toEqual([]);
    expect(log.execs).toEqual([["java", "-jar", "/j.jar", "-c", "/s.rnc", "/e.xml"]]);
  });

  it("downloads the pinned schema and returns 1 with Jing messages when invalid", async () => {
    const { log, deps } = harness(async () => ({ code: 1, output: "e.xml:3:1: error: bad\n" }));
    expect(await validate(["/e.xml"], { JING_JAR: "/j.jar" }, deps)).toBe(1);
    expect(log.downloads).toEqual([SCHEMA_URL]);
    expect(log.err).toContain("e.xml:3:1: error: bad");
  });

  it("returns 2 when Jing cannot run or the download fails", async () => {
    const stub = harness(async () => ({ code: -1, output: "" }));
    expect(await validate([], { JING_JAR: "/j.jar", HEALTHKIT_RNC: "/s.rnc" }, stub.deps)).toBe(2);
    const failing = harness(async () => ({ code: 0, output: "" }));
    const deps = {
      ...failing.deps,
      download: async () => {
        throw new Error("schema download failed: HTTP 500");
      },
    };
    expect(await validate([], { JING_JAR: "/j.jar" }, deps)).toBe(2);
    expect(failing.log.execs).toEqual([]);
  });
});

describe("isEntryPoint", () => {
  const moduleUrl = pathToFileURL(script).href;
  it("is true for the module path itself", () => {
    expect(isEntryPoint(script, moduleUrl)).toBe(true);
  });
  it("is false, without throwing, for a missing or absent argv[1]", () => {
    expect(isEntryPoint(undefined, moduleUrl)).toBe(false);
    expect(isEntryPoint("/nonexistent/steve-no-such-file.mjs", moduleUrl)).toBe(false);
  });
  it("is false for another existing file", () => {
    expect(isEntryPoint(fileURLToPath(import.meta.url), moduleUrl)).toBe(false);
  });
});

describe("validate with the real jar check", () => {
  it("rejects a directory and accepts a file as JING_JAR", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jing-"));
    try {
      const jarFile = path.join(dir, "jing.jar");
      fs.writeFileSync(jarFile, "");
      const { log, deps } = harness(async () => ({ code: 0, output: "" }));
      const real = { exec: deps.exec, download: deps.download, stdout: deps.stdout, stderr: deps.stderr };
      const env = (jar: string) => ({ JING_JAR: jar, HEALTHKIT_RNC: "/s.rnc" });

      expect(await validate(["/e.xml"], env(dir), real)).toBe(2);
      expect(log.execs).toEqual([]);

      expect(await validate(["/e.xml"], env(jarFile), real)).toBe(0);
      expect(log.execs).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
