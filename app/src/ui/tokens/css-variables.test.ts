import { globSync, readFileSync } from "node:fs";
import { designTokens } from "@steve/shared";
import { expect, it } from "vitest";
import { themeCss, tokenCssVariables } from ".";

const { color, radius, space, shadow, font } = designTokens;
const LEGACY_VARIABLES = {
  "--color-primary": color.primary,
  "--color-indigo-50": color.indigo50,
  "--color-lavender-100": color.lavender100,
  "--color-page": color.page,
  "--color-profile": color.profile,
  "--color-indigo-100": color.indigo100,
  "--color-indigo-700": color.indigo700,
  "--color-indigo-900": color.indigo900,
  "--color-heading": color.heading,
  "--color-foreground": color.foreground,
  "--color-caption": color.caption,
  "--color-danger": color.danger,
  "--color-canvas": color.canvas,
  "--color-border": color.border,
  "--color-surface": color.surface,
  "--color-grey-500": color.grey500,
  "--color-orange": color.orange,
  "--color-teal": color.teal,
  "--radius-sm": radius.sm,
  "--radius-md": radius.md,
  "--radius-lg": radius.lg,
  "--radius-default": radius.default,
  "--space-3": space[3],
  "--shadow-faint": shadow.faint,
  "--font-fallback": `"${font.family}", ${font.fallback.join(", ")}`,
  "--font-weight-body": String(font.weight.body),
  "--font-weight-heading": String(font.weight.heading),
  "--font-weight-button": String(font.weight.button),
};

const LEGACY_UNRESOLVED = new Set([
  // The retired Home styles used this name with a fallback on origin/main.
  "--color-grey-300",
]);

function* expectedLeaves(
  group: object,
  path: readonly string[] = [],
): Generator<readonly [name: string, value: string]> {
  const children: [string, unknown][] = Object.entries(group);
  for (const [key, value] of children) {
    const childPath = [...path, key];
    const source = childPath.join(".");
    if (source === "contrastPairs" || source === "font.family" || source === "font.fallback") {
      continue;
    }
    if (typeof value === "string" || typeof value === "number") {
      const words = childPath.flatMap((segment) =>
        segment.match(/^\d+[a-z]*|[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [],
      );
      yield [`--${words.join("-").toLowerCase()}`, String(value)];
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      yield* expectedLeaves(value, childPath);
    } else {
      throw new Error(`Unexpected leaf at ${source}.`);
    }
  }
}

it("emits exactly one variable per style token in a stable order", () => {
  const expected: Array<readonly [string, string]> = [
    ...expectedLeaves(designTokens),
    ["--font-fallback", LEGACY_VARIABLES["--font-fallback"]],
  ];
  const variables = tokenCssVariables();
  expect([...variables].sort()).toEqual(expected.sort());
  expect(tokenCssVariables()).toEqual(variables);
});

it("preserves the layout's 28 existing variables and values", () => {
  const variables = new Map(tokenCssVariables());
  for (const [name, value] of Object.entries(LEGACY_VARIABLES)) {
    expect(variables.get(name), name).toBe(value);
  }
});

function selectors(list: string): string[] {
  const result: string[] = [];
  let start = 0;
  let depth = 0;
  for (const { 0: token, index } of list.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[()[\],]/g)) {
    if (token === "(" || token === "[") depth += 1;
    if (token === ")" || token === "]") depth -= 1;
    if (token === "," && depth === 0) {
      result.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  return [...result, list.slice(start).trim()];
}

function cssRules(css: string) {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return Array.from(uncommented.matchAll(/([^{};]+)\{([^{}]*)\}/g), ([, list = "", body = ""]) => ({
    selectors: selectors(list),
    declared: Array.from(body.matchAll(/(?:^|;)\s*(--[\w-]+)\s*:/g), ([, name = ""]) => name),
    referenced: Array.from(body.matchAll(/\bvar\(\s*(--[\w-]+)\s*(?=[,)])/gi), ([, name = ""]) => name),
  }));
}

function component(selector: string): string {
  const leadingClass = /^\.[\w-]+/.exec(selector)?.[0];
  return leadingClass?.split(/__|--/)[0] ?? selector;
}

function outOfScopeReferences(rules: ReturnType<typeof cssRules>, globals: ReadonlySet<string>) {
  const scopes = new Map<string, Set<string>>();
  for (const { selectors, declared } of rules) {
    for (const name of declared) {
      const owners = scopes.get(name) ?? new Set<string>();
      for (const selector of selectors) owners.add(component(selector));
      scopes.set(name, owners);
    }
  }

  return rules.flatMap(({ selectors, referenced }) => selectors.flatMap((selector) =>
    referenced
      .filter((name) => !globals.has(name) && !scopes.get(name)?.has(component(selector)))
      .map((name) => `${selector} uses ${name}`),
  ));
}

it.each([
  [".b", [".b uses --only-in-a"]],
  [".a", []],
  [".a__field :is(input, textarea), .a--active", []],
  [".a__field, .b", [".b uses --only-in-a"]],
])("checks component-local CSS variables in %s", (selector, violations) => {
  const rules = cssRules(`.a { --only-in-a: 1px solid red; } ${selector} { border: var(--only-in-a); }`);
  expect(outOfScopeReferences(rules, new Set())).toEqual(violations);
});

const challengesSheet = ".ui-sheet:has(> .challenges-bar)";

function missingChallengesVariables(
  shellRules: ReturnType<typeof cssRules>,
  routeRules: ReturnType<typeof cssRules>,
  legacyClasses: ReadonlySet<string>,
) {
  const declared = new Set(shellRules.flatMap((rule) =>
    rule.selectors.includes(challengesSheet) ? rule.declared : [],
  ));
  const legacyRules = shellRules.filter((rule) => rule.selectors.some((selector) =>
    (selector.match(/\.[\w-]+/g) ?? []).some((name) => legacyClasses.has(name.slice(1))),
  ));
  const referenced = new Set([...routeRules, ...legacyRules].flatMap((rule) => rule.referenced));
  return [...referenced].filter((name) => name.startsWith("--steve-") && !declared.has(name)).sort();
}

it.each([
  ["declared on the Challenges sheet", `${challengesSheet}, .steve-screen`, []],
  ["declared only on the old screen", ".steve-screen", ["--steve-hit"]],
] as const)("checks a legacy Challenges variable %s (BC-103)", (_label, scope, missing) => {
  const shellRules = cssRules(`
    ${scope} { --steve-hit: 44px; }
    .steve-input, .steve-select { min-height: var(--steve-hit); }
    .steve-row-button { border-radius: var(--steve-radius-row); }
  `);
  expect(missingChallengesVariables(shellRules, [], new Set(["steve-input"]))).toEqual(missing);
});

it("declares the legacy Challenges variables on the Challenges sheet (BC-103)", () => {
  const route = new URL("../../app/challenges/", import.meta.url);
  const legacyClasses = new Set(globSync("*.tsx", { cwd: route, exclude: ["*.test.tsx", "*.spec.tsx"] })
    .flatMap((file) => readFileSync(new URL(file, route), "utf8").match(/\bsteve-[\w-]+\b/g) ?? []));
  const routeRules = ["challenges.css", "community-ui.css"]
    .flatMap((file) => cssRules(readFileSync(new URL(file, route), "utf8")));
  const shellRules = cssRules(readFileSync(new URL("../feature-shell.css", route), "utf8"));

  expect(missingChallengesVariables(shellRules, routeRules, legacyClasses)).toEqual([]);
});

it("resolves CSS variable references across app/src", () => {
  const globals = new Set(tokenCssVariables().map(([name]) => name));
  globals.add("--font-alan-sans");
  const src = new URL("../../", import.meta.url);
  const files = globSync("**/*.css", { cwd: src });
  expect(files.length).toBeGreaterThan(0);

  const stylesheets = files.map((file) => ({ file, rules: cssRules(readFileSync(new URL(file, src), "utf8")) }));
  const rules = stylesheets.flatMap(({ rules }) => rules);
  for (const rule of rules.filter(({ selectors }) => selectors.includes(":root"))) {
    for (const name of rule.declared) globals.add(name);
  }
  const declared = new Set([...globals, ...rules.flatMap((rule) => rule.declared)]);
  const referenced = new Set(rules.flatMap((rule) => rule.referenced));

  const unresolved = [...referenced].filter((name) =>
    !declared.has(name) && !LEGACY_UNRESOLVED.has(name),
  );
  expect(unresolved.sort(), "Unresolved CSS variables").toEqual([]);

  const uiRules = stylesheets.filter(({ file }) => file.startsWith("ui/")).flatMap(({ rules }) => rules);
  expect(outOfScopeReferences(uiRules, globals), "Out-of-scope UI CSS variables").toEqual([]);
});

it.each([
  ["a duplicate name", { a: { bC: "1" }, aB: { c: "2" } }, /Duplicate CSS variable --a-b-c/],
  ["an HTML end tag", { bad: "</style>" }, /Unsafe CSS value/],
  ["an angle bracket", { bad: ">" }, /Unsafe CSS value/],
  ["an opening brace", { bad: "{" }, /Unsafe CSS value/],
  ["a closing brace", { bad: "}" }, /Unsafe CSS value/],
  ["a semicolon", { bad: ";" }, /Unsafe CSS value/],
  ["a newline", { bad: "a\nb" }, /Unsafe CSS value/],
  ["a boolean", { bad: true }, /Unexpected design token value/],
  ["a null leaf", { bad: null }, /Unexpected design token value/],
  ["a function", { bad: () => "hidden" }, /Unexpected design token value/],
  ["a nested array", { bad: { nested: ["red"] } }, /Unexpected design token value/],
  ["an unsafe variable name", { "</style>": "red" }, /Invalid CSS variable name/],
  ["a bad font fallback", { font: { family: "Alan Sans", fallback: [true] } }, /Expected font.family/],
] as const)("rejects %s", (_label, tokens, error) => {
  expect(() => tokenCssVariables(tokens)).toThrow(error);
});

it("serializes the variables as inline CSS declarations", () => {
  const css = themeCss();
  expect(css).not.toContain("<");
  const declarations = css.split(";").map((declaration) => {
    const match = /^(--[a-z0-9-]+):(.*)$/.exec(declaration);
    expect(match, declaration).not.toBeNull();
    return match?.slice(1);
  });
  expect(declarations).toEqual(tokenCssVariables());
});

it("emits the hero grain data URL verbatim", () => {
  const value = new Map(tokenCssVariables()).get("--hero-grain-background-image");
  expect(value).toMatch(/^url\("data:image\/svg\+xml,/);
  expect(value).toBe(designTokens.hero.grain.backgroundImage);
});
