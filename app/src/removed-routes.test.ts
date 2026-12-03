import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { featureNavItems } from "./app/feature-shell";
import { homeAccountLinks, homeSpace } from "./chat/home-summary";
import { premiumFeatures } from "./community/plan";
import { baseSearchEntries, searchApp } from "./search/search";

const removedPages = ["va" + "ult", "in" + "box"];
const removedRoutes = removedPages.map((page) => `/${page}`);
const removedPackages = removedPages.map((page) => `@steve/${page}`);
const srcDir = fileURLToPath(new URL(".", import.meta.url));
const testFile = fileURLToPath(import.meta.url);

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

it("has no removed route literals or feature imports in app source", () => {
  const routeLiterals = removedRoutes.flatMap((route) =>
    ['"', "'", "`"].map((quote) => `${quote}${route}${quote}`),
  );
  const forbidden = [...removedPackages, ...routeLiterals];
  const matches = sourceFiles(srcDir).flatMap((path) => {
    const source = readFileSync(path, "utf8");
    return forbidden
      .filter((value) => source.includes(value))
      .map((value) => `${relative(srcDir, path)}: ${value}`);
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
