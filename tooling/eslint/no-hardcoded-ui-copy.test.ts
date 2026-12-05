import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { expect, it } from "vitest";
import { legacyHardcodedCopySources } from "./hardcoded-copy-legacy.js";
import { allowedCopy, isAllowedCopy, isCopyText, noHardcodedUiCopy } from "./no-hardcoded-ui-copy.js";

const root = path.resolve(import.meta.dirname, "../..");
const screen = "app/src/app/copy-rule-example/page.tsx";
const chat = "app/src/app/chat/chat-page.tsx";
const ruleId = "steve/no-hardcoded-ui-copy";
const message = "Put user-facing text in app/src/i18n/catalogs and read it with t(key).";
const linter = new Linter({ cwd: root });
const config: Linter.Config = {
  files: ["**/*.{ts,tsx}"],
  languageOptions: { parser: tseslint.parser },
  plugins: { steve: { rules: { "no-hardcoded-ui-copy": noHardcodedUiCopy } } },
  rules: { [ruleId]: "error" },
};

const properties = [
  "label", "title", "description", "placeholder", "text", "message", "caption", "heading", "subtitle",
  "hint", "tooltip", "ariaLabel", "alt", "helperText", "emptyText", "errorMessage", "cta",
];

const failing: [string, string, string, number?][] = [
  ["JSX text", "<p>Hello</p>", "jsxText"],
  ["French JSX text", "<p>Mes données</p>", "jsxText"],
  ["non-Latin JSX text", "<p>你好</p>", "jsxText"],
  ["a literal JSX child", '<p>{"Hello"}</p>', "jsxText"],
  ["a template JSX child", "<p>{`Hello`}</p>", "jsxText"],
  ["cooked template quasis", '<p>{`\\u00c9 ${name} has arrived`}</p>', "jsxText", 2],
  ["a fragment child", '<>{"Hello"}</>', "jsxText"],
  ["both conditional branches", '<p>{cond ? "Yes" : "No"}</p>', "jsxText", 2],
  ["a logical AND child", '<p>{cond && "Shown"}</p>', "jsxText"],
  ["a nullish coalescing child", '<p>{cond ?? "Shown"}</p>', "jsxText"],
  ["both logical OR operands", '<p>{"Shown" || "Fallback"}</p>', "jsxText", 2],
  ["a parenthesized const assertion", '<p>{((cond && ("Shown" as const)))}</p>', "jsxText"],
  ["image alt text", '<img alt="Logo" />', "jsxAttribute"],
  ["a button aria-label", '<button aria-label="Close" />', "jsxAttribute"],
  ["an input placeholder", '<input placeholder="Search" />', "jsxAttribute"],
  ["a title attribute", '<div title="x y" />', "jsxAttribute"],
  ["a title expression", '<div title={"Close"} />', "jsxAttribute"],
  ["a template attribute", '<div title={`Close ${name}`} />', "jsxAttribute"],
  ["a conditional aria-label", '<button aria-label={send ? "Send" : "x"} />', "jsxAttribute", 2],
  ["a logical AND title", '<button title={muted && "Unmute"} />', "jsxAttribute"],
  ["a logical OR alt fallback", '<img alt={a || "Logo"} />', "jsxAttribute"],
  ["a nullish coalescing placeholder", '<input placeholder={hint ?? "Search"} />', "jsxAttribute"],
  ...[
    "aria-description", "aria-placeholder", "aria-roledescription", "aria-valuetext", "label",
    "helperText", "description", "caption", "tooltip",
  ].map((name): [string, string, string] => [`the ${name} attribute`, `<Control ${name}="Example" />`, "jsxAttribute"]),
  ...properties.map((key): [string, string, string] => [`the ${key} property`, `({ ${key}: "Save" })`, "property"]),
  ["a quoted property key", '({ "title": "Save" })', "property"],
  ["a computed string property key", '({ ["title"]: "Save" })', "property"],
  ["a template property", '({ ariaLabel: `Close` })', "property"],
  ["a conditional property", '({ heading: cond ? "Yes" : "No" })', "property", 2],
  ["a logical property", '({ text: cond && "Shown" })', "property"],
  ["an alert argument", 'alert("Saved")', "call"],
  ["a confirm argument", 'confirm("Continue?")', "call"],
  ["a prompt argument", 'prompt("Name")', "call"],
  ["a toast argument", 'toast("Saved")', "call"],
  ["a toast method argument", 'toast.success("Saved")', "call"],
];

it.each(failing)("reports %s", (_label, code, messageId, count = 1) => {
  const found = linter.verify(code, config, { filename: screen });
  expect(found).toEqual(Array.from({ length: count }, () => expect.objectContaining({
    ruleId, messageId, message, severity: 2,
  })));
});

const passing: [string, string][] = [
  ["a className", '<div className="card" />'],
  ["an href", '<a href="/agenda" />'],
  ["a translated child", '<p>{t("home.title")}</p>'],
  ["a translated attribute", '<p title={t("home.title")} />'],
  ["a translated aria-label", '<button aria-label={t("x")} />'],
  ["a conditional title with translated branches", '<button title={muted ? t("a") : t("b")} />'],
  ["a conditional aria-label with numeric branches", '<button aria-label={cond ? 1 : 2} />'],
  ["a boolean aria-label", "<button disabled aria-label />"],
  ["an empty attribute expression", "<button aria-label={/* comment */} />"],
  ["a translated property", '({ title: t("home.title") })'],
  ["a translated toast", 'toast(t("home.title"))'],
  ["a variable child", "<p>{count}</p>"],
  ["digits", "<p>12</p>"],
  ["a middle dot", "<span>·</span>"],
  ["an em dash", "<span>—</span>"],
  ["a slash child", '<p>{"/"}</p>'],
  ["a percent attribute", '<div title="%" />'],
  ["emoji and symbols", "<p>✨ €</p>"],
  ["a cooked symbol template", '<p>{`\\u0025`}</p>'],
  ["a translation key interpolated into a template", '<p>{`${t("home.title")} %`}</p>'],
  ["a literal in a conditional test", '<p>{cond === "open" ? 1 : 0}</p>'],
  ["an AND expression with a literal guard", '<p>{"enabled" && count}</p>'],
  ["a literal elsewhere in an expression", '<p>{format("Hello")}</p>'],
  ["copy held in a variable", 'const heading = "Hello"; <p>{heading}</p>'],
  ["a key property", '({ key: "abc" })'],
  ["a computed identifier property key", '({ [title]: "Save" })'],
  ["a string used as an object key", '({ "title": value })'],
  ["an import source", 'import x from "./x"'],
  ["an export source", 'export { x } from "./x"'],
  ["a directive", '"use client";'],
  ["a typeof comparison", 'typeof x === "string"'],
  ["a literal type", 'type A = "open" | "closed"'],
  ["an enum literal", 'enum A { title = "open" }'],
  ["a console argument", 'console.log("x")'],
  ["a non-first call argument", 'prompt(title, "Default"); toast.success(title, "Details")'],
  ["a template call argument", 'alert(`Saved`)'],
  ["a type property", '({ type: "button" })'],
  ["a data attribute", '<div data-testid="home" />'],
  ["a role", '<div role="status" />'],
  ["a lang attribute", '<html lang="en" />'],
  ["a live region attribute", '<div aria-live="polite" />'],
  ["other JSX attributes", '<input id="field" key="field" type="button" name="field" value="value" src="image" />'],
];

it.each(passing)("allows %s", (_label, code) => {
  expect(linter.verify(code, config, { filename: screen })).toEqual([]);
});

it("classifies text by Unicode letters", () => {
  expect(isCopyText("  É ")).toBe(true);
  expect(isCopyText("  12 · — / % ✨ ")).toBe(false);
  expect(isCopyText(null)).toBe(false);
});

it("allows the exact English emergency label in chat", () => {
  expect(allowedCopy).toEqual([{ path: chat, text: "Call" }]);
  expect(isAllowedCopy(chat, "\n  Call ")).toBe(true);
  expect(linter.verify("<a><PhoneIcon />\n  Call {number}</a>", config, {
    filename: path.join(root, chat),
  })).toEqual([]);
});

it.each([
  ["different JSX text in chat", "<a>Call now {number}</a>", chat, "jsxText"],
  ["the label in another file", "<a>Call {number}</a>", screen, "jsxText"],
  ["a path with the same suffix", "<a>Call {number}</a>", `preview/${chat}`, "jsxText"],
  ["the label in a JSX expression", '<a>{"Call"} {number}</a>', chat, "jsxText"],
  ["the label in an attribute", '<a title="Call" />', chat, "jsxAttribute"],
])("reports %s", (_label, code, filename, messageId) => {
  expect(linter.verify(code, config, { filename })).toEqual([
    expect.objectContaining({ ruleId, messageId, severity: 2 }),
  ]);
});

const safetyFiles = [
  "app/src/app/api/chat/emergency-templates.ts",
  "app/src/app/api/chat/system-prompt.ts",
  "app/src/app/api/chat/prompt-base.ts",
];
const eslint = new ESLint({
  cwd: root,
  ruleFilter: ({ ruleId: id }) => id === ruleId,
  overrideConfig: { files: ["**/*.{ts,tsx}"], languageOptions: { parserOptions: { projectService: false } } },
});
const scoped: [string, string, boolean][] = [
  ["a new UI .tsx file", "app/src/ui/atoms/copy-rule-example.tsx", true],
  ["a new UI .ts file", "app/src/ui/atoms/copy-rule-example.ts", true],
  ["a new screen .tsx file", screen, true],
  ["a new screen .ts file", "app/src/app/copy-rule-example/copy.ts", true],
  ["the English catalog", "app/src/i18n/catalogs/en.ts", false],
  ["the French catalog", "app/src/i18n/catalogs/fr.ts", false],
  ["a screen test", "app/src/app/copy-rule-example/page.test.tsx", false],
  ["a UI test", "app/src/ui/atoms/copy-rule-example.test.ts", false],
  ["an API route outside safety copy", "app/src/app/api/healthz/route.ts", false],
  ...safetyFiles.map((file): [string, string, boolean] => [path.basename(file), file, false]),
  ...legacyHardcodedCopySources.slice(0, 1).map((file): [string, string, boolean] => ["a legacy file", file, false]),
];

it.each(scoped)("uses the repo config for %s", async (_label, filePath, enforced) => {
  const [result] = await eslint.lintText('export const content = { title: "Welcome" };', { filePath });
  expect(result?.messages).toEqual(enforced
    ? [expect.objectContaining({ ruleId, messageId: "property", severity: 2 })]
    : []);
});

it("explicitly excludes catalogs and each safety file in the repo config", async () => {
  const configUrl = pathToFileURL(path.join(root, "eslint.config.js")).href;
  const { default: repoConfig }: { default: Linter.Config[] } = await import(configUrl);
  const copyBlocks = repoConfig.filter(({ rules }) => rules?.[ruleId] === "error");
  expect(copyBlocks).toHaveLength(1);
  expect(copyBlocks[0]?.ignores).toEqual(expect.arrayContaining([
    "app/src/i18n/**", "app/src/app/api/**", "**/*.test.{ts,tsx}", ...safetyFiles,
  ]));
  expect(legacyHardcodedCopySources.filter((file) =>
    safetyFiles.includes(file) || file.startsWith("app/src/i18n/"))).toEqual([]);
});
