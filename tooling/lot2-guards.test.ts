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

const isTestFile = (file: string) => /\.test\.(ts|mts)$/.test(file);

/** Logging references in a source file: a shared logger import or any `console` use. */
export function loggingViolations(source: string): string[] {
  const found: string[] = [];
  const importPattern =
    /(?:from\s+|import\s*\(\s*|require\s*\(\s*)(["'])(@steve\/shared[^"']*)\1/g;
  for (const match of source.matchAll(importPattern)) {
    const specifier = match[2] ?? "";
    if (/logger/i.test(specifier)) found.push(`import ${specifier}`);
  }
  for (const match of source.matchAll(
    /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*(["'])@steve\/shared[^"']*\2/g,
  )) {
    if (/\b(?:logger|createLogger)\b/.test(match[1] ?? ""))
      found.push("import of logger from @steve/shared");
  }
  if (/\bconsole\b/.test(source)) found.push("console");
  return found;
}

const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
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
    ...filesUnder("features/vault/src", /\.(ts|mts|mjs)$/),
    ...filesUnder("features/inbox/src", /\.(ts|mts|mjs)$/),
  ].filter((file) => !isTestFile(file));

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
      loggingViolations('import { Observation } from "@steve/shared";'),
    ).toEqual([]);
  });
});

describe("synthetic fixture emails", () => {
  const files = [
    ...filesUnder("features/inbox/src", /\.(ts|mts|mjs)$/),
    ...filesUnder("features/vault/src", /\.(ts|mts|mjs)$/),
    ...filesUnder("app/src/journey", /\.(ts|tsx|mts|mjs)$/),
  ];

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
  });
});
