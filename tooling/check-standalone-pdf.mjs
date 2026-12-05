// Proves synthetic PDF extraction works in the packaged Next standalone server.
// Usage: node tooling/check-standalone-pdf.mjs. Slow (full build). Not part of `pnpm verify`.
// It writes a temporary probe route, builds, copies the standalone output to a
// temp dir outside the repo, starts it on 127.0.0.1, POSTs a synthetic PDF, and
// removes the route, app/.next and the temp dir in every exit path.
// Never prints env values.
import { spawn } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const probeRouteDir = "app/src/app/api/pdf-probe";
export const probeRoutePath = `${probeRouteDir}/route.ts`;
export const expectedText = "Synthetic PDF follow-up.";

export const probeRouteSource = `import { InMemoryDocumentStorage, createVault } from "@steve/vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const vault = createVault({ storage: new InMemoryDocumentStorage() });
  const result = await vault.store({
    fileName: "probe.pdf",
    mimeType: "application/pdf",
    content: new Uint8Array(await request.arrayBuffer()),
    provenance: { kind: "synthetic-upload", sourceId: "pdf_probe" },
  });
  return Response.json(
    result.ok ? { ok: true, text: result.value.extractedText } : { ok: false, error: result.error },
  );
}
`;

/** Compares the probe response with the expected text. Never echoes extracted text. */
export function compareExtraction(status, body) {
  if (status !== 200) {
    return { ok: false, detail: `probe returned HTTP ${status}` };
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, detail: "probe body is not JSON" };
  }
  if (parsed === null || typeof parsed !== "object" || parsed.ok !== true) {
    const code = parsed?.error?.code;
    return { ok: false, detail: `extraction failed${typeof code === "string" ? ` (${code})` : ""}` };
  }
  if (parsed.text !== expectedText) {
    return { ok: false, detail: "extracted text differs from the expected text" };
  }
  return { ok: true, detail: "extracted text matches" };
}

/** Removes the temporary probe route. Safe to call twice. */
export function removeProbe(root = repo) {
  rmSync(path.join(root, probeRouteDir), { recursive: true, force: true });
}

/**
 * Makes room for the probe route. Deletes a leftover of this script (only a byte-identical route.ts).
 * Throws and deletes nothing when the dir holds anything else.
 */
export function prepareProbeDir(root = repo) {
  const dir = path.join(root, probeRouteDir);
  if (!pathExists(dir)) {
    return;
  }
  const file = path.join(root, probeRoutePath);
  if (!isLeftoverProbe(dir, file)) {
    throw new Error("app/src/app/api/pdf-probe already exists and is not the probe route");
  }
  rmSync(dir, { recursive: true, force: true });
}

/** True for a dangling symlink too: existsSync would say no. */
function pathExists(target) {
  try {
    lstatSync(target);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

/** True only for a real dir holding one real file: the byte-identical probe route. */
function isLeftoverProbe(dir, file) {
  try {
    if (!lstatSync(dir).isDirectory() || readdirSync(dir).join() !== "route.ts" || !lstatSync(file).isFile()) {
      return false;
    }
    return readFileSync(file, "utf8") === probeRouteSource;
  } catch {
    return false;
  }
}

/** Throws when a build output already exists: this script would delete it. */
export function assertNoBuildOutput(root = repo) {
  if (pathExists(path.join(root, "app/.next"))) {
    throw new Error("app/.next already exists: remove it first");
  }
}

/** Cleanup removes only what this run created. */
export function removeOwned(root, owned) {
  if (owned.probe) {
    removeProbe(root);
  }
  if (owned.build) {
    rmSync(path.join(root, "app/.next"), { recursive: true, force: true });
  }
}

export function writeProbe(root = repo) {
  const file = path.join(root, probeRoutePath);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, probeRouteSource);
}

/** True when the LAST stage is runner, copies the standalone output from build to ./, and its last CMD starts app/server.js. */
export function dockerfileShipsStandalone(text) {
  const stages = text.split(/^FROM\s+/m).slice(1);
  const runner = stages.at(-1);
  if (runner === undefined || !/^\S+\s+AS\s+runner\b/i.test(runner)) {
    return false;
  }
  const lines = runner.split("\n").map((line) => line.trim());
  const copies = lines.filter((line) => /^COPY\b.*\s\/repo\/app\/\.next\/standalone\s+\.\/\s*$/.test(line));
  const lastCmd = lines.filter((line) => /^CMD\b/.test(line)).at(-1);
  return (
    copies.length > 0 &&
    copies.every((line) => /\s--from=build(\s|$)/.test(line)) &&
    lastCmd !== undefined &&
    /\bnode app\/server\.js\b/.test(lastCmd)
  );
}

/** Removes JS comments. Keeps string contents. */
export function stripComments(text) {
  return text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str) => str ?? "");
}

const q = `["']`;
const workerPath = "\\.\\./features/vault/node_modules/pdfjs-dist/legacy/build/pdf\\.worker\\.mjs";

/** True when the Next config is standalone, keeps pdfjs-dist external and traces its worker for every route. */
export function configTracesPdfWorker(source) {
  const text = stripComments(source);
  return (
    new RegExp(`\\boutput:\\s*${q}standalone${q}`).test(text) &&
    new RegExp(`serverExternalPackages:\\s*\\[[^\\]]*${q}pdfjs-dist${q}`).test(text) &&
    new RegExp(`outputFileTracingIncludes:\\s*\\{\\s*${q}/\\*\\*${q}\\s*:\\s*\\[[^\\]]*${q}${workerPath}${q}`).test(text)
  );
}

/** Environment for the standalone server. Allowlist only. */
export function serverEnv(port, env = process.env) {
  const out = { PORT: String(port), HOSTNAME: "127.0.0.1", NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
  if (env.PATH !== undefined) {
    out.PATH = env.PATH;
  }
  return out;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(port, child, failure) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (failure.error !== undefined) {
      throw new Error("standalone server failed to spawn");
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error("standalone server exited early");
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/healthz`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        return;
      }
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("standalone server did not start in 30 s");
}

function runBuild(onChild) {
  const win = process.platform === "win32";
  const child = spawn(win ? "pnpm.cmd" : "pnpm", ["--filter", "@steve/app", "build"], {
    cwd: repo,
    stdio: "ignore",
    shell: win,
    detached: !win,
  });
  onChild(child);
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve() : reject(new Error("app build failed"))));
  });
}

function stop(child, group = false) {
  if (child === undefined || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  try {
    // Build runs detached (own process group): kill pnpm and next together.
    if (process.platform !== "win32" && group) {
      process.kill(-child.pid, "SIGKILL");
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    // already gone
  }
}

/**
 * Copies standalone + static into a temp dir outside the repo, like the Dockerfile runner stage.
 * verbatimSymlinks keeps pnpm's relative symlinks relative, so they resolve inside the copy.
 */
function stageRunner(tmp) {
  const copy = (from, to) => {
    if (existsSync(path.join(repo, from))) {
      cpSync(path.join(repo, from), path.join(tmp, to), { recursive: true, verbatimSymlinks: true });
    }
  };
  copy("app/.next/standalone", ".");
  copy("app/.next/static", "app/.next/static");
  copy("app/public", "app/public");
}

async function run() {
  let server;
  let build;
  let tmp;
  let step = "setup";
  const owned = { probe: false, build: false };
  const cleanup = () => {
    stop(build, true);
    stop(server);
    removeOwned(repo, owned);
    if (tmp !== undefined) {
      rmSync(tmp, { recursive: true, force: true });
    }
  };
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      cleanup();
      process.stderr.write(`standalone pdf check: FAIL at step "${step}" (${signal})\n`);
      process.exit(1);
    });
  }
  try {
    step = "preconditions";
    if (!configTracesPdfWorker(readFileSync(path.join(repo, "app/next.config.ts"), "utf8"))) {
      throw new Error("app/next.config.ts does not trace the pdf.js worker");
    }
    if (!dockerfileShipsStandalone(readFileSync(path.join(repo, "Dockerfile"), "utf8"))) {
      throw new Error("Dockerfile runner stage does not ship the standalone output");
    }
    step = "write probe route";
    assertNoBuildOutput();
    prepareProbeDir();
    owned.probe = true;
    writeProbe();
    step = "build (pnpm --filter @steve/app build)";
    owned.build = true;
    await runBuild((child) => {
      build = child;
    });
    step = "stage runner copy";
    if (!existsSync(path.join(repo, "app/.next/standalone/app/server.js"))) {
      throw new Error("app/.next/standalone/app/server.js is missing");
    }
    tmp = mkdtempSync(path.join(tmpdir(), "steve-standalone-"));
    stageRunner(tmp);
    step = "start standalone server";
    const port = await freePort();
    const failure = {};
    server = spawn(process.execPath, ["app/server.js"], { cwd: tmp, stdio: "ignore", env: serverEnv(port) });
    server.once("error", (error) => {
      failure.error = error;
    });
    await waitForServer(port, server, failure);
    step = "POST synthetic PDF";
    const { syntheticPdf } = await import(pathToFileURL(path.join(repo, "features/vault/src/test-pdf-fixture.ts")).href);
    const response = await fetch(`http://127.0.0.1:${port}/api/pdf-probe`, {
      method: "POST",
      body: syntheticPdf([expectedText]),
      signal: AbortSignal.timeout(20000),
    });
    step = "compare extracted text";
    const result = compareExtraction(response.status, await response.text());
    if (!result.ok) {
      throw new Error(result.detail);
    }
    process.stdout.write(`standalone pdf check: PASS (${result.detail})\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    process.stderr.write(`standalone pdf check: FAIL at step "${step}": ${message}\n`);
    return 1;
  } finally {
    cleanup();
  }
}

export function entryPointResult(realpath = realpathSync) {
  if (process.argv[1] === undefined) {
    return "skip";
  }
  try {
    return realpath(process.argv[1]) === realpath(fileURLToPath(import.meta.url)) ? "run" : "skip";
  } catch {
    return "fs-error";
  }
}

const entry = entryPointResult();
if (entry === "fs-error") {
  process.stderr.write("standalone pdf check: file system error. Check failed.\n");
  process.exit(1);
}
if (entry === "run") {
  process.exit(await run());
}
