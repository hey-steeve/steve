import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  allowUrl,
  buildCommand,
  fixedInstant,
  fixtureFor,
  mobileContext,
  mockApi,
  resolvePort,
  screens,
  screenshotName,
  startCommand,
  variantShouldDiffer,
  variants,
} from "./screenshots/fixtures.ts";

it("uses the requested mobile viewport and 2x scale", () => {
  expect(mobileContext.viewport).toEqual({ width: 390, height: 844 });
  expect(mobileContext.deviceScaleFactor).toBe(2);
  expect(mobileContext.locale).toBe("fr-FR");
  expect(mobileContext.timezoneId).toBe("Europe/Paris");
  expect(mobileContext.reducedMotion).toBe("reduce");
});

it("captures exactly the normal, empty, and error variants", () => {
  expect(variants.map(({ name }) => name)).toEqual(["normal", "empty", "error"]);
});

it("names each file after its screen and variant", () => {
  expect(screens.flatMap(({ name }) => variants.map((variant) => screenshotName(name, variant.name)))).toEqual([
    "home-normal.png", "home-empty.png", "home-error.png",
    "agenda-normal.png", "agenda-empty.png", "agenda-error.png",
    "ui-gallery-normal.png", "ui-gallery-empty.png", "ui-gallery-error.png",
  ]);
});

it("maps every screen to its route and provides a fixture for each variant", () => {
  expect(screens.map(({ name, route }) => [name, route])).toEqual([
    ["home", "/chat"], ["agenda", "/agenda"], ["ui-gallery", "/ui"],
  ]);
  for (const screen of screens) {
    const fixtures = Object.fromEntries(variants.map((variant) => [variant.name, fixtureFor(screen, variant)]));
    if (screen.name === "ui-gallery") {
      expect(fixtures["normal"]?.storage).toEqual({});
    } else {
      expect(fixtures["normal"]?.storage).toHaveProperty(["steve.plan.v1"], "alan");
    }
    expect(fixtures["empty"]?.storage).toEqual({});
    expect(fixtures["error"]?.storage).toEqual(fixtures["normal"]?.storage);
    expect(fixtures["normal"]?.apiStatus).toBe(200);
    expect(fixtures["empty"]?.apiStatus).toBe(200);
    expect(fixtures["error"]?.apiStatus).toBe(503);
  }
  expect(screens.map((screen) => variants.map((variant) => fixtureFor(screen, variant).action))).toEqual([
    [undefined, undefined, "chat-error"],
    [undefined, "empty-week", undefined],
    [undefined, undefined, undefined],
  ]);
});

it("uses the composer entry route and Steve heading for Home errors", () => {
  const home = screens.find(({ name }) => name === "home");
  expect(home && fixtureFor(home, variants[2])).toMatchObject({
    route: "/chat?ecrire=1",
    heading: "Steve",
  });
});

it("expects variants to differ when a scenario or seeded storage changes", () => {
  expect(screens.map((screen) => variants.map((variant) => variantShouldDiffer(screen, variant)))).toEqual([
    [false, true, true],
    [false, true, false],
    [false, false, false],
  ]);
  const unseeded = { name: "unseeded", route: "/chat", heading: "Steve", storage: {}, scenarios: {} } as const;
  expect(variantShouldDiffer(unseeded, variants[1])).toBe(false);
});

it("provides synthetic JSON responses including a chat error", () => {
  expect(mockApi("/api/chat", 200)).toMatchObject({ status: 200, json: { mocked: true } });
  expect(mockApi("/api/chat", 503)).toMatchObject({ status: 503, json: { error: expect.any(String) } });
  expect(mockApi("/api/new-route", 200)).toEqual({ status: 200, json: {} });
  expect(mockApi("/api/new-route", 503).status).toBe(503);
});

it("pins the clock to the same instant for every page", () => {
  expect(fixedInstant).toBe("2026-11-30T08:00:00.000Z");
});

it("allows only HTTP requests to the capture server origin", () => {
  const port = 3240;
  expect(allowUrl(new URL("http://127.0.0.1:3240/chat"), port)).toBe(true);
  for (const url of [
    "http://example.com:3240/api/chat",
    "http://127.0.0.1.example.com:3240/",
    "http://127.0.0.1:3000/",
    "https://127.0.0.1:3240/",
  ]) {
    expect(allowUrl(new URL(url), port), url).toBe(false);
  }
});

it("allows every fixture entry route on the capture origin", () => {
  const port = resolvePort(undefined);
  const origin = `http://127.0.0.1:${port}`;
  for (const screen of screens) {
    for (const variant of variants) {
      const { route } = fixtureFor(screen, variant);
      expect(allowUrl(new URL(route, origin), port), `${screen.name}-${variant.name}`).toBe(true);
    }
  }
});

it("uses 3240 by default, accepts another port, and rejects port 3000", () => {
  expect(resolvePort(undefined)).toBe(3240);
  expect(resolvePort("4521")).toBe(4521);
  expect(() => resolvePort("3000")).toThrow(/3000/);
  for (const value of ["", "0", "65536", "3240junk"]) {
    expect(() => resolvePort(value), value).toThrow(/SCREENSHOT_PORT/);
  }
});

it("builds Next.js in production mode", () => {
  expect(buildCommand()).toEqual(["build"]);
});

it("starts Next.js in production on loopback and rejects port 3000", () => {
  expect(startCommand(resolvePort(undefined))).toEqual(["start", "--hostname", "127.0.0.1", "--port", "3240"]);
  expect(startCommand(4521)).toEqual(["start", "--hostname", "127.0.0.1", "--port", "4521"]);
  expect(() => startCommand(3000)).toThrow(/3000/);
});

it("pins the Playwright dev dependency to an exact version", () => {
  const manifest: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(manifest).toHaveProperty(["devDependencies", "playwright"], expect.stringMatching(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/));
});
