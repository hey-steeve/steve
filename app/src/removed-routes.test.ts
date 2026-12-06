import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { featureNavItems } from "./app/feature-shell";
import { HomeScreen } from "./app/home-screen";
import { homeTestProps } from "./app/home-test-fixture";
import { appTabs } from "./app/tabs";
import { premiumFeatures } from "./community/plan";
import { baseSearchEntries, searchApp } from "./search/search";

const removedPages = ["va" + "ult"];
const removedRoutePatterns = removedPages.map((page) => new RegExp(`(?<!@steve)/${page}\\b`));
const removedPackages = ["vault", "inbox"].map((name) => `@steve/${name}`);
const srcDir = fileURLToPath(new URL(".", import.meta.url));
const testFile = fileURLToPath(import.meta.url);

export function findRemovedRoutes(source: string): string[] {
  return removedRoutePatterns.flatMap((pattern) => source.match(pattern)?.[0] ?? []);
}

const packageGuardedDirectory = "app/";

export function findRemovedViolations(relativePath: string, source: string): string[] {
  const guardsPackages = relativePath.split(sep).join("/").startsWith(packageGuardedDirectory);
  const packages = guardsPackages ? removedPackages.filter((value) => source.includes(value)) : [];
  return [...packages, ...findRemovedRoutes(source)];
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" || entry.name === ".next" ? [] : sourceFiles(path);
    }
    return entry.isFile() && /\.tsx?$/.test(entry.name) && path !== testFile ? [path] : [];
  });
}

it.each(removedPages)("has no app directory for %s", (page) => {
  expect(existsSync(join(srcDir, "app", page))).toBe(false);
});

it.each([
  ['"/vault"', ["/vault"]],
  ["'/inbox'", []],
  ['`/vault/${id}`', ["/vault"]],
  ['"/vault?x=1"', ["/vault"]],
  ['"/inbox#a"', []],
  ['href="/vault"', ["/vault"]],
  ['href={"/inbox"}', []],
  ["<span>/vault</span>", ["/vault"]],
  ['"/account/inbox"', []],
  ['"/reminders"', []],
  ['"/vaulted"', []],
] as const)("scans %s for removed routes", (source, expected) => {
  expect(findRemovedRoutes(source)).toEqual(expected);
});

it.each([
  ["app/page.tsx", 'import "@steve/vault";', ["@steve/vault"]],
  ["app/api/chat/route.ts", 'import "@steve/inbox";', ["@steve/inbox"]],
])("flags a removed package import in %s", (path, source, expected) => {
  expect(findRemovedViolations(path, source)).toEqual(expected);
});

it.each([
  ["journey/zz.ts", 'export * from "@steve/vault";'],
  ["server/zz.ts", 'import "@steve/inbox";'],
])("allows a back-end package import in %s", (path, source) => {
  expect(findRemovedViolations(path, source)).toEqual([]);
});

it.each([
  ["app/page.tsx", '"/vault"', ["/vault"]],
  ["journey/zz.ts", '"/vault"', ["/vault"]],
  ["server/zz.ts", '"/inbox"', []],
  ["journey/zz.ts", 'import "@steve/vault"; "/inbox"', []],
])("checks route literals in %s", (path, source, expected) => {
  expect(findRemovedViolations(path, source)).toEqual(expected);
});

it("has no removed route literals or front package imports in app source", () => {
  const matches = sourceFiles(srcDir).flatMap((path) => {
    const relativePath = relative(srcDir, path);
    return findRemovedViolations(relativePath, readFileSync(path, "utf8")).map(
      (value) => `${relativePath}: ${value}`,
    );
  });
  expect(matches).toEqual([]);
});

it.each(removedPages)("keeps %s out of navigation, home, search, and premium features", (page) => {
  const route = `/${page}`;
  expect(appTabs.map((item) => item.href)).not.toContain(route);
  expect(featureNavItems.map((item) => item.href)).not.toContain(route);
  const homeHrefs = [...renderToStaticMarkup(createElement(HomeScreen, homeTestProps)).matchAll(/href="([^"]*)"/g)].map((match) => match[1]);
  expect(homeHrefs.length).toBeGreaterThan(0);
  expect(homeHrefs).not.toContain(route);
  expect(searchApp(page, baseSearchEntries()).filter((item) => item.kind === "page")).toEqual([]);
  expect(Object.keys(premiumFeatures)).not.toContain(page);
});

it("keeps inbox out of app tabs and feature navigation", () => {
  expect(appTabs.map((item) => item.href)).not.toContain("/inbox");
  expect(featureNavItems.map((item) => item.href)).not.toContain("/inbox");
});
