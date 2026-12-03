import { DOCUMENT_KINDS, type ProfileDocument } from "./documents.ts";
import {
  FHIR_INTERPRETATION_CODES,
  type FhirDiagnosticReport,
  type FhirObservation,
  type FhirQuantity,
  type FhirReferenceRange,
  interpretationSystem,
  loincSystem,
  observationCategorySystem,
  reportCategorySystem,
  ucumSystem,
} from "./fhir-observation.ts";

export class PatientMemoryParseError extends Error {
  readonly path: string;

  constructor(path: string, detail: string) {
    super(`${path}: ${detail}`);
    this.name = "PatientMemoryParseError";
    this.path = path;
  }
}

export type Child = {
  readonly givenName: string;
  readonly birthDate: string;
  readonly ageYears: number;
};

export type Identity = {
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate: string;
  readonly ageYears: number;
  readonly situation: string;
  readonly children: readonly Child[];
};

export type Practitioner = {
  readonly name: string;
  readonly practice: string;
  readonly identifier: string;
  readonly address: string;
};

export type DeclaredNote = {
  readonly kind: "note";
  readonly text: string;
};

export type DeclaredVisit = {
  readonly kind: "visit";
  readonly specialty: string;
  readonly practitioner: Practitioner;
  readonly requestedOn: string;
  readonly seenOn: string;
  readonly waitDays: number;
  readonly reason: string;
};

export type DeclaredEntry = DeclaredNote | DeclaredVisit;

export type CallRecord = {
  readonly at: string;
  readonly direction: "in" | "out";
  readonly summary: string;
};

export type PatientMemory = {
  readonly demo: true;
  readonly asOf: string;
  readonly identity: Identity;
  readonly declaredHistory: readonly DeclaredEntry[];
  readonly preferences: readonly string[];
  readonly callHistory: readonly CallRecord[];
  readonly labObservations: readonly FhirObservation[];
  readonly labReports: readonly FhirDiagnosticReport[];
  readonly documents: readonly ProfileDocument[];
};

const realIdentifier =
  /[^\s@]+@[^\s@]+\.[^\s@]+|(?:\+33|0033|0)[\s.]?[1-9](?:[\s.]?\d{2}){4}|\d{9,}|https?:\/\/|www\./i;

const demoRpps = /^DEMO-RPPS-\d{4}$/;

function fail(path: string, detail: string): never {
  throw new PatientMemoryParseError(path, detail);
}

function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readObject(
  value: unknown,
  path: string,
  keys: readonly string[],
  optionalKeys: readonly string[] = [],
): Record<string, unknown> {
  if (!isRecord(value)) {
    fail(path, "expected an object");
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key) && !optionalKeys.includes(key)) {
      fail(join(path, key), "unknown field");
    }
  }
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) {
      fail(join(path, key), "missing field");
    }
  }
  return value;
}

function readString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    fail(path, "expected text");
  }
  if (realIdentifier.test(value)) {
    fail(path, "looks like a real identifier");
  }
  return value;
}

function readCount(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(path, "expected a whole number");
  }
  return value;
}

function parts(value: string): readonly [number, number, number] {
  const [year, month, day] = value.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    fail(value, "expected a calendar date");
  }
  return [year, month, day];
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = parts(value);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function readDate(value: unknown, path: string): string {
  const text = readString(value, path);
  if (!isCalendarDate(text)) {
    fail(path, "expected a calendar date");
  }
  return text;
}

function calendarDays(start: string, end: string): number {
  const [startYear, startMonth, startDay] = parts(start);
  const [endYear, endMonth, endDay] = parts(end);
  return (
    (Date.UTC(endYear, endMonth - 1, endDay) -
      Date.UTC(startYear, startMonth - 1, startDay)) /
    86_400_000
  );
}

function completedYears(birthDate: string, on: string): number {
  const [birthYear, birthMonth, birthDay] = parts(birthDate);
  const [onYear, onMonth, onDay] = parts(on);
  let age = onYear - birthYear;
  if (onMonth < birthMonth || (onMonth === birthMonth && onDay < birthDay)) {
    age -= 1;
  }
  return age;
}

function readChild(value: unknown, index: number, asOf: string): Child {
  const path = `identity.children[${index}]`;
  const record = readObject(value, path, [
    "givenName",
    "birthDate",
    "ageYears",
  ]);
  const birthDate = readDate(record["birthDate"], `${path}.birthDate`);
  const ageYears = readCount(record["ageYears"], `${path}.ageYears`);
  if (ageYears !== completedYears(birthDate, asOf)) {
    fail(`${path}.ageYears`, "does not match birthDate at asOf");
  }
  return {
    givenName: readString(record["givenName"], `${path}.givenName`),
    birthDate,
    ageYears,
  };
}

function readChildren(value: unknown, asOf: string): readonly Child[] {
  if (!Array.isArray(value)) {
    fail("identity.children", "expected a list");
  }
  return value.map((child, index) => readChild(child, index, asOf));
}

function readIdentity(value: unknown, asOf: string): Identity {
  const record = readObject(value, "identity", [
    "givenName",
    "familyName",
    "birthDate",
    "ageYears",
    "situation",
    "children",
  ]);
  const birthDate = readDate(record["birthDate"], "identity.birthDate");
  const ageYears = readCount(record["ageYears"], "identity.ageYears");
  if (ageYears !== completedYears(birthDate, asOf)) {
    fail("identity.ageYears", "does not match birthDate at asOf");
  }
  return {
    givenName: readString(record["givenName"], "identity.givenName"),
    familyName: readString(record["familyName"], "identity.familyName"),
    birthDate,
    ageYears,
    situation: readString(record["situation"], "identity.situation"),
    children: readChildren(record["children"], asOf),
  };
}

function readIdentifier(value: unknown, path: string): string {
  if (typeof value !== "string" || !demoRpps.test(value)) {
    fail(path, "expected a DEMO-RPPS placeholder");
  }
  return value;
}

function readPractitioner(value: unknown, path: string): Practitioner {
  const record = readObject(value, path, [
    "name",
    "practice",
    "identifier",
    "address",
  ]);
  return {
    name: readString(record["name"], `${path}.name`),
    practice: readString(record["practice"], `${path}.practice`),
    identifier: readIdentifier(record["identifier"], `${path}.identifier`),
    address: readString(record["address"], `${path}.address`),
  };
}

function readVisit(
  value: Record<string, unknown>,
  path: string,
  asOf: string,
): DeclaredVisit {
  const record = readObject(value, path, [
    "kind",
    "specialty",
    "practitioner",
    "requestedOn",
    "seenOn",
    "waitDays",
    "reason",
  ]);
  const requestedOn = readDate(record["requestedOn"], `${path}.requestedOn`);
  const seenOn = readDate(record["seenOn"], `${path}.seenOn`);
  const waitDays = readCount(record["waitDays"], `${path}.waitDays`);
  if (requestedOn > seenOn) {
    fail(`${path}.seenOn`, "visit is before the request");
  }
  if (seenOn >= asOf) {
    fail(`${path}.seenOn`, "visit is not before asOf");
  }
  if (waitDays !== calendarDays(requestedOn, seenOn)) {
    fail(`${path}.waitDays`, "does not match the dates");
  }
  return {
    kind: "visit",
    specialty: readString(record["specialty"], `${path}.specialty`),
    practitioner: readPractitioner(
      record["practitioner"],
      `${path}.practitioner`,
    ),
    requestedOn,
    seenOn,
    waitDays,
    reason: readString(record["reason"], `${path}.reason`),
  };
}

function readEntry(
  value: unknown,
  index: number,
  asOf: string,
): DeclaredEntry {
  const path = `declaredHistory[${index}]`;
  if (!isRecord(value)) {
    fail(path, "expected an object");
  }
  if (value["kind"] === "note") {
    const record = readObject(value, path, ["kind", "text"]);
    return {
      kind: "note",
      text: readString(record["text"], `${path}.text`),
    };
  }
  if (value["kind"] === "visit") {
    return readVisit(value, path, asOf);
  }
  fail(`${path}.kind`, "expected note or visit");
}

function readHistory(value: unknown, asOf: string): readonly DeclaredEntry[] {
  if (!Array.isArray(value)) {
    fail("declaredHistory", "expected a list");
  }
  const entries = value.map((entry, index) => readEntry(entry, index, asOf));
  const identifiers = entries.flatMap((entry) =>
    entry.kind === "visit" ? [entry.practitioner.identifier] : [],
  );
  if (new Set(identifiers).size !== identifiers.length) {
    fail("declaredHistory", "duplicate practitioner identifier");
  }
  return entries;
}

function readPreferences(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    fail("preferences", "expected a list");
  }
  return value.map((item, index) => readString(item, `preferences[${index}]`));
}

function readDirection(value: unknown, path: string): "in" | "out" {
  if (value === "in" || value === "out") {
    return value;
  }
  fail(path, "expected in or out");
}

function readCall(value: unknown, index: number, asOf: string): CallRecord {
  const path = `callHistory[${index}]`;
  const record = readObject(value, path, ["at", "direction", "summary"]);
  const at = readDate(record["at"], `${path}.at`);
  if (at >= asOf) {
    fail(`${path}.at`, "call is not before asOf");
  }
  return {
    at,
    direction: readDirection(record["direction"], `${path}.direction`),
    summary: readString(record["summary"], `${path}.summary`),
  };
}

function readCalls(value: unknown, asOf: string): readonly CallRecord[] {
  if (!Array.isArray(value)) {
    fail("callHistory", "expected a list");
  }
  return value.map((item, index) => readCall(item, index, asOf));
}

const timestampPattern =
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const fhirId = /^[A-Za-z0-9.-]{1,64}$/;

function readLiteral<T extends string>(
  value: unknown,
  path: string,
  expected: T,
): T {
  if (value !== expected) {
    fail(path, `expected ${expected}`);
  }
  return expected;
}

function readFinite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, "expected a finite number");
  }
  return value;
}

function readId(value: unknown, path: string): string {
  const text = readString(value, path);
  if (!fhirId.test(text)) {
    fail(path, "expected a FHIR id");
  }
  return text;
}

function readOne(value: unknown, path: string): { item: unknown; path: string } {
  if (!Array.isArray(value) || value.length !== 1) {
    fail(path, "expected a list of one");
  }
  return { item: value[0], path: `${path}[0]` };
}

function readTimestamp(value: unknown, path: string, asOf: string): string {
  if (typeof value !== "string") {
    fail(path, "expected a timestamp");
  }
  const date = timestampPattern.exec(value)?.[1];
  if (date === undefined || !isCalendarDate(date)) {
    fail(path, "expected a calendar timestamp with an offset");
  }
  if (Date.parse(value) >= Date.parse(`${asOf}T00:00:00Z`) + 86_400_000) {
    fail(path, "timestamp is after asOf");
  }
  return value;
}

function readQuantity(value: unknown, path: string): FhirQuantity {
  const record = readObject(value, path, ["value", "unit", "system", "code"]);
  return {
    value: readFinite(record["value"], `${path}.value`),
    unit: readString(record["unit"], `${path}.unit`),
    system: readLiteral(record["system"], `${path}.system`, ucumSystem),
    code: readString(record["code"], `${path}.code`),
  };
}

function readBound(
  record: Record<string, unknown>,
  key: "low" | "high",
  path: string,
  measured: FhirQuantity,
): FhirQuantity | undefined {
  if (!Object.hasOwn(record, key)) {
    return undefined;
  }
  const bound = readQuantity(record[key], `${path}.${key}`);
  if (bound.unit !== measured.unit) {
    fail(`${path}.${key}.unit`, "does not match the value unit");
  }
  if (bound.code !== measured.code) {
    fail(`${path}.${key}.code`, "does not match the value code");
  }
  return bound;
}

function readRange(
  value: unknown,
  path: string,
  measured: FhirQuantity,
): FhirReferenceRange {
  const record = readObject(value, path, [], ["low", "high", "text"]);
  const low = readBound(record, "low", path, measured);
  const high = readBound(record, "high", path, measured);
  const text = Object.hasOwn(record, "text")
    ? readString(record["text"], `${path}.text`)
    : undefined;
  if (low !== undefined && high !== undefined && low.value > high.value) {
    fail(`${path}.low`, "low is greater than high");
  }
  const textPart = text === undefined ? {} : { text };
  if (low !== undefined) {
    return { low, ...(high === undefined ? {} : { high }), ...textPart };
  }
  if (high !== undefined) {
    return { high, ...textPart };
  }
  if (text === undefined) {
    fail(path, "expected at least one of low, high, text");
  }
  return { text };
}

function readFlag(value: unknown, path: string) {
  const flag = FHIR_INTERPRETATION_CODES.find((item) => item === value);
  if (flag === undefined) {
    fail(path, "expected H, L or N");
  }
  return flag;
}

function readConcept<S extends string, C>(
  value: unknown,
  path: string,
  system: S,
  readCode: (code: unknown, codePath: string) => C,
) {
  const outer = readOne(value, path);
  const concept = readObject(outer.item, outer.path, ["coding"]);
  const inner = readOne(concept["coding"], `${outer.path}.coding`);
  const coding = readObject(inner.item, inner.path, ["system", "code"]);
  return [
    {
      coding: [
        {
          system: readLiteral(coding["system"], `${inner.path}.system`, system),
          code: readCode(coding["code"], `${inner.path}.code`),
        },
      ],
    },
  ] as const;
}

function readLoincCode(value: unknown, path: string): FhirObservation["code"] {
  const record = readObject(value, path, ["coding", "text"]);
  const inner = readOne(record["coding"], `${path}.coding`);
  const coding = readObject(inner.item, inner.path, [
    "system",
    "code",
    "display",
  ]);
  return {
    coding: [
      {
        system: readLiteral(coding["system"], `${inner.path}.system`, loincSystem),
        code: readString(coding["code"], `${inner.path}.code`),
        display: readString(coding["display"], `${inner.path}.display`),
      },
    ],
    text: readString(record["text"], `${path}.text`),
  };
}

function readLabObservation(
  value: unknown,
  path: string,
  asOf: string,
): FhirObservation {
  const record = readObject(value, path, [
    "resourceType",
    "id",
    "status",
    "category",
    "code",
    "effectiveDateTime",
    "valueQuantity",
    "referenceRange",
    "interpretation",
  ]);
  const valueQuantity = readQuantity(
    record["valueQuantity"],
    `${path}.valueQuantity`,
  );
  const rangeEntry = readOne(record["referenceRange"], `${path}.referenceRange`);
  return {
    resourceType: readLiteral(
      record["resourceType"],
      `${path}.resourceType`,
      "Observation",
    ),
    id: readId(record["id"], `${path}.id`),
    status: readLiteral(record["status"], `${path}.status`, "final"),
    category: readConcept(
      record["category"],
      `${path}.category`,
      observationCategorySystem,
      (code, at) => readLiteral(code, at, "laboratory"),
    ),
    code: readLoincCode(record["code"], `${path}.code`),
    effectiveDateTime: readTimestamp(
      record["effectiveDateTime"],
      `${path}.effectiveDateTime`,
      asOf,
    ),
    valueQuantity,
    referenceRange: [readRange(rangeEntry.item, rangeEntry.path, valueQuantity)],
    interpretation: readConcept(
      record["interpretation"],
      `${path}.interpretation`,
      interpretationSystem,
      readFlag,
    ),
  };
}

function readLabObservations(
  value: unknown,
  asOf: string,
): readonly FhirObservation[] {
  if (!Array.isArray(value)) {
    fail("labObservations", "expected a list");
  }
  const seen = new Set<string>();
  return value.map((item, index) => {
    const path = `labObservations[${index}]`;
    const observation = readLabObservation(item, path, asOf);
    if (seen.has(observation.id)) {
      fail(`${path}.id`, "duplicate id");
    }
    seen.add(observation.id);
    return observation;
  });
}

const observationReference = /^Observation\/([A-Za-z0-9.-]{1,64})$/;

function readReference(value: unknown, path: string): string {
  const record = readObject(value, path, ["reference"]);
  const text = readString(record["reference"], `${path}.reference`);
  const id = observationReference.exec(text)?.[1];
  if (id === undefined) {
    fail(`${path}.reference`, "expected Observation/<id>");
  }
  return id;
}

function readLabReport(
  value: unknown,
  path: string,
  asOf: string,
  observations: ReadonlyMap<string, FhirObservation>,
  referenced: Set<string>,
): FhirDiagnosticReport {
  const record = readObject(value, path, [
    "resourceType",
    "id",
    "status",
    "category",
    "code",
    "effectiveDateTime",
    "issued",
    "result",
  ]);
  const effectiveDateTime = readTimestamp(
    record["effectiveDateTime"],
    `${path}.effectiveDateTime`,
    asOf,
  );
  const issued = readTimestamp(record["issued"], `${path}.issued`, asOf);
  if (Date.parse(effectiveDateTime) > Date.parse(issued)) {
    fail(`${path}.issued`, "report is issued before its effective time");
  }
  const list = record["result"];
  if (!Array.isArray(list) || list.length === 0) {
    fail(`${path}.result`, "expected a non-empty list");
  }
  const result = list.map((item, index) => {
    const at = `${path}.result[${index}]`;
    const id = readReference(item, at);
    const observation = observations.get(id);
    if (observation === undefined) {
      fail(`${at}.reference`, "no such observation");
    }
    if (referenced.has(id)) {
      fail(`${at}.reference`, "observation is already in a report");
    }
    if (Date.parse(observation.effectiveDateTime) > Date.parse(issued)) {
      fail(`${at}.reference`, "observation is after the report issue time");
    }
    referenced.add(id);
    return { reference: `Observation/${id}` };
  });
  return {
    resourceType: readLiteral(
      record["resourceType"],
      `${path}.resourceType`,
      "DiagnosticReport",
    ),
    id: readId(record["id"], `${path}.id`),
    status: readLiteral(record["status"], `${path}.status`, "final"),
    category: readConcept(
      record["category"],
      `${path}.category`,
      reportCategorySystem,
      (code, at) => readLiteral(code, at, "LAB"),
    ),
    code: readLoincCode(record["code"], `${path}.code`),
    effectiveDateTime,
    issued,
    result,
  };
}

function readLabReports(
  value: unknown,
  asOf: string,
  labObservations: readonly FhirObservation[],
): readonly FhirDiagnosticReport[] {
  if (!Array.isArray(value)) {
    fail("labReports", "expected a list");
  }
  const observations = new Map(labObservations.map((item) => [item.id, item]));
  const referenced = new Set<string>();
  const seen = new Set<string>();
  const reports = value.map((item, index) => {
    const path = `labReports[${index}]`;
    const report = readLabReport(item, path, asOf, observations, referenced);
    if (seen.has(report.id) || observations.has(report.id)) {
      fail(`${path}.id`, "duplicate id");
    }
    seen.add(report.id);
    return report;
  });
  labObservations.forEach((observation, index) => {
    if (!referenced.has(observation.id)) {
      fail(`labObservations[${index}].id`, "observation is in no report");
    }
  });
  return reports;
}

function readKind(value: unknown, path: string): ProfileDocument["kind"] {
  const kind = DOCUMENT_KINDS.find((item) => item === value);
  if (kind === undefined) {
    fail(path, `expected one of ${DOCUMENT_KINDS.join(", ")}`);
  }
  return kind;
}

function readDocument(
  value: unknown,
  path: string,
  asOf: string,
): ProfileDocument {
  const record = readObject(value, path, [
    "id",
    "title",
    "kind",
    "issuedOn",
    "text",
    "synthetic",
  ]);
  const issuedOn = readDate(record["issuedOn"], `${path}.issuedOn`);
  if (issuedOn > asOf) {
    fail(`${path}.issuedOn`, "document is after asOf");
  }
  if (record["synthetic"] !== true) {
    fail(`${path}.synthetic`, "synthetic must be true");
  }
  return {
    id: readId(record["id"], `${path}.id`),
    title: readString(record["title"], `${path}.title`),
    kind: readKind(record["kind"], `${path}.kind`),
    issuedOn,
    text: readString(record["text"], `${path}.text`),
    synthetic: true,
  };
}

function readDocuments(
  value: unknown,
  asOf: string,
): readonly ProfileDocument[] {
  if (!Array.isArray(value)) {
    fail("documents", "expected a list");
  }
  const seen = new Set<string>();
  return value.map((item, index) => {
    const path = `documents[${index}]`;
    const document = readDocument(item, path, asOf);
    if (seen.has(document.id)) {
      fail(`${path}.id`, "duplicate id");
    }
    seen.add(document.id);
    return document;
  });
}

export function parsePatientMemory(input: unknown): PatientMemory {
  const record = readObject(input, "", [
    "demo",
    "asOf",
    "identity",
    "declaredHistory",
    "preferences",
    "callHistory",
    "labObservations",
    "labReports",
    "documents",
  ]);
  if (record["demo"] !== true) {
    fail("demo", "demo must be true");
  }
  const asOf = readDate(record["asOf"], "asOf");
  const labObservations = readLabObservations(record["labObservations"], asOf);
  return {
    demo: true,
    asOf,
    identity: readIdentity(record["identity"], asOf),
    declaredHistory: readHistory(record["declaredHistory"], asOf),
    preferences: readPreferences(record["preferences"]),
    callHistory: readCalls(record["callHistory"], asOf),
    labObservations,
    labReports: readLabReports(record["labReports"], asOf, labObservations),
    documents: readDocuments(record["documents"], asOf),
  };
}
