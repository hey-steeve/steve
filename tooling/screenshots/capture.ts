/// <reference lib="dom" />

import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page, type Response } from "playwright";
import {
  allowUrl,
  fixedInstant,
  fixtureFor,
  host,
  mobileContext,
  mockApi,
  mockError,
  resolvePort,
  screens,
  screenshotName,
  variants,
} from "./fixtures.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const appDir = join(root, "app");
const outputDir = join(root, ".screenshots");
const timeout = 60_000;

async function prepareState(page: Page, scenario: ReturnType<typeof fixtureFor>["scenario"]) {
  switch (scenario) {
    case "chat-error":
      await page.getByRole("textbox", { name: "Message for Steve" }).fill("Hello, Steve.");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: mockError }).waitFor();
      await page.locator(".chat-hero").waitFor({ state: "hidden" });
      break;
    case "empty-week":
      await page.getByRole("button", { name: "Next week" }).click();
      await page.getByRole("heading", { name: "No confirmed appointment that day" }).waitFor();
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
  const options = {
    animations: "disabled",
    style: "nextjs-portal { display: none !important; }",
  } as const;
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
        await page.routeWebSocket(/.*/, async (socket) => socket.close());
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

        const response = await page.goto(`${origin}${screen.route}`, { waitUntil: "networkidle" });
        if (!response?.ok()) throw new Error(`Could not load ${screen.route} (HTTP ${response?.status()}).`);
        await page.getByRole("heading", { level: 1, name: screen.heading }).waitFor();
        await prepareState(page, fixture.scenario);
        await assertAlanSans(page, fontResponses, alanSans);
        const png = await settledScreenshot(page);
        if (pageErrors.length > 0) throw new AggregateError(pageErrors, `Page error on ${page.url()}.`);
        signal.throwIfAborted();

        const path = join(outputDir, screenshotName(screen.name, variant.name));
        await writeFile(path, png);
        process.stdout.write(`${path}\n`);
        if (variant.name === "error" && fixture.scenario === undefined) {
          process.stdout.write(`${screen.name} has no API-driven error state.\n`);
        }
      } finally {
        await context.close();
      }
    }
  }
}

async function main() {
  const port = resolvePort(process.env["SCREENSHOT_PORT"]);
  const nextBin = join(appDir, "node_modules/next/dist/bin/next");
  const mode = existsSync(join(appDir, ".next/BUILD_ID")) ? "start" : "dev";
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
  const server = spawn(process.execPath, [nextBin, mode, "--hostname", host, "--port", String(port)], {
    cwd: appDir,
    env,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = new Promise<string>((resolve) => {
    server.once("error", (error) => resolve(error.message));
    server.once("close", (code, signal) => resolve(`exit ${signal ?? code}`));
  });
  const serverFailure = closed.then((reason) => {
    throw new Error(`Next.js stopped on ${host}:${port} (${reason}).`);
  });
  const ready = new Promise<void>((resolve) => {
    createInterface({ input: server.stdout }).on("line", (line) => {
      process.stdout.write(`${line}\n`);
      if (line.includes("Ready in ")) resolve();
    });
  });

  function signalServer(signal: NodeJS.Signals) {
    if (server.pid === undefined) return;
    try {
      if (process.platform === "win32") server.kill(signal);
      else process.kill(-server.pid, signal);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
    }
  }

  const stop = new AbortController();
  const interrupt = () => stop.abort(new Error("Screenshot capture interrupted."));
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  const interrupted = once(stop.signal, "abort").then(() => stop.signal.throwIfAborted());
  const startupTimeout = delay(timeout, undefined, { ref: false }).then(() => {
    throw new Error(`Next.js did not start on ${host}:${port}.`);
  });

  let browser: Browser | undefined;
  try {
    await Promise.race([ready, serverFailure, interrupted, startupTimeout]);
    const { NODE_OPTIONS: _preload, ...browserEnv } = env;
    browser = await chromium.launch({ env: browserEnv });
    stop.signal.throwIfAborted();
    process.stdout.write(`Chromium ${browser.version()}\n`);
    await Promise.race([capture(browser, port, stop.signal), serverFailure, interrupted]);
  } finally {
    signalServer("SIGTERM");
    try {
      await browser?.close();
    } finally {
      if (!await Promise.race([closed.then(() => true), delay(5000, false, { ref: false })])) {
        signalServer("SIGKILL");
        await closed;
      }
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
