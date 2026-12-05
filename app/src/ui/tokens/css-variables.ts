import { designTokens } from "@steve/shared";

type TokenEntries = Array<[key: string, value: unknown]>;

const TOKEN_EXCEPTIONS = new Map<string, ((entries: TokenEntries) => TokenEntries) | null>([
  // Keep the family and fallback list together in the existing --font-fallback.
  ["font", fontEntries],
  // Contrast pairs are metadata for contrast tests.
  ["contrastPairs", null],
]);

function tokenEntries(value: unknown, path: string): TokenEntries {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      return Object.entries(value);
    }
  }
  throw new Error(`Unexpected design token value at ${path}. Expected a string, number, or token group.`);
}

function fontEntries(entries: TokenEntries): TokenEntries {
  const font = Object.fromEntries(entries);
  const { family, fallback, ...otherTokens } = font;
  if (!Object.hasOwn(font, "family") && !Object.hasOwn(font, "fallback")) {
    return entries;
  }
  if (
    typeof family !== "string" ||
    !Array.isArray(fallback) ||
    [...fallback].some((item: unknown) => typeof item !== "string")
  ) {
    throw new Error("Expected font.family to be a string and font.fallback to be an array of strings.");
  }
  const fontStack = [`"${family}"`, ...fallback].join(", ");
  return [...Object.entries(otherTokens), ["fallback", fontStack]];
}

function kebabCase(segment: string): string {
  return segment
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    // Keep leading size labels such as 2xl together.
    .replace(/([A-Za-z])(\d+)(?=[A-Za-z])/g, "$1-$2-")
    .replace(/([A-Za-z])(?=\d)/g, "$1-")
    .toLowerCase();
}

export function tokenCssVariables(
  tokens: unknown = designTokens,
): ReadonlyArray<readonly [name: string, value: string]> {
  const variables = new Map<string, string>();

  function visit(path: string[], value: unknown): void {
    const source = path.join(".");
    const exception = path.length === 1 ? TOKEN_EXCEPTIONS.get(source) : undefined;
    if (exception === null) {
      return;
    }
    if (typeof value === "string" || typeof value === "number") {
      const name = `--${path.map(kebabCase).join("-")}`;
      const cssValue = String(value);
      if (!/^--[a-z0-9-]+$/.test(name)) {
        throw new Error(`Invalid CSS variable name for design token at ${source}.`);
      }
      if (variables.has(name)) {
        throw new Error(`Duplicate CSS variable ${name} for design token at ${source}.`);
      }
      if (/[<>{};\r\n\f\u2028\u2029]/.test(cssValue)) {
        throw new Error(`Unsafe CSS value for design token at ${source}.`);
      }
      variables.set(name, cssValue);
      return;
    }

    const children = tokenEntries(value, source);
    for (const [segment, child] of exception?.(children) ?? children) {
      visit([...path, segment], child);
    }
  }

  for (const [segment, value] of tokenEntries(tokens, "designTokens")) {
    visit([segment], value);
  }
  return [...variables];
}

export function themeCss(tokens: unknown = designTokens): string {
  return tokenCssVariables(tokens).map(([name, value]) => `${name}:${value}`).join(";");
}
