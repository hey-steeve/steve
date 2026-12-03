import { HEALTH_RECORD_LIST } from "./records.ts";
import type { HealthRecordType } from "./records.ts";

const IMPORT_UNITS = [
  { type: "HKQuantityTypeIdentifierBodyMass", units: ["kg", "lb"] },
  { type: "HKQuantityTypeIdentifierStepCount", units: ["count"] },
  { type: "HKQuantityTypeIdentifierActiveEnergyBurned", units: ["kcal"] },
] as const;

export type ImportUnit = (typeof IMPORT_UNITS)[number]["units"][number];

export interface ImportedRecord {
  readonly type: HealthRecordType;
  readonly unit: ImportUnit;
  readonly value: number;
  readonly sourceName: string;
  readonly startDate: Date;
  readonly endDate: Date;
}

export type HealthImportError =
  | { readonly kind: "malformed-xml"; readonly position: number; readonly line: number; readonly reason: string }
  | { readonly kind: "unknown-record-type"; readonly type: string; readonly index: number }
  | { readonly kind: "missing-unit"; readonly index: number }
  | { readonly kind: "unit-not-allowed"; readonly unit: string; readonly index: number }
  | { readonly kind: "invalid-value"; readonly index: number }
  | { readonly kind: "invalid-date"; readonly index: number }
  | { readonly kind: "forbidden-markup"; readonly position: number; readonly line: number; readonly reason: string }
  | { readonly kind: "too-large"; readonly limit: "maxBytes" | "maxRecords" };

export type HealthImportResult =
  | { readonly ok: true; readonly value: readonly ImportedRecord[] }
  | { readonly ok: false; readonly error: HealthImportError };

export interface HealthImportOptions {
  /** Limit on `xml.length` (UTF-16 code units). Default 64 MiB. */
  readonly maxBytes?: number;
  /** Limit on top-level `Record` elements. Default 1,000,000. */
  readonly maxRecords?: number;
}

export const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MAX_RECORDS = 1_000_000;

/** Internal only. Caught in `parseHealthExport`; never reaches the caller. */
class Failure {
  readonly error: HealthImportError;
  constructor(error: HealthImportError) {
    this.error = error;
  }
}

const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);
const NOT_XML_CHAR = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u;
const NAME = /[A-Za-z_:][A-Za-z0-9_.:-]*/y;
const ENTITY_REF = /&(?:#x([0-9A-Fa-f]+)|#([0-9]+)|([A-Za-z_][A-Za-z0-9_.-]*));/y;
const APPLE_DATE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/;
const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const ROOT = "HealthData";

function isXmlChar(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

/** Apple format `YYYY-MM-DD HH:MM:SS ±HHMM`. Returns a Date or undefined. */
export function parseAppleDate(text: string): Date | undefined {
  const m = APPLE_DATE.exec(text);
  if (m === null) return undefined;
  const [y, mo, d, h, mi, s, oh, om] = [1, 2, 3, 4, 5, 6, 8, 9].map((i) => Number(m[i]));
  if (
    y === undefined || mo === undefined || d === undefined || h === undefined ||
    mi === undefined || s === undefined || oh === undefined || om === undefined
  ) {
    return undefined;
  }
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59 || oh > 23 || om > 59) return undefined;
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d); // setUTCFullYear keeps years 0-99 as is
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
    return undefined; // not a real calendar day
  }
  const offsetMs = (oh * 60 + om) * 60_000 * (m[7] === "-" ? -1 : 1);
  return new Date(date.getTime() + ((h * 60 + mi) * 60 + s) * 1000 - offsetMs);
}

function lineAt(xml: string, position: number): number {
  let line = 1;
  for (let i = xml.indexOf("\n"); i !== -1 && i < position; i = xml.indexOf("\n", i + 1)) line += 1;
  return line;
}

function malformed(xml: string, position: number, reason: string): Failure {
  return new Failure({ kind: "malformed-xml", position, line: lineAt(xml, position), reason });
}

function decode(xml: string, raw: string, base: number): string {
  let out = "";
  let from = 0;
  for (let at = raw.indexOf("&"); at !== -1; at = raw.indexOf("&", from)) {
    out += raw.slice(from, at);
    ENTITY_REF.lastIndex = at;
    const m = ENTITY_REF.exec(raw);
    if (m === null) throw malformed(xml, base + at, "bad entity reference");
    const [whole, hex, dec, name] = m;
    if (name !== undefined) {
      const known = NAMED_ENTITIES.get(name);
      if (known === undefined) {
        throw new Failure({ kind: "forbidden-markup", position: base + at, line: lineAt(xml, base + at), reason: "unknown entity" });
      }
      out += known;
    } else {
      const code = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(dec ?? "", 10);
      if (!isXmlChar(code)) throw malformed(xml, base + at, "character reference is not an XML Char");
      out += String.fromCodePoint(code);
    }
    from = at + whole.length;
  }
  return out + raw.slice(from);
}

function skipDoctype(xml: string, start: number): number {
  let quote = "";
  let subset = false;
  for (let i = start + "<!DOCTYPE".length; i < xml.length; i += 1) {
    const c = xml.charAt(i);
    if (quote !== "") {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (subset && xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      if (end === -1) break;
      i = end + 2;
    } else if (subset && xml.startsWith("<?", i)) {
      const end = xml.indexOf("?>", i + 2);
      if (end === -1) break;
      i = end + 1;
    } else if (c === "[") subset = true;
    else if (c === "]") subset = false;
    else if (c === ">" && !subset) return i + 1;
  }
  throw malformed(xml, start, "unterminated DOCTYPE");
}

function buildRecord(attrs: ReadonlyMap<string, string>, index: number): ImportedRecord {
  const type = attrs.get("type") ?? "";
  const entry = IMPORT_UNITS.find((candidate) => candidate.type === type);
  const listed = HEALTH_RECORD_LIST.find((candidate) => candidate.type === type);
  if (entry === undefined || listed === undefined) throw new Failure({ kind: "unknown-record-type", type, index });
  const rawUnit = attrs.get("unit") ?? "";
  if (rawUnit === "") throw new Failure({ kind: "missing-unit", index });
  const unit = entry.units.find((candidate) => candidate === rawUnit);
  if (unit === undefined) throw new Failure({ kind: "unit-not-allowed", unit: rawUnit, index });
  const rawValue = attrs.get("value") ?? "";
  const value = NUMBER.test(rawValue) ? Number(rawValue) : Number.NaN;
  const positive = type === "HKQuantityTypeIdentifierBodyMass";
  if (!Number.isFinite(value) || (positive ? value <= 0 : value < 0)) throw new Failure({ kind: "invalid-value", index });
  const startDate = parseAppleDate(attrs.get("startDate") ?? "");
  const endDate = parseAppleDate(attrs.get("endDate") ?? "");
  if (startDate === undefined || endDate === undefined || endDate.getTime() < startDate.getTime()) {
    throw new Failure({ kind: "invalid-date", index });
  }
  return { type: listed.type, unit, value, sourceName: attrs.get("sourceName") ?? "", startDate, endDate };
}

function scan(xml: string, maxRecords: number): ImportedRecord[] {
  const bad = NOT_XML_CHAR.exec(xml);
  if (bad !== null) throw malformed(xml, bad.index, "character is not an XML Char");
  const records: ImportedRecord[] = [];
  const stack: string[] = [];
  let rootSeen = false;
  let doctypeSeen = false;
  let pos = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  const skipSpace = (): void => {
    while (" \t\r\n".includes(xml.charAt(pos)) && pos < xml.length) pos += 1;
  };
  const readName = (): string => {
    NAME.lastIndex = pos;
    const m = NAME.exec(xml);
    if (m === null) throw malformed(xml, pos, "expected a name");
    pos += m[0].length;
    return m[0];
  };
  const skipTo = (end: string, from: number, reason: string): void => {
    const at = xml.indexOf(end, from);
    if (at === -1) throw malformed(xml, pos, reason);
    pos = at + end.length;
  };

  while (pos < xml.length) {
    if (xml.charAt(pos) !== "<") {
      const next = xml.indexOf("<", pos);
      const text = xml.slice(pos, next === -1 ? xml.length : next);
      if (/[^ \t\r\n]/.test(text)) throw malformed(xml, pos, "text outside elements");
      pos += text.length;
    } else if (xml.startsWith("<?", pos)) {
      skipTo("?>", pos + 2, "unterminated processing instruction");
    } else if (xml.startsWith("<!--", pos)) {
      skipTo("-->", pos + 4, "unterminated comment");
    } else if (xml.startsWith("<!DOCTYPE", pos)) {
      if (rootSeen || doctypeSeen) throw malformed(xml, pos, "misplaced DOCTYPE");
      doctypeSeen = true;
      pos = skipDoctype(xml, pos); // never interpreted: declarations are not read
    } else if (xml.startsWith("</", pos)) {
      const at = pos;
      pos += 2;
      const name = readName();
      skipSpace();
      if (xml.charAt(pos) !== ">") throw malformed(xml, pos, "expected >");
      pos += 1;
      if (stack.pop() !== name) throw malformed(xml, at, "mismatched close tag");
    } else if (xml.startsWith("<!", pos)) {
      throw malformed(xml, pos, "unsupported markup");
    } else {
      const at = pos;
      pos += 1;
      const name = readName();
      const attrs = new Map<string, string>();
      let selfClosed = false;
      for (;;) {
        const before = pos;
        skipSpace();
        const c = xml.charAt(pos);
        if (c === ">") {
          pos += 1;
          break;
        }
        if (c === "/" && xml.charAt(pos + 1) === ">") {
          pos += 2;
          selfClosed = true;
          break;
        }
        if (pos === before) throw malformed(xml, pos, "expected whitespace");
        const attr = readName();
        skipSpace();
        if (xml.charAt(pos) !== "=") throw malformed(xml, pos, "expected =");
        pos += 1;
        skipSpace();
        const quote = xml.charAt(pos);
        if (quote !== '"' && quote !== "'") throw malformed(xml, pos, "expected quoted value");
        const end = xml.indexOf(quote, pos + 1);
        if (end === -1) throw malformed(xml, at, "unterminated attribute value");
        const raw = xml.slice(pos + 1, end);
        const lt = raw.indexOf("<");
        if (lt !== -1) throw malformed(xml, pos + 1 + lt, "< in attribute value");
        if (attrs.has(attr)) throw malformed(xml, pos, "duplicate attribute");
        attrs.set(attr, decode(xml, raw, pos + 1));
        pos = end + 1;
      }
      if (stack.length === 0) {
        if (rootSeen) throw malformed(xml, at, "more than one root element");
        if (name !== ROOT) throw malformed(xml, at, "root element is not HealthData");
        rootSeen = true;
      } else if (stack.length === 1 && name === "Record") {
        if (records.length >= maxRecords) throw new Failure({ kind: "too-large", limit: "maxRecords" });
        records.push(buildRecord(attrs, records.length));
      }
      if (!selfClosed) stack.push(name);
    }
  }
  if (!rootSeen) throw malformed(xml, pos, "missing root element");
  if (stack.length > 0) throw malformed(xml, pos, "unterminated element");
  return records;
}

/**
 * Reads an Apple Health `export.xml`. Pure and bounded. It skips the DOCTYPE without reading
 * it, so no entity declaration is ever expanded and nothing is fetched. Only attributes of
 * top-level `Record` elements are read; other elements and nested children are skipped.
 */
export function parseHealthExport(xml: string, options: HealthImportOptions = {}): HealthImportResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRecords = options.maxRecords ?? DEFAULT_MAX_RECORDS;
  if (xml.length > maxBytes) return { ok: false, error: { kind: "too-large", limit: "maxBytes" } };
  try {
    return { ok: true, value: scan(xml, maxRecords) };
  } catch (failure) {
    if (failure instanceof Failure) return { ok: false, error: failure.error };
    throw failure;
  }
}
