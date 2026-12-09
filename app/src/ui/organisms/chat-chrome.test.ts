// @vitest-environment happy-dom

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { tokenCssVariables } from "../tokens";

const src = path.join(process.cwd(), "app/src");
const organismsCss = readFileSync(path.join(src, "ui/organisms/organisms.css"), "utf8");
const tokensIndex = readFileSync(path.join(src, "ui/tokens/index.ts"), "utf8");
const colorCss = readFileSync(path.join(src, "ui/tokens/colors.css"), "utf8");

const chromeSelector = /\.ui-chat-|\.chat-emergency-calls\b/;
const shellSelector = /\.chat-(?:page|column(?:-leave)?|scroll|transcript|new-message(?:-row)?|dock(?:-enter)?|notice|disclaimer)\b/;
const pagePad = "--ui-chat-page-pad";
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

function referencedVariables(css: string): string[] {
  return (css.match(/(?<=\bvar\()\s*--[\w-]+/g) ?? []).map((name) => name.trim());
}

function globalTokens(): Set<string> {
  return new Set([...tokenCssVariables().map(([name]) => name), ...declaredVariables(colorCss)]);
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
  const reducedMotionRules = mediaRules.filter((rule) => rule.conditionText === "(prefers-reduced-motion: reduce)")
    .flatMap((rule) => styleRules(rule.cssRules));
  const reducedMotionDot = reducedMotionRules.find((rule) => rule.selectorText === ".ui-chat-dot");
  expect(reducedMotionDot?.style.getPropertyValue("animation")).toBe("none");
  const reducedMotionColumn = reducedMotionRules.find((rule) => rule.selectorText === ".chat-column-leave");
  expect(reducedMotionColumn?.style.getPropertyValue("animation")).toBe("none");
  expect(organismsCss).toContain("@keyframes ui-chat-pulse");
  expect(existsSync(path.join(src, "app/chat/chat.css"))).toBe(false);
});

it.each([
  [".ui-chat-thread-call", "background", "var(--color-call)"],
  [".chat-emergency-calls a", "padding", "0px var(--space-3)"],
  [".ui-chat-typing", "max-width", "80%"],
  [
    ".chat-page .chat-transcript",
    "padding",
    "var(--space-scale-sm) var(--ui-chat-page-pad) var(--ui-chat-page-pad)",
  ],
  [
    ".chat-page .chat-column > .ui-detail-template > .ui-sheet > :is(.ui-call-bar, .ui-call-panel)",
    "margin",
    "var(--space-scale-sm) var(--ui-chat-page-pad) 0px",
  ],
  [".chat-new-message", "font-size", "calc(var(--type-scale-size-caption) - var(--space-scale-xs) / 4)"],
  [".chat-new-message::before", "height", "calc(var(--space-scale-4xl) + var(--space-scale-xs))"],
  [".chat-disclaimer", "color", "var(--color-caption)"],
  [".chat-disclaimer", "font-size", "calc(var(--type-scale-size-caption) - var(--space-scale-xs) / 4)"],
])("keeps %s %s at %s", (selector, property, value) => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const rule = styleRules(sheet.cssRules).find((rule) => rule.selectorText === selector);
  expect(rule?.style.getPropertyValue(property)).toBe(value);
});

it("keeps the chat dock padding and bottom safe-area inset", () => {
  // Happy DOM drops this shorthand when calc() contains env().
  const dock = organismsCss.match(/^\.chat-page \.chat-dock\s*\{([^}]*)\}/m)?.[1];
  const padding = dock?.match(/(?:^|;)\s*padding\s*:\s*([^;]+)/)?.[1]?.trim();
  expect(padding).toBe("0 var(--ui-chat-page-pad) calc(var(--ui-chat-page-pad) + env(safe-area-inset-bottom))");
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
  const tokens = globalTokens();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const chromeRules = [...sheet.cssRules]
    .map((rule) => rule.cssText)
    .filter((rule) => chromeSelector.test(rule) || rule.startsWith("@keyframes ui-chat-pulse"));
  const references = chromeRules.flatMap(referencedVariables);

  expect(references).toContain("--color-danger");
  expect(references).toContain("--color-call-strong");
  expect(references).toContain("--space-scale-xs");
  expect(references.filter((name) => !tokens.has(name))).toEqual([]);
});

it("uses global tokens in chat shell rules and scopes the responsive padding to chat descendants", () => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const tokens = globalTokens();
  const rules = [...sheet.cssRules].flatMap((rule) =>
    rule instanceof CSSMediaRule ? [...rule.cssRules] : [rule],
  );
  const shellRules = rules.filter((rule) =>
    rule instanceof CSSStyleRule
      ? shellSelector.test(rule.selectorText)
      : /^@keyframes chat-(?:enter-fade|column-out)\b/.test(rule.cssText),
  );

  expect(shellRules.flatMap((rule) => referencedVariables(rule.cssText))).toContain(pagePad);
  for (const rule of shellRules) {
    const scoped = rule instanceof CSSStyleRule &&
      rule.selectorText.split(/,(?![^()]*\))/).every((selector) => selector.trim().startsWith(".chat-page "));
    expect(referencedVariables(rule.cssText).filter((name) =>
      !tokens.has(name) && !(scoped && name === pagePad),
    ), rule.cssText).toEqual([]);
  }
});

it("switches chat page padding from 16px to 24px and caps the column at 430px at 768px", () => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(organismsCss);
  const tokens = new Map(tokenCssVariables());
  const page = styleRules(sheet.cssRules).find((rule) => rule.selectorText === ".chat-page");
  expect(page?.style.getPropertyValue(pagePad)).toBe("var(--space-scale-lg)");
  expect(tokens.get("--space-scale-lg")).toBe("16px");

  const wideRules = [...sheet.cssRules]
    .filter((rule) => rule instanceof CSSMediaRule)
    .filter((rule) => rule.conditionText === "(min-width: 768px)")
    .flatMap((rule) => styleRules(rule.cssRules));
  const widePage = wideRules.find((rule) => rule.selectorText === ".chat-page");
  expect(widePage?.style.getPropertyValue(pagePad)).toBe("var(--space-scale-2xl)");
  expect(tokens.get("--space-scale-2xl")).toBe("24px");
  const wideColumn = wideRules.find((rule) => rule.selectorText === ".chat-column");
  expect(wideColumn?.style.getPropertyValue("max-width")).toBe("430px");
});
