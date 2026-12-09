import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { baseSearchEntries } from "../search/search";
import { appTabs, isTabRoute, returnHrefFor, steveHrefFor, tabIdFor } from "./tabs";

const tabs = [
  ["home", "/"],
  ["agenda", "/agenda"],
  ["documents", "/documents"],
  ["challenges", "/challenges"],
] as const;

it("defines the four tabs in navigation order", () => {
  expect(appTabs.map(({ id, href }) => [id, href])).toEqual(tabs);
  for (const path of ["/chat", "/health", "/inbox", "/profile"]) {
    expect(tabIdFor(path)).toBeUndefined();
    expect(isTabRoute(path)).toBe(false);
  }
});

it.each(tabs)("builds a chat link for %s and maps the tab route", (id, path) => {
  expect(tabIdFor(path)).toBe(id);
  expect(isTabRoute(path)).toBe(true);
  expect(steveHrefFor(id)).toBe(`/chat?from=${id}`);
});

it("links Health to the lab proposal and back", () => {
  expect(steveHrefFor("lab")).toBe("/chat?from=lab");
  expect(returnHrefFor("lab")).toBe("/health");
});

it.each([
  ...tabs,
  [undefined, "/"],
  [null, "/"],
  ["", "/"],
  ["unknown", "/"],
  ["constructor", "/"],
  ["/agenda", "/"],
  ["//evil.example", "/"],
  ["https://evil.example/", "/"],
  ["/" + "vault", "/"],
  ["%2F%2Fevil.example", "/"],
  [["agenda", "documents"], "/"],
] as const)("resolves chat origin %j to %s", (from, href) => {
  expect(returnHrefFor(from)).toBe(href);
});

const appRoutesDir = path.dirname(fileURLToPath(import.meta.url));

function missingRouteFiles(items: readonly { readonly href: string }[]): string[] {
  return items
    .filter(({ href }) => !existsSync(path.join(appRoutesDir, href.replace(/^\/+/, ""), "page.tsx")))
    .map(({ href }) => href);
}

it("links only to routes that have a page.tsx file on disk", () => {
  expect(missingRouteFiles(appTabs)).toEqual([]);
  // Guard proof: a nonexistent route must be flagged by the same check.
  expect(missingRouteFiles([...appTabs, { href: "/missing-route-proof" }])).toEqual(["/missing-route-proof"]);
});

it("keeps chat destinations behind the Steve link builder", () => {
  // Scan literals so an indirect href, push, or replace is covered too.
  const chatPath = /["'`]\/chat(?=[/?#"'`]|\$\{)/;
  expect(chatPath.test('router.push("/chat?from=x")')).toBe(true);
  expect(chatPath.test('router.push("/chatter")')).toBe(false);
  expect(appSources().length).toBeGreaterThan(0);
  const offenders = appSources().filter((file) => {
    const source = readFileSync(path.join(appRoutesDir, file), "utf8");
    const code = file === "tabs.ts" ? source.replace("`/chat?from=${from}`", "") : source;
    return chatPath.test(code);
  });
  expect(offenders).toEqual([]);
  expect(baseSearchEntries().filter(({ href }) => /^\/chat(?:[/?#]|$)/.test(href))).toEqual([]);
});

function appSources(directory = ""): string[] {
  return readdirSync(path.join(appRoutesDir, directory), { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return file === "api" || file === "chat" ? [] : appSources(file);
    return /\.[cm]?[jt]sx?$/.test(file) && !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file) ? [file] : [];
  });
}
