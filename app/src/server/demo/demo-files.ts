/** Server only. Strict reader for the small demo state files. */
import { readFileSync, statSync } from "node:fs";

/** Largest accepted demo state file, in bytes. */
export const maxStateFileBytes = 1024;

/** Missing file gives undefined. Any other problem throws `message`. Unknown keys are refused. */
export function readStrictJson(path: string, keys: readonly string[], message: string): Record<string, unknown> | undefined {
  let size: number;
  try {
    size = statSync(path).size;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
  if (size > maxStateFileBytes) throw new Error(message);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(message);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed) || Reflect.get(parsed, "version") !== 1) throw new Error(message);
  const entries = Object.entries(parsed);
  if (entries.some(([key]) => !keys.includes(key))) throw new Error(message);
  return Object.fromEntries(entries);
}
