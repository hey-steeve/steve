import fs from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";
import { expect, it } from "vitest";
import { legacyHardcodedCopySources } from "./hardcoded-copy-legacy.js";
import { noHardcodedUiCopy } from "./no-hardcoded-ui-copy.js";

const root = path.resolve(import.meta.dirname, "../..");
const ruleId = "steve/no-hardcoded-ui-copy";
const frontDirs = ["app/src/ui", "app/src/app"];
const frontFiles = frontDirs.map((dir) => `${dir}/**/*.{ts,tsx}`);
const lintOptions = {
  cwd: root,
  allowInlineConfig: false,
  ruleFilter: ({ ruleId: id }) => id === ruleId,
  overrideConfig: { files: ["**/*.{ts,tsx}"], languageOptions: { parserOptions: { projectService: false } } },
} satisfies ESLint.Options;
const repoEslint = new ESLint({ ...lintOptions, cache: false });
const forcedEslint = new ESLint({
  cwd: root,
  cache: false,
  allowInlineConfig: false,
  overrideConfigFile: true,
  overrideConfig: {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { steve: { rules: { "no-hardcoded-ui-copy": noHardcodedUiCopy } } },
    rules: { [ruleId]: "error" },
  },
});

const BASELINE = Object.freeze([
  "app/src/app/agenda/agenda-client.tsx",
  "app/src/app/agenda/demo-reminder-schedule.ts",
  "app/src/app/booking/booking-client.tsx",
  "app/src/app/challenges/challenges-client.tsx",
  "app/src/app/challenges/community-ui.tsx",
  "app/src/app/challenges/create-sheet.tsx",
  "app/src/app/challenges/friends-section.tsx",
  "app/src/app/chat/agent-call-bar.tsx",
  "app/src/app/chat/chat-page.tsx",
  "app/src/app/chat/directory-widget.tsx",
  "app/src/app/chat/home-community.tsx",
  "app/src/app/chat/home-customize.tsx",
  "app/src/app/chat/home-memory.tsx",
  "app/src/app/chat/home-view.tsx",
  "app/src/app/chat/thinking-trace.tsx",
  "app/src/app/directory/directory-client.tsx",
  "app/src/app/directory/page.tsx",
  "app/src/app/feature-shell.tsx",
  "app/src/app/layout.tsx",
  "app/src/app/profile/profile-client.tsx",
  "app/src/app/profile/profile-community.tsx",
  "app/src/app/reminders/reminders-client.tsx",
  "app/src/app/search-bar.tsx",
  "app/src/app/tab-bar.tsx",
  "app/src/app/tabs.ts",
]);

function legacyProblems(files: readonly string[], baseline: readonly string[], current: ReadonlyMap<string, number>) {
  const problems: string[] = [];
  const sorted = [...files].sort();
  if (files.some((file, index) => file !== sorted[index])) problems.push("Legacy paths must be sorted.");
  if (new Set(files).size !== files.length) problems.push("Legacy paths must be unique.");
  if (files.length > baseline.length) problems.push("The legacy list must only shrink.");
  for (const file of files) {
    if (!baseline.includes(file)) problems.push(`${file}: path is outside the legacy baseline`);
    const hits = current.get(file);
    if (hits === undefined) problems.push(`${file}: legacy path is missing or out of scope`);
    else if (hits === 0) problems.push(`${file}: file is clean; remove it from the legacy list`);
  }
  return problems;
}

function walkFrontSources(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory() && file !== "app/src/app/api" && entry.name !== "node_modules" && entry.name !== ".next") {
      files.push(...walkFrontSources(file));
    }
    if (entry.isFile() && /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file)) files.push(file);
  }
  return files;
}

function expectFrontSourceResults(files: string[], results: ESLint.LintResult[], legacy: readonly string[]) {
  expect(results.flatMap(({ messages }) => messages.filter(({ fatal }) => fatal))).toEqual([]);
  const current = new Map(results.map(({ filePath, messages }) => [
    path.relative(root, filePath).split(path.sep).join("/"),
    messages.filter((message) => message.ruleId === ruleId),
  ]));
  expect([...current.keys()].sort()).toEqual([...files].sort());
  const counts = new Map([...current].map(([file, hits]) => [file, hits.length]));
  expect(legacyProblems(legacy, BASELINE, counts)).toEqual([]);
  const errors = [...current].flatMap(([file, hits]) => legacy.includes(file)
    ? [] : hits.map(({ line, column, message }) => `${file}:${line}:${column} ${message}`));
  expect(errors, errors.join("\n")).toEqual([]);
}

it("requires removing a clean legacy entry", () => {
  const file = "app/src/ui/atoms/clean.ts";
  expect(legacyProblems([file], [file], new Map([[file, 0]]))).toEqual([
    `${file}: file is clean; remove it from the legacy list`,
  ]);
});

it("rejects a new legacy entry even when the list stays the same size", () => {
  const file = "app/src/app/new/page.tsx";
  expect(legacyProblems([file], ["app/src/app/old/page.tsx"], new Map([[file, 1]]))).toEqual([
    `${file}: path is outside the legacy baseline`,
  ]);
});

it("keeps only existing files with copy from the original legacy list", async () => {
  const files = frontDirs.flatMap(walkFrontSources);
  const results = await forcedEslint.lintFiles(files);
  expectFrontSourceResults(files, results, legacyHardcodedCopySources);
}, 30_000);

it("reports non-legacy copy with its source location", async () => {
  const file = "app/src/app/copy-rule-example/page.tsx";
  const results = await forcedEslint.lintText("<p>Hello</p>", { filePath: file });
  expect(() => expectFrontSourceResults([file], results, [])).toThrow(
    `${file}:1:4 Put user-facing text in app/src/i18n/catalogs and read it with t(key).`,
  );
});

it("finds no copy errors in the real UI and screen trees with the repo config", async () => {
  const results = await repoEslint.lintFiles(frontFiles);
  const errors = results.flatMap(({ filePath, messages }) => messages
    .filter((message) => message.fatal || message.ruleId === ruleId)
    .map(({ line, column, message }) => `${path.relative(root, filePath)}:${line}:${column} ${message}`));
  expect(errors).toEqual([]);
}, 30_000);
