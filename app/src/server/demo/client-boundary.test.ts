import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const appSrc = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const forbidden = ["server/view-models", "server/demo", "server/persistence", "server/mail-intake", "journey/"];

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

const literal = (node: ts.Node | undefined): string | undefined =>
  node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;

const isUseClient = (file: ts.SourceFile): boolean => {
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return false;
    if (statement.expression.text === "use client") return true;
  }
  return false;
};

/** Forbidden import specifiers of a "use client" module. Other modules give an empty list. */
export function clientViolations(text: string): string[] {
  const file = ts.createSourceFile("x.tsx", text, ts.ScriptTarget.Latest, true);
  if (!isUseClient(file)) return [];
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
      found.push(literal(node.moduleSpecifier) ?? "");
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      found.push(literal(node.arguments[0]) ?? "");
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      found.push(literal(node.moduleReference.expression) ?? "");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found.filter((spec) => forbidden.some((part) => spec.includes(part)));
}

describe("client boundary", () => {
  it("scans real client modules", () => {
    const clients = sourceFiles(appSrc).filter((path) => isUseClient(ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true)));
    expect(clients.length).toBeGreaterThan(0);
  });

  it("no client module imports server demo, persistence or journey", () => {
    const offenders = sourceFiles(appSrc).filter((path) => clientViolations(readFileSync(path, "utf8")).length > 0);
    expect(offenders).toEqual([]);
  });

  it.each([
    ['"use client";\nimport { x } from "../server/demo/demo-runtime.ts";', ["../server/demo/demo-runtime.ts"]],
    ["'use client'\nimport x from '../../server/persistence/atomic-json';", ["../../server/persistence/atomic-json"]],
    ['"use client";\nimport { m } from "../server/mail-intake/scripted-mail-intake.ts";', ["../server/mail-intake/scripted-mail-intake.ts"]],
    ['"use client";\nimport { y } from "../journey/runtime.ts";', ["../journey/runtime.ts"]],
    ['"use client";\nexport * from "../journey/follow-up.ts";', ["../journey/follow-up.ts"]],
    ['"use client";\nconst m = await import("../server/demo/demo-seeds.ts");', ["../server/demo/demo-seeds.ts"]],
    ['"use client";\nconst m = require("../server/persistence/x");', ["../server/persistence/x"]],
    ['"use client";\nimport { x } from "../server/view-models/provenance";', ["../server/view-models/provenance"]],
    ['"use client";\nexport { y } from "../../server/view-models";', ["../../server/view-models"]],
    ['"use client";\nconst m = await import("../server/view-models/items");', ["../server/view-models/items"]],
    ['"use client";\nconst m = require("../server/view-models/testing");', ["../server/view-models/testing"]],
    ['// header\n"use client";\nimport { x } from "../server/demo/a.ts";', ["../server/demo/a.ts"]],
  ])("flags a synthetic violation %#", (text, expected) => {
    expect(clientViolations(text)).toEqual(expected);
  });

  it.each([
    'import { x } from "../server/demo/a.ts";',
    '"use client";\nimport { x } from "../voice/live-call.ts";',
    '"use client";\nimport { x } from "react";',
  ])("ignores %#", (text) => {
    expect(clientViolations(text)).toEqual([]);
  });
});
