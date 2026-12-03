import { finish, readObject } from "./contract-error.ts";
import type { ContractIssue, ParseResult } from "./contract-error.ts";

export const observationFlags = ["H", "L", "N"] as const;
export type ObservationFlag = (typeof observationFlags)[number];

/** Copied from the lab. At least one of low, high, text is present. */
export type ReferenceRange =
  | {
      readonly low: number;
      readonly high?: number;
      readonly text?: string;
    }
  | {
      readonly low?: number;
      readonly high: number;
      readonly text?: string;
    }
  | {
      readonly low?: number;
      readonly high?: number;
      readonly text: string;
    };

/** One measurement. Range and flag are lab data, never computed here. */
export type Observation = {
  readonly id: string;
  readonly code: string;
  readonly value: number;
  readonly unit: string;
  readonly referenceRange: ReferenceRange;
  readonly flag: ObservationFlag;
  readonly effectiveAt: string;
};

function parseRange(
  input: unknown,
  path: string,
  issues: ContractIssue[],
): ReferenceRange | undefined {
  const before = issues.length;
  const r = readObject(input, path, issues, ["low", "high", "text"]);
  const low = r?.optionalFiniteNumber("low");
  const high = r?.optionalFiniteNumber("high");
  const text = r?.optionalString("text");
  if (r === undefined || issues.length > before) return undefined;
  if (low === undefined && high === undefined && text === undefined) {
    issues.push({ path, message: "must have at least one of low, high, text" });
    return undefined;
  }
  if (low !== undefined && high !== undefined && low > high) {
    issues.push({ path, message: "low must not be greater than high" });
    return undefined;
  }
  const textPart = text === undefined ? {} : { text };
  if (low !== undefined) {
    return { low, ...(high === undefined ? {} : { high }), ...textPart };
  }
  return high === undefined ? { text: text ?? "" } : { high, ...textPart };
}

export function parseObservation(input: unknown): ParseResult<Observation> {
  const issues: ContractIssue[] = [];
  const r = readObject(input, "", issues, [
    "id",
    "code",
    "value",
    "unit",
    "referenceRange",
    "flag",
    "effectiveAt",
  ]);
  const id = r?.string("id");
  const code = r?.string("code");
  const value = r?.finiteNumber("value");
  const unit = r?.string("unit");
  const referenceRange = r?.object("referenceRange", parseRange);
  const flag = r?.oneOf("flag", observationFlags, "must be H, L or N");
  const effectiveAt = r?.timestamp("effectiveAt");
  if (
    id === undefined ||
    code === undefined ||
    value === undefined ||
    unit === undefined ||
    referenceRange === undefined ||
    flag === undefined ||
    effectiveAt === undefined
  ) {
    return finish<Observation>(issues, undefined);
  }
  return finish(issues, {
    id,
    code,
    value,
    unit,
    referenceRange,
    flag,
    effectiveAt,
  });
}
