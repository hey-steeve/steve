// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { tokenCssVariables } from "../tokens";

const src = path.join(process.cwd(), "app/src");
const chatCss = readFileSync(path.join(src, "app/chat/chat.css"), "utf8");
const organismsCss = readFileSync(path.join(src, "ui/organisms/organisms.css"), "utf8");
const tokensIndex = readFileSync(path.join(src, "ui/tokens/index.ts"), "utf8");
const colorCss = readFileSync(path.join(src, "ui/tokens/colors.css"), "utf8");

const chromeSelector = /\.ui-chat-|\.chat-emergency-calls\b/;
const movedSelectors = [
  ".ui-chat-avatar",
  ".ui-chat-avatar img",
  ".ui-chat-avatar-user",
  ".ui-chat-badge",
  ".ui-chat-agent-text",
  ".ui-chat-agent-text :is(p, ul, ol)",
  ".ui-chat-agent-text p + :is(p, ul, ol)",
  ".ui-chat-agent-text :is(ul, ol) + p",
  ".ui-chat-agent-text ul + ol",
  ".ui-chat-agent-text ol + ul",
  ".ui-chat-agent-text :is(ul, ol)",
  ".ui-chat-agent-text ul",
  ".ui-chat-agent-text ol",
  ".ui-chat-agent-text li + li",
  ".chat-emergency-calls",
  ".chat-emergency-calls a",
  ".chat-emergency-calls a:hover",
  ".chat-emergency-calls a:focus-visible",
  ".ui-chat-typing",
  ".ui-chat-dot",
  ".ui-chat-dot:nth-child(2)",
  ".ui-chat-dot:nth-child(3)",
  ".ui-chat-thread-call",
  ".ui-chat-thread-call:focus-visible",
  ".ui-chat-finish",
  ".ui-chat-finish:hover",
  ".ui-chat-finish:disabled",
  ".ui-chat-finish:focus-visible",
];

function styleRules(rules: CSSRuleList): CSSStyleRule[] {
  return [...rules].filter((rule) => rule instanceof CSSStyleRule);
}

function selectors(rules: CSSRuleList): string[] {
  return styleRules(rules).flatMap((rule) =>
    rule.selectorText.split(/,(?![^()]*\))/).map((selector) => selector.trim()),
  );
}

function declaredVariables(css: string): string[] {
  return [...css.matchAll(/--[\w-]+(?=\s*:)/g)].map(([name]) => name);
}

it("keeps every moved chat chrome selector and animation in the organism layer", () => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);

  expect(selectors(sheet.cssRules)).toEqual(expect.arrayContaining(movedSelectors));
  const mediaRules = [...sheet.cssRules].filter((rule) => rule instanceof CSSMediaRule);
  const hoverCall = mediaRules.filter((rule) => rule.conditionText === "(hover: hover)")
    .flatMap((rule) => styleRules(rule.cssRules))
    .find((rule) => rule.selectorText === ".ui-chat-thread-call:hover");
  expect(hoverCall?.style.getPropertyValue("background")).toBe("var(--color-call-strong)");
  const reducedMotionDot = mediaRules.filter((rule) => rule.conditionText === "(prefers-reduced-motion: reduce)")
    .flatMap((rule) => styleRules(rule.cssRules))
    .find((rule) => rule.selectorText === ".ui-chat-dot");
  expect(reducedMotionDot?.style.getPropertyValue("animation")).toBe("none");
  expect(organismsCss).toContain("@keyframes ui-chat-pulse");
  expect(chatCss).not.toMatch(/\.chat-(?:avatar|badge|agent-text|emergency-calls|typing|dot|thread-call|finish)\b|@keyframes chat-pulse\b/);
});

it.each([
  [".ui-chat-thread-call", "background", "var(--color-call)"],
  [".chat-emergency-calls a", "padding", "0px var(--space-3)"],
  [".ui-chat-typing", "max-width", "80%"],
])("keeps %s %s at %s", (selector, property, value) => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const rule = styleRules(sheet.cssRules).find((rule) => rule.selectorText === selector);
  expect(rule?.style.getPropertyValue(property)).toBe(value);
});

it("keeps border-box sizing on chat chrome outside the page reset", () => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const rules = styleRules(sheet.cssRules);

  for (const selector of [".ui-chat-avatar", ".chat-emergency-calls a", ".ui-chat-typing", ".ui-chat-badge"]) {
    const rule = rules.find((rule) => rule.selectorText === selector);
    expect(rule?.style.getPropertyValue("box-sizing"), selector).toBe("border-box");
  }
});

it("uses global design tokens for chat chrome, including nested rules and keyframes", () => {
  expect(tokensIndex).toMatch(/^import\s+["']\.\/colors\.css["'];?$/m);
  const pageVariables = declaredVariables(chatCss);
  expect(pageVariables).toContain("--card-line");
  const globalTokens = new Set([...tokenCssVariables().map(([name]) => name), ...declaredVariables(colorCss)]);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const chromeRules = [...sheet.cssRules]
    .map((rule) => rule.cssText)
    .filter((rule) => chromeSelector.test(rule) || rule.startsWith("@keyframes ui-chat-pulse"));
  const references = chromeRules.flatMap((rule) => rule.match(/(?<=var\()\s*--[\w-]+/g) ?? [])
    .map((name) => name.trim());

  expect(references).toContain("--color-danger");
  expect(references).toContain("--color-call-strong");
  expect(references).toContain("--space-scale-xs");
  expect(references.filter((name) => pageVariables.includes(name) || !globalTokens.has(name))).toEqual([]);
});
