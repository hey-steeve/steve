import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { featureNavItems } from "./app/feature-shell";
import { homeAccountLinks, homeSpace } from "./chat/home-summary";
import { premiumFeatures } from "./community/plan";
import { baseSearchEntries, searchApp } from "./search/search";

const removedPages = ["va" + "ult", "in" + "box"];
const removedRoutePatterns = removedPages.map((page) => new RegExp(`/${page}\\b`));
const removedPackages = removedPages.map((page) => `@steve/${page}`);
const srcDir = fileURLToPath(new URL(".", import.meta.url));
const testFile = fileURLToPath(import.meta.url);

export function findRemovedRoutes(source: string): string[] {
  return removedRoutePatterns.flatMap((pattern) => source.match(pattern)?.[0] ?? []);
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
  ["'/inbox'", ["/inbox"]],
  ['`/vault/${id}`', ["/vault"]],
  ['"/vault?x=1"', ["/vault"]],
  ['"/inbox#a"', ["/inbox"]],
  ['href="/vault"', ["/vault"]],
  ['href={"/inbox"}', ["/inbox"]],
  ["<span>/vault</span>", ["/vault"]],
  ['"/account/inbox"', ["/inbox"]],
  ['"/reminders"', []],
  ['"/vaulted"', []],
] as const)("scans %s for removed routes", (source, expected) => {
  expect(findRemovedRoutes(source)).toEqual(expected);
});

it("has no removed route literals or feature imports in app source", () => {
  const matches = sourceFiles(srcDir).flatMap((path) => {
    const source = readFileSync(path, "utf8");
    const packages = removedPackages.filter((value) => source.includes(value));
    return [...packages, ...findRemovedRoutes(source)].map(
      (value) => `${relative(srcDir, path)}: ${value}`,
    );
  });
  expect(matches).toEqual([]);
});

it.each(removedPages)("keeps %s out of navigation, home, search, and premium features", (page) => {
  const route = `/${page}`;
  expect(featureNavItems.map((item) => item.href)).not.toContain(route);
  expect(homeAccountLinks.map((item) => item.href)).not.toContain(route);
  expect(homeSpace.map((item) => item.href)).not.toContain(route);
  expect(searchApp(page, baseSearchEntries()).filter((item) => item.kind === "page")).toEqual([]);
  expect(Object.keys(premiumFeatures)).not.toContain(page);
});
