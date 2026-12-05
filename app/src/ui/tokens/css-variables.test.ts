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
  // home-customize.css already uses this name with a fallback on origin/main.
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

it("resolves CSS variable references across app/src", () => {
  const declared = new Set(tokenCssVariables().map(([name]) => name));
  declared.add("--font-alan-sans");
  const referenced = new Set<string>();
  const src = new URL("../../", import.meta.url);
  const files = globSync("**/*.css", { cwd: src });
  expect(files.length).toBeGreaterThan(0);

  for (const file of files) {
    const css = readFileSync(new URL(file, src), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, name] of css.matchAll(/(?:^|[;{])\s*(--[\w-]+)\s*:/g)) {
      if (name !== undefined) declared.add(name);
    }
    for (const [, name] of css.matchAll(/\bvar\(\s*(--[\w-]+)\s*(?=[,)])/gi)) {
      if (name !== undefined) referenced.add(name);
    }
  }

  const unresolved = [...referenced].filter((name) =>
    !declared.has(name) && !LEGACY_UNRESOLVED.has(name),
  );
  expect(unresolved.sort(), "Unresolved CSS variables").toEqual([]);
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
