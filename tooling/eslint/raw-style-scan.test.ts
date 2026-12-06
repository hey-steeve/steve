import fs from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { expect, it } from "vitest";
import { isSizeProperty, rawStyleValueHits } from "./no-raw-style.js";
import type { RawStyleValue } from "./no-raw-style.js";
import { legacyRawStyleCss, legacyRawStyleSources } from "./raw-style-legacy.js";

const root = path.resolve(import.meta.dirname, "../..");
const routeDir = "app/src/app/";
const apiDir = `${routeDir}api/`;
const uiDir = "app/src/ui/";
const tokenDir = `${uiDir}tokens/`;
const ruleId = "steve/no-raw-style";

const cssString = String.raw`"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'`;
const commentOrUrl = new RegExp(
  String.raw`(/\*[\s\S]*?\*/|(?<![\w-])url\((?:${cssString}|\\[\s\S]|[^)"'\\])*\))|${cssString}`,
  "gi",
);
const declaration = new RegExp(
  String.raw`(?:^|[;{}])\s*([-\w\u0080-\uFFFF]+)\s*:\s*((?:${cssString}|[^;{}"'])*)(?=[;}]|$)`,
  "g",
);

function scanCss(css: string) {
  // Skip comments and URLs. Asset URLs can contain CSS syntax as data.
  const text = css.replace(commentOrUrl, (token, ignored) => ignored ? " " : token);
  const hits: { property: string; kind: RawStyleValue }[] = [];
  for (const [, property = "", value = ""] of text.matchAll(declaration)) {
    const checkLength = property.startsWith("--") || isSizeProperty(property) || /^font$/i.test(property);
    for (const kind of rawStyleValueHits(value, { checkLength, allowZeroLength: true })) {
      hits.push({ property, kind });
    }
  }
  return hits;
}

const cssLabels = {
  rawColor: "raw color",
  rawGradient: "raw gradient",
  rawSize: "raw size",
};

function cssProblems(file: string, hits: ReturnType<typeof scanCss>, legacy: readonly string[]) {
  if (legacy.includes(file) || file.startsWith(tokenDir)) return [];
  const problems = hits.map(({ property, kind }) => `${file}: ${cssLabels[kind]} in ${property}`);
  if (file.startsWith(routeDir)) problems.unshift(`${file}: new route CSS file; use app/src/ui and tokens`);
  return problems;
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory() && entry.name !== "node_modules" && entry.name !== ".next") {
      files.push(...walk(relative));
    }
    if (entry.isFile()) files.push(relative);
  }
  return files;
}

const BASELINE = Object.freeze({
  sources: Object.freeze([
    "app/src/app/challenges/community-ui.tsx",
    "app/src/app/chat/home-community.tsx",
    "app/src/app/chat/home-view.tsx",
    "app/src/app/tab-bar.tsx",
  ]),
  css: Object.freeze([
    "app/src/app/agenda/agenda.css",
    "app/src/app/booking/booking.css",
    "app/src/app/challenges/challenges.css",
    "app/src/app/challenges/community-ui.css",
    "app/src/app/chat/chat.css",
    "app/src/app/chat/directory-widget.css",
    "app/src/app/chat/home-community.css",
    "app/src/app/chat/home-customize.css",
    "app/src/app/chat/home-memory.css",
    "app/src/app/chat/home-view.css",
    "app/src/app/chat/thinking-trace.css",
    "app/src/app/directory/directory.css",
    "app/src/app/feature-shell.css",
    "app/src/app/globals.css",
    "app/src/app/profile/profile-community.css",
    "app/src/app/profile/profile.css",
    "app/src/app/reminders/reminders.css",
    "app/src/app/search-bar.css",
    "app/src/app/tab-bar.css",
  ]),
});

function legacyProblems(
  files: readonly string[],
  baseline: readonly string[],
  current: ReadonlyMap<string, readonly unknown[]>,
) {
  const problems: string[] = [];
  const sorted = [...files].sort();
  if (files.some((file, index) => file !== sorted[index])) problems.push("Legacy paths must be sorted.");
  if (new Set(files).size !== files.length) problems.push("Legacy paths must be unique.");
  if (files.length > baseline.length) problems.push("The legacy list must only shrink.");
  for (const file of files) {
    if (!baseline.includes(file)) problems.push(`${file}: path is outside the legacy baseline`);
    const hits = current.get(file);
    if (hits === undefined) problems.push(`${file}: legacy path is missing or out of scope`);
    else if (hits.length === 0) problems.push(`${file}: file is clean; remove it from the legacy list`);
  }
  return problems;
}

function legacyCssProblems(
  files: readonly string[],
  baseline: readonly string[],
  scanned: ReadonlyMap<string, ReturnType<typeof scanCss>>,
) {
  const current = new Map([...scanned].map(([file, hits]) => [file, cssProblems(file, hits, [])]));
  return legacyProblems(files, baseline, current);
}

const failing: [string, string, RawStyleValue][] = [
  ["hex", ".x { color: #fff; }", "rawColor"],
  ["uppercase hex", ".x { color: #ABCDEF; }", "rawColor"],
  ["rgba", ".x { color: rgba(0,0,0,.2); }", "rawColor"],
  ["hsl", ".x { color: hsl(10 20% 30%); }", "rawColor"],
  ["gradient", ".x { background: repeating-radial-gradient(red, blue); }", "rawGradient"],
  ["radius", ".x { border-radius: 12px; }", "rawSize"],
  ["logical radius", ".x { border-start-end-radius: 2rem; }", "rawSize"],
  ["box shadow", ".x { box-shadow: 0 1px 2px #000; }", "rawSize"],
  ["text shadow", ".x { text-shadow: 0 1em var(--color-shadow); }", "rawSize"],
  ["font size", ".x { font-size: 14px; }", "rawSize"],
  ["font shorthand", ".x { font: 600 12pt / 1.5 sans-serif; }", "rawSize"],
  ["variable fallback", ".x { border-radius: var(--x, 12px); }", "rawSize"],
  ["multiline declaration", ".x {\n  display: block;\n  font-size:\n    14PX\n}", "rawSize"],
  ["length in a custom property", ".x { --x: 12px; border-radius: var(--x); }", "rawSize"],
  ["color in a custom property", ".x { --x: #000; color: var(--x); }", "rawColor"],
  ["raw value after a URL", '.x { background: url("data:image/svg+xml;foo") #fff; }', "rawColor"],
];

it.each(failing)("finds %s in CSS", (_label, css, kind) => {
  expect(scanCss(css)).toContainEqual(expect.objectContaining({ kind }));
});

it.each([
  ["token", ".x { border-radius: var(--radius-md); }"],
  ["zero", ".x { border-radius: 0; font-size: 0px; }"],
  ["none", ".x { box-shadow: none; }"],
  ["comment", ".x { /* color: #fff; border-radius: 12px; */ color: var(--color-page) }"],
  ["URL data", '.x { background: url("data:image/svg+xml;#fff rgb(0 0 0)"); }'],
  ["selector", "#fff:hover { color: var(--color-page); }"],
  ["spacing", ".x { padding: 12px; }"],
])("allows %s in CSS", (_label, css) => {
  expect(scanCss(css)).toEqual([]);
});

it("rejects new route CSS even when it uses tokens", () => {
  const file = `${routeDir}example/example.css`;
  expect(cssProblems(file, scanCss(".x { color: var(--color-page); }"), [])).toEqual([
    `${file}: new route CSS file; use app/src/ui and tokens`,
  ]);
});

it("checks raw CSS in UI and permits it in the token layer", () => {
  const hits = scanCss(".x { color: #fff; }");
  const file = `${uiDir}atoms/example.css`;
  expect(cssProblems(file, hits, [])).toEqual([`${file}: raw color in color`]);
  expect(cssProblems(`${tokenDir}example.css`, hits, [])).toEqual([]);
});

it("keeps a token-only route CSS file on the legacy list", () => {
  const file = `${routeDir}clean.css`;
  const hits = scanCss(".x { color: var(--color-page); }");
  expect(legacyCssProblems([file], [file], new Map([[file, hits]]))).toEqual([]);
  expect(cssProblems(file, hits, [file])).toEqual([]);
});

it("requires removing a clean legacy CSS entry outside the route directory", () => {
  const file = `${uiDir}atoms/clean.css`;
  const hits = scanCss(".x { color: var(--color-page); }");
  expect(legacyCssProblems([file], [file], new Map([[file, hits]]))).toEqual([
    `${file}: file is clean; remove it from the legacy list`,
  ]);
});

it("rejects a replacement legacy CSS entry even when the list stays the same size", () => {
  const file = `${routeDir}new.css`;
  const hits = scanCss(".x { color: #fff; }");
  expect(legacyCssProblems([file], [`${routeDir}old.css`], new Map([[file, hits]]))).toEqual([
    `${file}: path is outside the legacy baseline`,
  ]);
});

it("checks app CSS and its legacy list", () => {
  const files = walk("app/src").filter((file) => !file.startsWith(apiDir) && file.endsWith(".css"));
  const scanned = new Map(files.map((file) => [file, scanCss(fs.readFileSync(path.join(root, file), "utf8"))]));
  expect(legacyCssProblems(legacyRawStyleCss, BASELINE.css, scanned)).toEqual([]);
  expect([...scanned].flatMap(([file, hits]) => cssProblems(file, hits, legacyRawStyleCss))).toEqual([]);
}, 30_000);

const eslint = new ESLint({
  cwd: root,
  cache: false,
  allowInlineConfig: false,
  ruleFilter: ({ ruleId: id }) => id === ruleId,
  overrideConfig: {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parserOptions: { projectService: false } },
    rules: { [ruleId]: "error" },
  },
});

it("checks front source files and their legacy list", async () => {
  const files = walk("app/src").filter((file) =>
    (file.startsWith(routeDir) || file.startsWith(uiDir)) && !file.startsWith(apiDir) && !file.startsWith(tokenDir) &&
    /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
  const results = await eslint.lintFiles(files);
  expect(results.flatMap(({ messages }) => messages.filter(({ fatal }) => fatal))).toEqual([]);
  const current = new Map(results.map(({ filePath, messages }) => [
    path.relative(root, filePath).split(path.sep).join("/"),
    messages.filter((message) => message.ruleId === ruleId),
  ]));
  expect([...current.keys()].sort()).toEqual(files.sort());
  expect(legacyProblems(legacyRawStyleSources, BASELINE.sources, current)).toEqual([]);
  expect([...current].flatMap(([file, hits]) => legacyRawStyleSources.includes(file)
    ? [] : hits.map(({ line, column, message }) => `${file}:${line}:${column} ${message}`))).toEqual([]);
}, 30_000);
