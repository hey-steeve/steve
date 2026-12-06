import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";
import { legacyHardcodedCopySources } from "./hardcoded-copy-legacy.js";
import { allowedCopy, isAllowedCopy, isCopyText, noHardcodedUiCopy } from "./no-hardcoded-ui-copy.js";

const root = path.resolve(import.meta.dirname, "../..");
const screen = "app/src/app/copy-rule-example/page.tsx";
const source = "app/src/app/copy-rule-example/copy.ts";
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

type FailingCase = [label: string, code: string, messageId: string, count?: number, filename?: string];
type PassingCase = [label: string, code: string];

const romanCases = {
  failing: [
    ["a template child of a div", "<div>{`Hello`}</div>", "jsxText"],
    ["a title on a style element", '<style title="Page styles">{`p{color:red}`}</style>', "jsxAttribute"],
    ["siblings of a nested style element", '<main>Hello<style>{`p{color:red}`}</style><p>{"More"}</p></main>', "jsxText", 2],
    ["a Style component child", "<Style>Page styles</Style>", "jsxText"],
    ["a style member element child", '<UI.style>{"Page styles"}</UI.style>', "jsxText"],
    ["a script namespace element child", "<svg:script>Setup</svg:script>", "jsxText"],
    ["a literal interpolated into a template child", '<p>{`${"Hello"} ${n}`}</p>', "jsxText"],
    ["a conditional interpolated into a template title", '<div title={`${cond ? "Open" : "Close"}`} />', "jsxAttribute", 2],
    ["a logical expression interpolated into a template property", '({ label: `${cond && "Save"}` })', "property"],
    ["a wrapped literal in a nested template", '<p>{`${`${"Hello" as const}`}`}</p>', "jsxText"],
    ["a parenthesized const assertion", '<p>{((cond && ("Shown" as const)))}</p>', "jsxText"],
    ["a const assertion in a title", '<div title={"Close" as const} />', "jsxAttribute"],
    ["a const assertion in a property", '({ label: "Save" as const })', "property"],
    ["a satisfies expression", '<p>{("Hi" satisfies string)}</p>', "jsxText"],
    ["an as string assertion", '<p>{"Hi" as string}</p>', "jsxText"],
    ["an angle-bracket type assertion", '({ label: <string>"Hi" })', "property", 1, source],
    ["a non-null assertion", '<p>{"Hi"!}</p>', "jsxText"],
    ["an alert argument", 'alert("Saved")', "call"],
    ["a confirm argument", 'confirm("Continue?")', "call"],
    ["a prompt argument", 'prompt("Name")', "call"],
    ["a toast argument", 'toast("Saved")', "call"],
    ["a toast method argument", 'toast.success("Saved")', "call"],
    ["a template call argument", 'alert(`Saved`)', "call"],
    ["a window alert argument", 'window.alert("Saved")', "call"],
    ["a computed globalThis confirm argument", 'globalThis["confirm"]("Continue?")', "call"],
    ["a self prompt argument", 'self.prompt("Name")', "call"],
    ["an optional window alert call", 'window.alert?.("x")', "call"],
    ["an optional window member", 'window?.alert("Saved")', "call"],
    ["a parenthesized optional self member", '(self?.prompt)("Name")', "call"],
    ["a conditional call argument", 'window.confirm(cond ? "Open" : "Close")', "call", 2],
    ["a logical call argument", 'toast.success(t("notice") || "Saved")', "call"],
    ["a template call argument with an interpolation", 'globalThis.alert(`Saved ${"item"} ${count}`)', "call", 2],
    ["a wrapped call argument", 'self.alert(("Hi" satisfies string)!)', "call"],
    ["entities that decode to letters", "<p>&eacute;t&eacute;</p>", "jsxText"],
  ],
  passing: [
    ["text in a style element", "<style>p</style>"],
    ["text in a script element", "<script>setup()</script>"],
    ["a template child of a style element", "<style>{`:root{${themeCss()}}`}</style>"],
    ["a template child of a script element", "<script>{`setup()`}</script>"],
    ["a translation key interpolated into a template", '<p>{`${t("home.title")} %`}</p>'],
    ["a variable interpolated into a template", "<p>{`${count}`}</p>"],
    ["a call interpolated into a template", '<p>{`${format("Hello")}`}</p>'],
    ["a wrapped translated title", '<div title={(t("home.title") as string)!} />'],
    ["a dialog without arguments", "window.alert()"],
    ["a computed dialog name given as an identifier", 'window[alert]("Saved")'],
    ["a dialog method on another object", 'dialog.alert("Saved")'],
    ["an unrelated window method", 'window.open("about:blank")'],
    ["a console argument", 'console.log("x")'],
    ["a non-first call argument", 'prompt(title, "Default"); toast.success(title, "Details")'],
    ["a non-first window prompt argument", 'window.prompt(t("name"), "Default")'],
    ["a nonbreaking-space entity", "<p>&nbsp;</p>"],
    ["an ampersand entity", "<p>&amp;</p>"],
    ["copyright and ellipsis entities", "<p>&copy; &hellip;</p>"],
    ["a numeric ellipsis entity", "<p>&#8230;</p>"],
    ["a nonbreaking-space entity in a title", '<div title="&nbsp;" />'],
  ],
} satisfies { failing: FailingCase[]; passing: PassingCase[] };

const failing: FailingCase[] = [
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
  ...romanCases.failing,
];

function expectReportedCopy(_label: string, code: string, messageId: string, count = 1, filename = screen) {
  const found = linter.verify(code, config, { filename });
  expect(found).toEqual(Array.from({ length: count }, () => expect.objectContaining({
    ruleId, messageId, message, severity: 2,
  })));
}

it.each(failing)("reports %s", expectReportedCopy);

const passing: PassingCase[] = [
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
  ["a type property", '({ type: "button" })'],
  ["a data attribute", '<div data-testid="home" />'],
  ["a role", '<div role="status" />'],
  ["a lang attribute", '<html lang="en" />'],
  ["a live region attribute", '<div aria-live="polite" />'],
  ["other JSX attributes", '<input id="field" key="field" type="button" name="field" value="value" src="image" />'],
  ...romanCases.passing,
];

function expectAllowedCopy(_label: string, code: string) {
  expect(linter.verify(code, config, { filename: screen })).toEqual([]);
}

it.each(passing)("allows %s", expectAllowedCopy);

describe("Roman's PR 307 cases", () => {
  it.each(romanCases.failing)("reports %s", expectReportedCopy);
  it.each(romanCases.passing)("allows %s", expectAllowedCopy);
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
  cache: false,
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
}, 30000);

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
