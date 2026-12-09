/// <reference lib="dom" />

import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page, type Response } from "playwright";
import { fr } from "../../app/src/i18n/catalogs/fr.ts";
import {
  allowUrl,
  buildCommand,
  fixedInstant,
  fixtureFor,
  host,
  mobileContext,
  mockApi,
  mockError,
  resolvePort,
  screens,
  screenshotName,
  startCommand,
  variantShouldDiffer,
  variants,
} from "./fixtures.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const appDir = join(root, "app");
const outputDir = join(root, ".screenshots");
const timeout = 60_000;

async function prepareState(page: Page, action: ReturnType<typeof fixtureFor>["action"]) {
  switch (action) {
    case "chat-error":
      await page.getByRole("textbox", { name: fr["chat.composer.label"], exact: true }).fill("Hello, Steve.");
      await page.getByRole("button", { name: fr["chat.composer.send"], exact: true }).click();
      await page.getByRole("alert").filter({ hasText: mockError }).waitFor();
      await page.locator(".ui-tab-screen").waitFor({ state: "hidden" });
      break;
    case "empty-week":
      await page.getByRole("link", { name: fr["agenda.week.previous"], exact: true }).click();
      await page.getByRole("heading", { name: fr["agenda.empty.title"], exact: true }).waitFor();
      break;
  }
}

async function assertAlanSans(page: Page, responses: readonly Response[], expectedFont: Buffer) {
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    const body = getComputedStyle(document.body);
    const firstFamily = (css: string) => css.split(",")[0]?.trim().replace(/^['"]|['"]$/g, "");
    const alanSans = firstFamily(body.getPropertyValue("--font-alan-sans"));
    return alanSans && firstFamily(body.fontFamily) === alanSans && Array.from(document.fonts).some(
      (face) => firstFamily(face.family) === alanSans && face.status === "loaded",
    );
  });
  const fontBodies = await Promise.all(responses.map((response) => response.body()));
  if (!loaded || !fontBodies.some((body) => body.equals(expectedFont))) {
    throw new Error(`Alan Sans (AlanSans-Variable.woff2) failed to load on ${page.url()}.`);
  }
}

async function settledScreenshot(page: Page): Promise<Buffer> {
  const options = { animations: "disabled" } as const;
  let previous = await page.screenshot(options);
  for (let frame = 0; frame < 20; frame += 1) {
    await delay(100);
    const current = await page.screenshot(options);
    if (previous.equals(current)) return current;
    previous = current;
  }
  throw new Error(`Screenshot did not settle on ${page.url()}.`);
}

async function capture(browser: Browser, port: number, signal: AbortSignal) {
  const origin = `http://${host}:${port}`;
  const alanSans = await readFile(join(appDir, "src/fonts/AlanSans-Variable.woff2"));
  await mkdir(outputDir, { recursive: true });

  for (const screen of screens) {
    let normal: Buffer | undefined;
    for (const variant of variants) {
      signal.throwIfAborted();
      const fixture = fixtureFor(screen, variant);
      const context = await browser.newContext(mobileContext);
      try {
        await context.addInitScript((storage) => {
          for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value);
        }, fixture.storage);
        const page = await context.newPage();
        page.setDefaultTimeout(timeout);
        const pageErrors: Error[] = [];
        const fontResponses: Response[] = [];
        page.on("pageerror", (error) => pageErrors.push(error));
        page.on("response", (response) => {
          if (response.ok() && response.request().resourceType() === "font") fontResponses.push(response);
        });
        await page.clock.setFixedTime(new Date(fixedInstant));
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          if (!allowUrl(url, port)) {
            await route.abort("blockedbyclient");
          } else if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
            await route.fulfill(mockApi(url.pathname, fixture.apiStatus));
          } else {
            const response = await route.fetch({ maxRedirects: 0, timeout });
            // Navigate directly to canonical routes so redirects cannot escape the request handler.
            if (response.status() >= 300 && response.status() < 400 && response.headers()["location"]) {
              await route.abort("blockedbyclient");
            } else {
              await route.fulfill({ response });
            }
          }
        });

        const response = await page.goto(new URL(fixture.route, origin).href, { waitUntil: "networkidle" });
        if (!response?.ok()) throw new Error(`Could not load ${fixture.route} (HTTP ${response?.status()}).`);
        await page.waitForFunction(
          () => Object.keys(document.body).some((key) => key.startsWith("__reactFiber$")),
          undefined, { timeout },
        ).catch((cause: unknown) => {
          throw new Error(`Page ${fixture.route} (${screen.name}-${variant.name}) did not hydrate.`, { cause });
        });
        await page.getByRole("heading", { level: 1, name: fixture.heading, exact: true }).waitFor();
        await prepareState(page, fixture.action);
        await assertAlanSans(page, fontResponses, alanSans);
        const png = await settledScreenshot(page);
        if (pageErrors.length > 0) throw new AggregateError(pageErrors, `Page error on ${page.url()}.`);
        signal.throwIfAborted();

        const name = screenshotName(screen.name, variant.name);
        if (variant.name === "normal") {
          normal = png;
        } else if (variantShouldDiffer(screen, variant)) {
          if (normal?.equals(png)) throw new Error(`${name}: fixtures had no effect.`);
        } else {
          const state = variant.name === "error" ? "API-driven error" : variant.name;
          process.stdout.write(`${screen.name} has no ${state} state.\n`);
        }
        const path = join(outputDir, name);
        await writeFile(path, png);
        process.stdout.write(`${path}\n`);
      } finally {
        await context.close();
      }
    }
  }
}

function spawnNext(args: string[], env: NodeJS.ProcessEnv) {
  const nextBin = join(appDir, "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, ...args], {
    cwd: appDir,
    env: { ...env, STEVE_UI_GALLERY: "1" },
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  const closed = new Promise<{ code: number | null; reason: string }>((resolve) => {
    child.once("error", (error) => resolve({ code: null, reason: error.message }));
    child.once("close", (code, signal) => resolve({ code, reason: `exit ${signal ?? code}` }));
  });

  function signalProcess(signal: NodeJS.Signals) {
    if (child.pid === undefined) return;
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
    }
  }

  return {
    stdout: child.stdout,
    closed,
    async stop() {
      signalProcess("SIGTERM");
      if (!await Promise.race([closed.then(() => true), delay(5000, false, { ref: false })])) {
        signalProcess("SIGKILL");
        await closed;
      }
    },
  };
}

function deadline(ms: number, message: string) {
  return delay(ms, undefined, { ref: false }).then(() => { throw new Error(message); });
}

async function main() {
  const port = resolvePort(process.env["SCREENSHOT_PORT"]);
  const preload = new URL("./next-env.mjs", import.meta.url).href;
  const env = {
    PATH: process.env["PATH"],
    HOME: process.env["HOME"],
    TMPDIR: process.env["TMPDIR"],
    TEMP: process.env["TEMP"],
    TMP: process.env["TMP"],
    SystemRoot: process.env["SystemRoot"],
    TZ: mobileContext.timezoneId,
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_OPTIONS: `--import=${preload}`,
  };
  const stop = new AbortController();
  const interrupt = () => stop.abort(new Error("Screenshot capture interrupted."));
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  const interrupted = new Promise<never>((_, reject) => {
    stop.signal.addEventListener("abort", () => reject(stop.signal.reason), { once: true });
  });

  let next: ReturnType<typeof spawnNext> | undefined;
  let browser: Browser | undefined;
  try {
    next = spawnNext(buildCommand(), env);
    const build = await Promise.race([
      next.closed, interrupted, deadline(300_000, "Next.js build timed out after 300 seconds."),
    ]);
    if (build.code !== 0) throw new Error(`Next.js build failed (${build.reason}).`);
    stop.signal.throwIfAborted();

    const server = spawnNext(startCommand(port), env);
    next = server;
    const serverFailure = server.closed.then(({ reason }) => {
      throw new Error(`Next.js stopped on ${host}:${port} (${reason}).`);
    });
    const ready = new Promise<void>((resolve) => {
      createInterface({ input: server.stdout }).on("line", (line) => {
        if (line.includes("Ready in ")) resolve();
      });
    });
    const startupTimeout = deadline(timeout, `Next.js did not start on ${host}:${port}.`);
    await Promise.race([ready, serverFailure, interrupted, startupTimeout]);
    const { NODE_OPTIONS: _preload, ...browserEnv } = env;
    browser = await chromium.launch({ env: browserEnv });
    stop.signal.throwIfAborted();
    process.stdout.write(`Chromium ${browser.version()}\n`);
    await Promise.race([capture(browser, port, stop.signal), serverFailure, interrupted]);
  } finally {
    try {
      await Promise.all([next?.stop(), browser?.close()]);
    } finally {
      process.removeListener("SIGINT", interrupt);
      process.removeListener("SIGTERM", interrupt);
    }
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
}
