import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  compareExtraction,
  configTracesPdfWorker,
  dockerfileShipsStandalone,
  expectedText,
  freePort,
  probeRouteDir,
  probeRoutePath,
  probeRouteSource,
  removeProbe,
  serverEnv,
  stripComments,
  writeProbe,
} from "./check-standalone-pdf.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("probe route", () => {
  it("is never committed", () => {
    expect(existsSync(path.join(root, probeRouteDir))).toBe(false);
  });

  it("sends PDF bytes through the real vault path and returns the text", () => {
    expect(probeRoutePath).toBe(`${probeRouteDir}/route.ts`);
    expect(probeRouteSource).toContain('from "@steve/vault"');
    expect(probeRouteSource).toContain('mimeType: "application/pdf"');
    expect(probeRouteSource).toContain("request.arrayBuffer()");
    expect(probeRouteSource).toContain("result.value.extractedText");
    expect(probeRouteSource).toContain('runtime = "nodejs"');
  });

  it("is written and removed, twice without error", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pdf-probe-"));
    try {
      writeProbe(dir);
      expect(readFileSync(path.join(dir, probeRoutePath), "utf8")).toBe(probeRouteSource);
      removeProbe(dir);
      expect(existsSync(path.join(dir, probeRouteDir))).toBe(false);
      expect(() => removeProbe(dir)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("removes a leftover route that has extra files", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pdf-probe-"));
    try {
      mkdirSync(path.join(dir, probeRouteDir), { recursive: true });
      writeFileSync(path.join(dir, probeRouteDir, "other.ts"), "x");
      removeProbe(dir);
      expect(existsSync(path.join(dir, probeRouteDir))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("compareExtraction", () => {
  const ok = JSON.stringify({ ok: true, text: expectedText });

  it("accepts the exact text", () => {
    expect(compareExtraction(200, ok).ok).toBe(true);
  });

  it.each([
    ["wrong status", 500, ok],
    ["not JSON", 200, "<html>"],
    ["null body", 200, "null"],
    ["extraction error", 200, JSON.stringify({ ok: false, error: { code: "INVALID_DOCUMENT" } })],
    ["other text", 200, JSON.stringify({ ok: true, text: "Other." })],
    ["text with suffix", 200, JSON.stringify({ ok: true, text: `${expectedText} ` })],
    ["empty text", 200, JSON.stringify({ ok: true, text: "" })],
  ])("rejects %s", (_name, status, body) => {
    expect(compareExtraction(status, body).ok).toBe(false);
  });

  it("names the error code and never echoes extracted text", () => {
    const failed = compareExtraction(200, JSON.stringify({ ok: false, error: { code: "INVALID_DOCUMENT" } }));
    expect(failed.detail).toContain("INVALID_DOCUMENT");
    expect(compareExtraction(200, JSON.stringify({ ok: true, text: "secret-canary" })).detail).not.toContain(
      "secret-canary",
    );
  });
});

describe("Dockerfile runner stage", () => {
  const dockerfile = read("Dockerfile");

  it("copies the standalone output to ./ and starts app/server.js", () => {
    expect(dockerfileShipsStandalone(dockerfile)).toBe(true);
  });

  it.each([
    ["copy removed", (t: string) => t.replace(/^COPY .*\.next\/standalone .*\n/m, "")],
    ["copy to a subfolder", (t: string) => t.replace("/repo/app/.next/standalone ./", "/repo/app/.next/standalone ./app")],
    ["copy from deps", (t: string) => t.replace("--from=build --chown=node:node /repo/app/.next/standalone", "--from=deps --chown=node:node /repo/app/.next/standalone")],
    ["other start file", (t: string) => t.replace("node app/server.js", "node server.js")],
    ["no runner stage", (t: string) => t.replace("AS runner", "AS final")],
    ["runner not the last stage", (t: string) => `${t}\nFROM node:24-slim AS other\nCMD ["node", "other.js"]\n`],
    ["last CMD differs", (t: string) => `${t.trimEnd()}\nCMD ["node", "other.js"]\n`],
    ["extra standalone copy from deps", (t: string) => t.replace(/^(COPY .*\.next\/standalone .*\n)/m, "$1COPY --from=deps /repo/app/.next/standalone ./\n")],
    ["copy only in the build stage", (t: string) => t.replace(/^COPY .*\.next\/standalone .*\n/m, "").replace("FROM node:24-slim AS runner", "COPY --from=build /repo/app/.next/standalone ./\nFROM node:24-slim AS runner")],
  ])("rejects: %s", (_name, mutate) => {
    expect(dockerfileShipsStandalone(mutate(dockerfile))).toBe(false);
  });
});

describe("next config tracing", () => {
  const config = read("app/next.config.ts");

  it("keeps pdfjs-dist external and traces its worker", () => {
    expect(configTracesPdfWorker(config)).toBe(true);
  });

  it.each([
    ["include removed", (t: string) => t.replace(/.*outputFileTracingIncludes.*\n/, "")],
    ["wrong worker file", (t: string) => t.replace("pdf.worker.mjs", "pdf.mjs")],
    ["external package removed", (t: string) => t.replace('serverExternalPackages: ["pdfjs-dist"]', "serverExternalPackages: []")],
    ["output not standalone", (t: string) => t.replace('output: "standalone"', 'output: "export"')],
    ["output only in a comment", (t: string) => t.replace('output: "standalone"', '// output: "standalone"')],
    ["include only in a comment", (t: string) => t.replace(/^(\s*)(outputFileTracingIncludes.*)$/m, "$1// $2")],
    ["include in a block comment", (t: string) => t.replace(/^(\s*)(outputFileTracingIncludes.*)$/m, "$1/* $2 */")],
    ["include key not /**", (t: string) => t.replace('"/**"', '"/api/**"')],
  ])("rejects: %s", (_name, mutate) => {
    expect(configTracesPdfWorker(mutate(config))).toBe(false);
  });
});

describe("config variants and helpers", () => {
  const config = read("app/next.config.ts");

  it("accepts single quotes", () => {
    expect(configTracesPdfWorker(config.replaceAll('"', "'"))).toBe(true);
  });

  it("strips comments and keeps strings", () => {
    expect(stripComments('a // x\nb /* y */ c "// z"')).toBe('a \nb  c "// z"');
  });

  it("passes only allowlisted env names to the server", () => {
    const env = serverEnv(4567, { PATH: "/bin", SECRET_TOKEN: "canary", NODE_ENV: "development" });
    expect(Object.keys(env).sort()).toEqual(["HOSTNAME", "NEXT_TELEMETRY_DISABLED", "NODE_ENV", "PATH", "PORT"]);
    expect(env["NODE_ENV"]).toBe("production");
    expect(env["PORT"]).toBe("4567");
  });
});

describe("entry point", () => {
  it("fails closed through the real CLI when realpathSync throws", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pdf-entry-"));
    try {
      const script = path.join(root, "tooling/check-standalone-pdf.mjs");
      const launcher = path.join(dir, "launch.mjs");
      writeFileSync(
        launcher,
        [
          `process.argv[1] = ${JSON.stringify(path.join(dir, "missing-entry"))};`,
          `await import(${JSON.stringify(pathToFileURL(script).href)});`,
        ].join("\n"),
      );
      const result = spawnSync("node", [launcher], { encoding: "utf8" });
      const output = `${result.stdout}${result.stderr}`;
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe("standalone pdf check: file system error. Check failed.\n");
      expect(output.includes(dir)).toBe(false);
      expect(output.includes("missing-entry")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("run wiring", () => {
  const source = read("tooling/check-standalone-pdf.mjs");

  it.each([
    ["server runs from the temp dir", 'cwd: tmp, stdio: "ignore"'],
    ["cleanup removes app/.next", 'rmSync(path.join(repo, "app/.next")'],
    ["cleanup kills the build group", "stop(build, true)"],
    ["cleanup kills the server", "stop(server)"],
    ["server env is the allowlist", "env: serverEnv(port)"],
  ])("keeps: %s", (_name, snippet) => {
    expect(source).toContain(snippet);
  });
});

describe("freePort", () => {
  it("returns a usable port other than 3000", async () => {
    const port = await freePort();
    expect(port).toBeGreaterThan(0);
    expect(port).not.toBe(3000);
  });
});
