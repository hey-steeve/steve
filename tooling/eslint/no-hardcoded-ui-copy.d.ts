import type { Rule } from "eslint";

export const allowedCopy: readonly { readonly path: string; readonly text: string }[];
export function isCopyText(text: unknown): boolean;
export function isAllowedCopy(file: string, text: string): boolean;
export const noHardcodedUiCopy: Rule.RuleModule;
