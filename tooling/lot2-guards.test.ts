import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function filesUnder(dir: string, pattern: RegExp): string[] {
  return readdirSync(path.join(root, dir), {
    withFileTypes: true,
    recursive: true,
  })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.includes("node_modules"));
}

const sourcePattern = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const isTestFile = (file: string) =>
  /\.test\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(file);

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** True when an import specifier resolves to the shared logger. */
function isLoggerSpecifier(specifier: string): boolean {
  if (/^@steve\/shared/.test(specifier)) return /logger/i.test(specifier);
  if (specifier.includes("shared/src/logger")) return true;
  return /^\./.test(specifier) && /logger(?:\.[cm]?[jt]sx?)?$/.test(specifier);
}

/** Logging references in a source file: a shared logger import, `console`, or a direct stdout/stderr write. */
export function loggingViolations(source: string): string[] {
  const found: string[] = [];
  const importPattern =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\brequire\s*\(\s*)(["'])([^"'\n]+)\1/g;
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[2] ?? "";
    if (isLoggerSpecifier(specifier)) found.push(`import ${specifier}`);
  }
  for (const match of source.matchAll(
    /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*(["'])@steve\/shared[^"']*\2/g,
  )) {
    if (/\b(?:logger|createLogger)\b/.test(match[1] ?? ""))
      found.push("import of logger from @steve/shared");
  }
  const code = stripComments(source);
  if (/\bconsole\b/.test(code)) found.push("console");
  if (/\bprocess\s*\.\s*std(?:out|err)\s*\.\s*write\b/.test(code))
    found.push("process.stdout/stderr write");
  return found;
}

const emailPattern =
  /(?<!:\/\/)(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])/g;
const reservedSuffixes = [
  ".test",
  ".example",
  ".invalid",
  ".localhost",
  ".local",
];
const reservedRoots = ["example.com", "example.org", "example.net"];

/** True when a domain is reserved for tests and documentation. */
export function isReservedDomain(domain: string): boolean {
  const lower = domain.toLowerCase();
  return (
    reservedSuffixes.some((suffix) => lower.endsWith(suffix)) ||
    reservedRoots.some((base) => lower === base || lower.endsWith(`.${base}`))
  );
}

/** Email-like literals whose domain is not reserved. */
export function nonSyntheticEmails(source: string): string[] {
  return [...source.matchAll(emailPattern)]
    .map((match) => match[0])
    .filter(
      (address) =>
        !isReservedDomain(address.slice(address.lastIndexOf("@") + 1)),
    );
}

describe("vault and inbox do not log", () => {
  const files = [
    ...filesUnder("features/vault/src", sourcePattern),
    ...filesUnder("features/inbox/src", sourcePattern),
  ].filter((file) => !isTestFile(file));

  it("finds source files in each scanned directory", () => {
    for (const dir of ["features/vault/src", "features/inbox/src"]) {
      expect(
        files.some((file) => file.startsWith(path.join(root, dir))),
        dir,
      ).toBe(true);
    }
  });

  it("finds the source files, including the PDF worker", () => {
    expect(files.some((file) => file.endsWith("pdf-text-worker.mjs"))).toBe(
      true,
    );
  });

  it("uses no shared logger and no console", () => {
    for (const file of files) {
      const violations = loggingViolations(readFileSync(file, "utf8"));
      expect(
        violations,
        `${path.relative(root, file)}: vault and inbox must not log document or message contents; return a typed error instead`,
      ).toEqual([]);
    }
  });

  it("detects a violation (mutation proof)", () => {
    expect(
      loggingViolations('import { logger } from "@steve/shared";'),
    ).not.toEqual([]);
    expect(
      loggingViolations('import { createLogger } from "@steve/shared/logger";'),
    ).not.toEqual([]);
    expect(
      loggingViolations('import { x } from "@steve/shared/logger";'),
    ).not.toEqual([]);
    expect(loggingViolations("console.log(body);")).not.toEqual([]);
    expect(
      loggingViolations('import * as x from "@steve/shared/logger";'),
    ).not.toEqual([]);
    for (const specifier of [
      "./logger",
      "../logger.ts",
      "../../lib/logger.js",
      "../../../shared/src/logger",
    ]) {
      expect(
        loggingViolations(`import { log } from "${specifier}";`),
        specifier,
      ).not.toEqual([]);
    }
    expect(
      loggingViolations('const l = await import("../logger.js");'),
    ).not.toEqual([]);
    expect(loggingViolations("process.stdout.write(body);")).not.toEqual([]);
    expect(loggingViolations("process.stderr.write(body);")).not.toEqual([]);
    expect(loggingViolations("// never log to console")).toEqual([]);
    expect(loggingViolations("/* console.log(x) */ const a = 1;")).toEqual([]);
    expect(loggingViolations('import { a } from "./catalog";')).toEqual([]);
    expect(
      loggingViolations('import { Observation } from "@steve/shared";'),
    ).toEqual([]);
  });
});

describe("synthetic fixture emails", () => {
  const files = [
    ...filesUnder("features/inbox/src", sourcePattern),
    ...filesUnder("features/vault/src", sourcePattern),
    ...filesUnder("app/src/journey", sourcePattern),
  ];

  it("finds source files in each scanned directory", () => {
    for (const dir of [
      "features/inbox/src",
      "features/vault/src",
      "app/src/journey",
    ]) {
      expect(
        files.some((file) => file.startsWith(path.join(root, dir))),
        dir,
      ).toBe(true);
    }
  });

  it("uses a reserved domain for every email-like literal", () => {
    for (const file of files) {
      for (const address of nonSyntheticEmails(readFileSync(file, "utf8"))) {
        expect.fail(
          `${path.relative(root, file)}: ${address}: use a reserved test domain such as example.test`,
        );
      }
    }
  });

  it("detects a violation (mutation proof)", () => {
    expect(nonSyntheticEmails('const a = "jane.doe@gmail.com";')).toEqual([
      "jane.doe@gmail.com",
    ]);
    expect(
      nonSyntheticEmails('"a@example.test" "b@mail.example.com" "c@x.local"'),
    ).toEqual([]);
    expect(nonSyntheticEmails('"a@notexample.com"')).toEqual([
      "a@notexample.com",
    ]);
    expect(nonSyntheticEmails('import "@steve/shared"')).toEqual([]);
    expect(nonSyntheticEmails('"pdfjs-dist@6.5.438"')).toEqual([]);
    expect(nonSyntheticEmails('"user@127.0.0.1"')).toEqual([]);
    expect(nonSyntheticEmails('"jane@gmail.com"')).toEqual(["jane@gmail.com"]);
    expect(nonSyntheticEmails('"https://user@host.tld/x"')).toEqual([]);
  });
});
