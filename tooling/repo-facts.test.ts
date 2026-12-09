import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { designTokens } from "../shared/src/design-tokens.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

/** Major version pinned by `.nvmrc`, or undefined when the file is not a plain major or version. */
export function nvmrcMajor(text: string): number | undefined {
  const match = /^v?(\d+)(?:\.\d+){0,2}$/.exec(text.trim());
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** Minimum major version that `engines.node` asks for, from a `>=N` range. */
export function enginesMajor(range: string): number | undefined {
  const match = /^>=\s*(\d+)/.exec(range.trim());
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** Relative `from "./x"` specifiers in a module that do not end with `.ts`. */
export function relativeImportsWithoutTsExtension(source: string): string[] {
  const specifiers = [...source.matchAll(/from\s+(["'])(\.{1,2}\/[^"']*)\1/g)].map(
    (match) => match[2] ?? "",
  );
  return specifiers.filter((specifier) => !specifier.endsWith(".ts"));
}

/** True when a CI workflow reads the Node version from `.nvmrc`. */
export function usesNvmrc(workflow: string): boolean {
  return /^\s*node-version-file:\s*\.nvmrc\s*$/m.test(workflow);
}

/** Steps that a `verify` script chain is missing from the required list. */
export function missingVerifySteps(script: string, required: readonly string[]): string[] {
  return required.filter((step) => !script.includes(step));
}

/** True when source imports `@steve/shared` (entry or subpath) as a module specifier. */
export function importsSharedPackage(source: string): boolean {
  return /(?:from\s+|import\s*\(\s*|require\s*\(\s*)(["'])@steve\/shared(?:\/[^"']*)?\1/.test(source);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.includes("node_modules"));
}

describe("Node version", () => {
  it("pins the major version that package.json engines asks for", () => {
    const pkg: { engines: { node: string } } = JSON.parse(read("package.json"));
    expect(nvmrcMajor(read(".nvmrc"))).toBe(enginesMajor(pkg.engines.node));
    expect(nvmrcMajor(read(".nvmrc"))).toBe(24);
  });

  it("detects a mismatch (mutation proof)", () => {
    expect(nvmrcMajor("22\n")).not.toBe(enginesMajor(">=24"));
    expect(nvmrcMajor("lts/*")).toBeUndefined();
    expect(enginesMajor("^24")).toBeUndefined();
  });
});

describe("CI Node version", () => {
  it("reads the Node version from .nvmrc", () => {
    expect(usesNvmrc(read(".github/workflows/ci.yml"))).toBe(true);
  });

  it("rejects a hard-coded version (mutation proof)", () => {
    expect(usesNvmrc("with:\n  node-version: 22\n")).toBe(false);
    expect(usesNvmrc("with:\n  node-version-file: .nvmrc\n")).toBe(true);
  });
});

describe("pnpm verify", () => {
  const required = ["pnpm lint", "pnpm typecheck", "pnpm test", "pnpm --filter @steve/app build"];

  it("runs lint, typecheck, test and build", () => {
    const pkg: { scripts: { verify: string } } = JSON.parse(read("package.json"));
    expect(missingVerifySteps(pkg.scripts.verify, required)).toEqual([]);
  });

  it("reports a dropped step (mutation proof)", () => {
    expect(missingVerifySteps("pnpm lint && pnpm test", required)).toEqual([
      "pnpm typecheck",
      "pnpm --filter @steve/app build",
    ]);
    expect(
      missingVerifySteps("pnpm lint && pnpm typecheck && pnpm test && pnpm build:docs", required),
    ).toEqual(["pnpm --filter @steve/app build"]);
  });
});

describe("workspace dependency on @steve/shared", () => {
  it("is declared by every feature that imports it", () => {
    const undeclared: string[] = [];
    for (const feature of readdirSync(path.join(root, "features"), { withFileTypes: true })) {
      if (!feature.isDirectory()) continue;
      const pkgPath = `features/${feature.name}/package.json`;
      if (!existsSync(path.join(root, pkgPath))) continue;
      const pkg: { dependencies?: Record<string, string> } = JSON.parse(read(pkgPath));
      const imports = sourceFiles(`features/${feature.name}`).some((file) =>
        importsSharedPackage(readFileSync(file, "utf8")),
      );
      if (imports && pkg.dependencies?.["@steve/shared"] !== "workspace:*") {
        undeclared.push(pkgPath);
      }
    }
    expect(undeclared).toEqual([]);
  });

  it("detects an import of the entry or the logger subpath (mutation proof)", () => {
    expect(importsSharedPackage('import { log } from "@steve/shared/logger";')).toBe(true);
    expect(importsSharedPackage('import type { Turn } from "@steve/shared";')).toBe(true);
    expect(importsSharedPackage("import { log } from '@steve/shared/logger';")).toBe(true);
    expect(importsSharedPackage('const m = await import("@steve/shared");')).toBe(true);
    expect(importsSharedPackage('const m = require("@steve/shared/logger");')).toBe(true);
    expect(importsSharedPackage('import { x } from "@steve/shared-other";')).toBe(false);
  });
});

describe("@steve/shared entry", () => {
  it("imports its modules with a .ts extension so app/ can bundle the source", () => {
    expect(relativeImportsWithoutTsExtension(read("shared/src/index.ts"))).toEqual([]);
  });

  it("flags a specifier with .js or no extension (mutation proof)", () => {
    const bad = 'export { a } from "./a.js";\nexport { b } from "./b";\nexport { c } from "./c.ts";';
    expect(relativeImportsWithoutTsExtension(bad)).toEqual(["./a.js", "./b"]);
    expect(relativeImportsWithoutTsExtension("export { d } from './d.js';")).toEqual(["./d.js"]);
  });
});

describe("design tokens", () => {
  it("keeps the exact top-level groups and the primary color", () => {
    expect(Object.keys(designTokens).sort()).toEqual([
      "berry",
      "chip",
      "color",
      "contrastPairs",
      "demoTag",
      "elevation",
      "font",
      "frost",
      "hero",
      "motion",
      "radius",
      "radiusScale",
      "shadow",
      "space",
      "spaceScale",
      "typeScale",
    ]);
    expect(designTokens.color.primary).toBe("#5c59f3");
  });

  it("exports the marmot avatar from the shared entry", () => {
    expect(read("shared/src/index.ts")).toMatch(/export \{ marmot \} from/);
    expect(read("shared/src/index.ts")).toMatch(/export \{ designTokens \} from/);
  });
});
