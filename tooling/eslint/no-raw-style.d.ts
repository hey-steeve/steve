import type { Rule } from "eslint";

export type RawStyleValue = "rawColor" | "rawGradient" | "rawSize";

export function isSizeProperty(property: string): boolean;
export function rawStyleValueHits(
  text: string,
  options?: { checkLength?: boolean; allowZeroLength?: boolean },
): RawStyleValue[];
export const noRawStyle: Rule.RuleModule;
