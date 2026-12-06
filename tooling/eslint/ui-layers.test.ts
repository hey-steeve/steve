import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { afterAll, beforeAll, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const ruleId = "steve/ui-layers";
const screen = "app/src/app/x/page.tsx";
const layout = "app/src/app/layout.tsx";
const legacyBaselineCount = 1;
const { uiLayersLegacy }: { uiLayersLegacy: { file: string; layer: string }[] } =
  await import(new URL("./ui-layers-legacy.js", import.meta.url).href);

let tempRoot: string;
let config: string;
let eslint: ESLint;
let repoLint: ESLint;

beforeAll(() => {
  tempRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "ui-layers-"));
  fs.writeFileSync(path.join(tempRoot, "pnpm-workspace.yaml"), "packages: []\n");
  config = path.join(tempRoot, "eslint.config.mjs");
  fs.writeFileSync(config, `
import tseslint from ${JSON.stringify(import.meta.resolve("typescript-eslint"))};
import steve from ${JSON.stringify(new URL("./plugin.js", import.meta.url).href)};

export default [{
  files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
  languageOptions: { parser: tseslint.parser },
  plugins: { steve },
  rules: { "steve/ui-layers": "error" },
}];
`);
  eslint = new ESLint({ cwd: tempRoot, overrideConfigFile: config });
  repoLint = new ESLint({ cwd: repoRoot, overrideConfigFile: config, cache: false });
});

afterAll(() => {
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
});

async function report(file: string, code: string) {
  const results = await eslint.lintText(code, { filePath: path.join(tempRoot, file) });
  return results.flatMap(({ messages }) =>
    messages.map(({ ruleId, severity, message }) => ({ ruleId, severity, message })),
  );
}

function importStatement(source: string) {
  return `import ${JSON.stringify(source)};`;
}

function ruleError(message: string) {
  return { ruleId, severity: 2, message };
}

function routeError(layer: string) {
  return ruleError(`Route files may import UI only from ui/templates and ui/organisms. Found ui/${layer}.`);
}

const layerRules = [
  { from: "tokens", allows: ["tokens"] },
  { from: "atoms", allows: ["tokens", "atoms"] },
  { from: "molecules", allows: ["tokens", "atoms", "molecules"] },
  { from: "organisms", allows: ["tokens", "atoms", "molecules", "organisms"] },
  { from: "templates", allows: ["tokens", "atoms", "molecules", "organisms", "templates"] },
];
const layers = layerRules.map(({ from }) => from);

it.each(layerRules.flatMap(({ from, allows }) =>
  layers.map((to) => ({ from, to, allowed: allows.includes(to) })),
))("checks ui/$from importing ui/$to", async ({ from, to, allowed }) => {
  const errors = await report(`app/src/ui/${from}/component.tsx`, importStatement(`../${to}`));
  const violation = ruleError(`The ui/${from} layer cannot import the higher ui/${to} layer.`);
  expect(errors).toEqual(allowed ? [] : [violation]);
});

it.each([
  "@steve/inbox",
  "@steve/inbox/src/x",
  "@steve",
  "@steve/shared-extra",
  "../../../../features/inbox/src/x",
])("blocks the UI feature import %s", async (source) => {
  expect(await report("app/src/ui/atoms/component.tsx", importStatement(source))).toEqual([
    ruleError(`UI layers cannot import features. Found '${source}'.`),
  ]);
});

it.each([
  "@steve/shared",
  "@steve/shared/x",
  "../../i18n",
  "../../server/x",
  "../../journey/x",
  "react",
])("allows %s in a UI component", async (source) => {
  expect(await report("app/src/ui/atoms/component.tsx", importStatement(source))).toEqual([]);
});

it("ignores files directly in the UI directory", async () => {
  expect(await report("app/src/ui/index.ts", 'import "@steve/inbox"; import "./templates";')).toEqual([]);
});

it.each(["atoms", "molecules", "tokens"])("blocks a screen import of ui/%s", async (layer) => {
  expect(await report(screen, importStatement(`../../ui/${layer}`))).toEqual([routeError(layer)]);
});

it.each([
  "../../ui/templates",
  "../../ui/organisms",
  "../../ui/templates/index.ts",
  "../../i18n",
  "../../server/x",
  "../../journey/x",
  "./local",
  "@steve/shared",
  "@steve/inbox",
  "@steve/inbox/src/x",
  "../../../../features/inbox/src/x",
  "ui/atoms",
  "../../ui/atoms-extra/index.ts",
  "../../ui/atoms/../../server/x",
])("allows the screen import %s", async (source) => {
  expect(await report(screen, importStatement(source))).toEqual([]);
});

const deepAtom = "../../ui/atoms/button";

it.each([
  { form: "a deep import", code: importStatement(deepAtom) },
  { form: "a dynamic import", code: `void import("${deepAtom}");` },
  { form: "a template literal import", code: "void import(`../../ui/\\u0061toms/button`);" },
  { form: "a require call", code: `require("${deepAtom}");` },
  { form: "a template literal require", code: `require(\`${deepAtom}\`);` },
  { form: "a named re-export", code: `export { Button } from "${deepAtom}";` },
  { form: "an export-all declaration", code: `export * from "${deepAtom}";` },
  { form: "an import type declaration", code: `import type { Button } from "${deepAtom}";` },
  { form: "an import() type query", code: `export type Button = import("${deepAtom}").Button;` },
])("blocks $form of an atom in a screen", async ({ code }) => {
  expect(await report(screen, code)).toEqual([routeError("atoms")]);
});

it("ignores nonliteral specifiers and other calls", async () => {
  const code = [
    `const source = "${deepAtom}";`,
    "void import(source);",
    'void import(`../../ui/${"atoms"}/button`);',
    "require(source);",
    "require();",
    `loader.require("${deepAtom}");`,
    `resolve("${deepAtom}");`,
    "export { source };",
  ].join("\n");
  expect(await report(screen, code)).toEqual([]);
});

it("reports every forbidden import in a screen test", async () => {
  const code = 'import "../../ui/atoms"; export * from "../../ui/tokens";';
  expect(await report("app/src/app/x/page.test.ts", code)).toEqual([
    routeError("atoms"),
    routeError("tokens"),
  ]);
});

it("allows server data imports in a route handler", async () => {
  const code = 'import "../../../server/x"; import "../../../journey/x"; import "@steve/inbox";';
  expect(await report("app/src/app/api/x/route.ts", code)).toEqual([]);
});

it("normalizes parent segments before classifying a relative import", async () => {
  const code = importStatement("../../../ui/../ui/atoms/x");
  expect(await report("app/src/app/x/[id]/page.tsx", code)).toEqual([routeError("atoms")]);
});

it.each(layers)("allows the dev gallery to import ui/%s", async (layer) => {
  const code = importStatement(`../../ui/${layer}`);
  expect(await report("app/src/app/ui/page.tsx", code)).toEqual([]);
});

it("restricts the gallery exception to its directory", async () => {
  expect(await report("app/src/app/ui-preview/page.tsx", importStatement("../../ui/atoms"))).toEqual([
    routeError("atoms"),
  ]);
});

it("applies the legacy exception only to its file and layer", async () => {
  const tokens = importStatement("../ui/tokens");
  const layoutErrors = uiLayersLegacy.length ? [] : [routeError("tokens")];
  expect(await report(layout, tokens)).toEqual(layoutErrors);
  expect(await report("app/src/app/other.tsx", tokens)).toEqual([routeError("tokens")]);
  expect(await report(layout, importStatement("../ui/atoms"))).toEqual([routeError("atoms")]);
});

it("keeps only unique legacy entries that still need the exception", async () => {
  expect(uiLayersLegacy.length).toBeLessThanOrEqual(legacyBaselineCount);
  const keys = uiLayersLegacy.map(({ file, layer }) => `${file} -> ${layer}`);
  expect(new Set(keys).size).toBe(keys.length);

  for (const { file, layer } of uiLayersLegacy) {
    expect(file).not.toMatch(/[\\*?[\]{}]/);
    expect({ file, layer }).toEqual({ file: layout, layer: "tokens" });
    const absolute = path.join(repoRoot, file);
    expect(fs.lstatSync(absolute, { throwIfNoEntry: false })?.isFile(),
      `The legacy file ${file} is missing. Please remove this entry.`,
    ).toBe(true);

    // Keep the relative import paths and use a filename outside the allow-list.
    const { dir, ext } = path.posix.parse(file);
    const errors = await report(path.posix.join(dir, `legacy-check${ext}`), fs.readFileSync(absolute, "utf8"));
    expect(errors, `The ${file} import of ui/${layer} is gone. Please remove this entry.`).toContainEqual(
      routeError(layer),
    );
  }
});

it("enables the rule as an error in the repo ESLint config", async () => {
  const repoEslint = new ESLint({ cwd: repoRoot });
  const resolved = await repoEslint.calculateConfigForFile(path.join(repoRoot, layout));
  expect(resolved?.rules?.[ruleId]).toEqual([2]);
});

it("finds zero errors in the real app/src files", async () => {
  const results = await repoLint.lintFiles("app/src/**");
  expect(results.length).toBeGreaterThan(0);
  const errors = results.flatMap(({ filePath, messages }) =>
    messages.filter(({ severity }) => severity === 2).map(({ message }) => ({ filePath, message })),
  );
  expect(errors).toEqual([]);
}, 30_000);
