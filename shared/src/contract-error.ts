export type ContractIssue = {
  readonly path: string;
  readonly message: string;
};

export type ContractError = {
  readonly kind: "invalid";
  readonly issues: readonly ContractIssue[];
};

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ContractError };

const isoTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const finiteMessage = "must be a finite number";
const stringMessage = "must be a non-empty string";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** Checks the date as written (the part before `T`), not the UTC date after the offset. */
function hasRealCalendarDate(value: string): boolean {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isoTimestampPattern.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    hasRealCalendarDate(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function childPath(parent: string, key: string): string {
  return parent === "" ? key : `${parent}.${key}`;
}

/** Returns the parsed value, or the collected issues. Never both. */
export function finish<T>(
  issues: readonly ContractIssue[],
  value: T | undefined,
): ParseResult<T> {
  if (issues.length > 0 || value === undefined) {
    return { ok: false, error: { kind: "invalid", issues: [...issues] } };
  }
  return { ok: true, value };
}

export type FieldReader = {
  readonly raw: (key: string) => unknown;
  readonly fail: (key: string, message: string) => void;
  readonly string: (key: string) => string | undefined;
  readonly optionalString: (key: string) => string | undefined;
  readonly timestamp: (key: string) => string | undefined;
  readonly positiveInteger: (key: string) => number | undefined;
  readonly finiteNumber: (key: string) => number | undefined;
  readonly optionalFiniteNumber: (key: string) => number | undefined;
  readonly oneOf: <T extends string>(
    key: string,
    list: readonly T[],
    message: string,
  ) => T | undefined;
  readonly literal: <T extends boolean>(
    key: string,
    value: T,
    message: string,
  ) => T | undefined;
  readonly object: <T>(
    key: string,
    parse: (input: unknown, path: string, issues: ContractIssue[]) => T,
  ) => T;
};

/** Checks the object and its keys, then reads typed fields. Reads own properties only. A failed read pushes an issue and returns undefined. */
export function readObject(
  input: unknown,
  path: string,
  issues: ContractIssue[],
  allowedKeys: readonly string[],
): FieldReader | undefined {
  if (!isRecord(input)) {
    issues.push({ path, message: "must be an object" });
    return undefined;
  }
  for (const key of Object.keys(input)) {
    if (!allowedKeys.includes(key)) {
      issues.push({ path: childPath(path, key), message: "unknown key" });
    }
  }
  const raw = (key: string): unknown =>
    Object.hasOwn(input, key) ? input[key] : undefined;
  const fail = (key: string, message: string): undefined => {
    issues.push({ path: childPath(path, key), message });
    return undefined;
  };
  const read = <T>(
    key: string,
    test: (value: unknown) => value is T,
    message: string,
  ): T | undefined => {
    const value = raw(key);
    return test(value) ? value : fail(key, message);
  };
  return {
    raw,
    fail,
    string: (key) => read(key, isNonEmptyString, stringMessage),
    optionalString: (key) =>
      raw(key) === undefined ? undefined : read(key, isNonEmptyString, stringMessage),
    timestamp: (key) =>
      read(key, isIsoTimestamp, "must be an ISO 8601 timestamp with Z or offset"),
    positiveInteger: (key) =>
      read(key, isPositiveInteger, "must be a positive integer"),
    finiteNumber: (key) => read(key, isFiniteNumber, finiteMessage),
    optionalFiniteNumber: (key) =>
      raw(key) === undefined ? undefined : read(key, isFiniteNumber, finiteMessage),
    oneOf: (key, list, message) =>
      read(key, (v): v is (typeof list)[number] => list.some((i) => i === v), message),
    literal: (key, value, message) =>
      raw(key) === value ? value : fail(key, message),
    object: (key, parse) => parse(raw(key), childPath(path, key), issues),
  };
}
