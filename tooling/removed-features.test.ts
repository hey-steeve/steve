import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const self = fileURLToPath(import.meta.url);
const skipped = new Set(["node_modules", ".next"]);
const sourceExt = new Set([".ts", ".tsx", ".js", ".mjs"]);

function mentions(file: string, needles: readonly string[]): boolean {
  const text = fs.readFileSync(file, "utf8");
  return needles.some((needle) => text.includes(needle));
}

function featureDirs(): string[] {
  return fs
    .readdirSync(path.join(root, "features"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, "features", entry.name));
}

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (skipped.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return sourceExt.has(path.extname(entry.name)) ? [full] : [];
  });
}

describe.each(["vault", "inbox"])("removed feature %s", (name) => {
  const packageName = ["@steve", name].join("/");
  const forbidden = [packageName, ["features", name].join("/")];
  const featureDir = path.join(root, "features", name);

  it("keeps only the README", () => {
    expect(fs.existsSync(path.join(featureDir, "README.md"))).toBe(true);
    expect(fs.existsSync(path.join(featureDir, "package.json"))).toBe(false);
    expect(fs.existsSync(path.join(featureDir, "tsconfig.json"))).toBe(false);
    expect(fs.existsSync(path.join(featureDir, "src"))).toBe(false);
    const entries = fs.readdirSync(featureDir).filter((entry) => entry !== "node_modules");
    expect(entries.every((entry) => entry.endsWith(".md"))).toBe(true);
  });

  it("leaves no reference in manifests, config, Dockerfile or lockfile", () => {
    const files = [
      "package.json",
      "shared/package.json",
      "app/package.json",
      ...featureDirs().map((dir) => path.join(dir, "package.json")),
      "app/next.config.ts",
      "Dockerfile",
      "pnpm-lock.yaml",
    ]
      .map((file) => path.resolve(root, file))
      .filter((file) => fs.existsSync(file));
    expect(files.length).toBeGreaterThan(5);
    expect(files.filter((file) => mentions(file, forbidden))).toEqual([]);
  });

  it("leaves no import in source files", () => {
    const dirs = [
      path.join(root, "app/src"),
      path.join(root, "shared/src"),
      ...featureDirs().map((dir) => path.join(dir, "src")),
      path.join(root, "tooling"),
    ];
    const files = dirs.flatMap(sourceFiles).filter((file) => file !== self);
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((file) => mentions(file, [packageName]))).toEqual([]);
  });
});
