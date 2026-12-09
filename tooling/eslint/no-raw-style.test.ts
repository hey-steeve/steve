import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { expect, it } from "vitest";
import { noRawStyle } from "./no-raw-style.js";

const root = path.resolve(import.meta.dirname, "../..");
const screen = "app/src/app/example.tsx";
const ui = "app/src/ui/atoms/example.tsx";
const ruleId = "steve/no-raw-style";
const linter = new Linter({ cwd: root });
const config: Linter.Config = {
  files: ["**/*.{ts,tsx}"],
  languageOptions: { parser: tseslint.parser },
  plugins: { steve: { rules: { "no-raw-style": noRawStyle } } },
  rules: { [ruleId]: "error" },
};

const failing: [string, string, string, string?][] = [
  ["three-digit hex", 'const c = "#fff"', "rawColor"],
  ["four-digit hex", 'const c = "#FfF0"', "rawColor"],
  ["six-digit hex", 'const c = "#5c59f3"', "rawColor"],
  ["eight-digit hex", 'const c = "#5c59f380"', "rawColor"],
  ["rgb", 'const c = "rgb(0 0 0)"', "rawColor"],
  ["rgba", 'const c = "rgba(0,0,0,.2)"', "rawColor"],
  ["hsl", 'const c = "hsl(10 20% 30%)"', "rawColor"],
  ["hsla", 'const c = "hsla(10,20%,30%,.5)"', "rawColor"],
  ["hwb", 'const c = "HWB(10 20% 30%)"', "rawColor"],
  ["lab", 'const c = "lab(42 10 5)"', "rawColor"],
  ["lch", 'const c = "lch(42 10 5)"', "rawColor"],
  ["oklab", 'const c = "oklab(.5 .1 .1)"', "rawColor"],
  ["oklch", 'const c = "oklch(.5 .1 90)"', "rawColor"],
  ["color", 'const c = "color(display-p3 1 0 0)"', "rawColor"],
  ["linear gradient", 'const c = "linear-gradient(red, blue)"', "rawGradient"],
  ["radial gradient", 'const c = "RADIAL-GRADIENT(red, blue)"', "rawGradient"],
  ["conic gradient", 'const c = "conic-gradient(red, blue)"', "rawGradient"],
  ["repeating gradient", 'const c = "repeating-conic-gradient(red, blue)"', "rawGradient"],
  ["numeric radius", "const s = { borderRadius: 12 }", "rawSize"],
  ["pixel radius", 'const s = { borderRadius: "12px" }', "rawSize"],
  ["zero with a unit", 'const s = { borderRadius: "0px" }', "rawSize"],
  ["kebab-case corner", 'const s = { "border-top-left-radius": "4px" }', "rawSize"],
  ["logical corner", 'const s = { borderEndStartRadius: "2rem" }', "rawSize"],
  ["box shadow", 'const s = { boxShadow: "0 1px 2px rgba(0,0,0,.1)" }', "rawSize"],
  ["text shadow", "const s = { 'text-shadow': `0 -.5em ${blur}` }", "rawSize"],
  ["drop shadow", 'const s = { dropShadow: "1pt 2pt" }', "rawSize"],
  ["font size with units", 'const s = { fontSize: "14px" }', "rawSize"],
  ["numeric font size", "const s = { fontSize: 14 }", "rawSize"],
  ["signed numeric size", "const s = { 'font-size': -14 }", "rawSize"],
  ["template hex", "const c = `${prefix}#fff`", "rawColor"],
  ["cooked template hex", "const c = `\\x23fff`", "rawColor"],
  ["radius fallback", 'const s = { borderRadius: "var(--x, 12px)" }', "rawSize"],
  ["font style text", 'const s = "font: 600 12px/1.5 sans-serif"', "rawSize"],
  ["radius style template", "const s = `border-radius: ${x} 12px`", "rawSize"],
  ["JSX color attribute", '<circle fill="#aabbcc" />', "rawColor"],
  ["screen style object", '<div style={{ color: "red" }} />', "screenStyle"],
  ["screen style reference", "<div style={someVar} />", "screenStyle"],
  ["UI regular inline property", "<div style={{ top: 1 }} />", "uiStyle", ui],
  ["UI spread in style", '<div style={{ "--x": value, ...styles }} />', "uiStyle", ui],
  ["UI raw color in a custom property", '<div style={{ "--x": "#fff" }} />', "rawColor", ui],
];

it.each(failing)("reports %s", (_label, code, messageId, filename = screen) => {
  const found = linter.verify(code, config, { filename });
  expect(found).toContainEqual(expect.objectContaining({ ruleId, messageId, severity: 2 }));
});

const passing: [string, string, string?][] = [
  ["token radius", 'const s = { borderRadius: "var(--radius-md)" }'],
  ["zero radius", "const s = { borderRadius: 0 }"],
  ["unitless zero string", 'const s = { borderRadius: "0" }'],
  ["no shadow", 'const s = { boxShadow: "none" }'],
  ["token font size", 'const s = { fontSize: "var(--type-scale-size-caption)" }'],
  ["unit in a variable name", 'const s = { borderRadius: "var(--radius-12px)" }'],
  ["spacing units", 'const s = { padding: "12px" }'],
  ["section anchor", 'const c = "#section"'],
  ["five-digit anchor", 'const c = "#12345"'],
  ["hex prefix in an anchor", 'const c = "#abc123x"'],
  ["color function with a word prefix", 'const c = "myrgb(0 0 0)"'],
  ["UI custom property", '<div style={{ "--x": value }} />', ui],
];

it.each(passing)("allows %s", (_label, code, filename = screen) => {
  expect(linter.verify(code, config, { filename })).toEqual([]);
});

const eslint = new ESLint({ cwd: root, cache: false });
const scoped: [string, string, boolean][] = [
  ["UI source", "app/src/ui/atoms/index.ts", true],
  ["screen source", "app/src/app/reminders/page.tsx", true],
  ["API route", "app/src/app/api/healthz/route.ts", false],
  ["token source", "app/src/ui/tokens/css-variables.ts", false],
  ["screen test", "app/src/app/page.test.ts", false],
  ["other app source", "app/src/dev-origins.ts", false],
];

it.each(scoped)("uses the repo config for %s", async (_label, filePath, enforced) => {
  const [result] = await eslint.lintText('export const color = "#fff";', { filePath });
  expect(result?.messages).toEqual(enforced
    ? [expect.objectContaining({ ruleId, messageId: "rawColor", severity: 2 })]
    : []);
}, 30000);

it("excludes only the base globs and the legacy sources in the repo config", async () => {
  const configUrl = pathToFileURL(path.join(root, "eslint.config.js")).href;
  const { default: repoConfig }: { default: Linter.Config[] } = await import(configUrl);
  const blocks = repoConfig.filter(({ rules }) => rules?.[ruleId] === "error");
  expect(blocks).toHaveLength(1);
  expect(blocks[0]?.ignores).toEqual([
    "app/src/app/api/**", "app/src/ui/tokens/**", "**/*.test.{ts,tsx}",
  ]);
});
