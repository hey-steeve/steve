import { buildRecord, typeOrder } from "./records.ts";
import type { HealthRecord, HealthRecordType } from "./records.ts";

export interface HealthClock {
  now(): Date;
}

export const DEMO_EXPORT_DAYS = 42;
export const DEMO_SOURCE_NAME = "Steve Demo";

const DAY_MS = 86_400_000;

export class HealthExportError extends Error {
  readonly code: "invalid-clock" | "invalid-record";

  constructor(code: "invalid-clock" | "invalid-record") {
    super(code);
    this.name = "HealthExportError";
    this.code = code;
  }
}

export function escapeXmlAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Apple format, UTC getters only: `YYYY-MM-DD HH:MM:SS +0000`. */
export function formatAppleDate(date: Date): string {
  return (
    `${String(date.getUTCFullYear()).padStart(4, "0")}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`
  );
}

export function formatRecord(record: HealthRecord): string {
  const end = formatAppleDate(record.endDate);
  return (
    `  <Record type="${escapeXmlAttribute(record.type)}"` +
    ` sourceName="${escapeXmlAttribute(record.sourceName)}"` +
    ` unit="${escapeXmlAttribute(record.unit)}"` +
    ` creationDate="${end}"` +
    ` startDate="${formatAppleDate(record.startDate)}"` +
    ` endDate="${end}"` +
    ` value="${record.value}"/>`
  );
}

interface Draft {
  readonly type: HealthRecordType;
  readonly value: number;
  readonly startMs: number;
  readonly endMs: number;
}

function dayDrafts(index: number, dayStartMs: number, nowMs: number): Draft[] {
  const cap = (ms: number): number => Math.min(ms, nowMs);
  const drafts: Draft[] = [
    {
      type: "HKQuantityTypeIdentifierStepCount",
      value: 3000 + ((index * 37 + 11) % 13) * 1000,
      startMs: dayStartMs,
      endMs: cap(dayStartMs + DAY_MS - 1000),
    },
    {
      type: "HKQuantityTypeIdentifierActiveEnergyBurned",
      value: 150 + ((index * 53 + 7) % 14) * 50,
      startMs: dayStartMs,
      endMs: cap(dayStartMs + DAY_MS - 1000),
    },
  ];
  if (index % 2 === 0) {
    const weighedMs = cap(dayStartMs + 7.5 * 3_600_000);
    const tenths = 730 + ((index * 7) % 41);
    drafts.push({
      type: "HKQuantityTypeIdentifierBodyMass",
      value: tenths / 10,
      startMs: weighedMs,
      endMs: weighedMs,
    });
  }
  return drafts;
}

/** Mock Apple Health `export.xml` for the synthetic demo profile. Pure and deterministic. */
export function generateDemoExport(clock: HealthClock): string {
  const now = clock.now();
  const nowMs = now.getTime();
  if (Number.isNaN(nowMs)) throw new HealthExportError("invalid-clock");

  const todayMs = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const drafts: Draft[] = [];
  for (let index = 0; index < DEMO_EXPORT_DAYS; index += 1) {
    const dayStartMs = todayMs - (DEMO_EXPORT_DAYS - 1 - index) * DAY_MS;
    drafts.push(...dayDrafts(index, dayStartMs, nowMs));
  }

  const records: HealthRecord[] = [];
  for (const draft of drafts) {
    const built = buildRecord({
      type: draft.type,
      value: draft.value,
      sourceName: DEMO_SOURCE_NAME,
      startDate: new Date(draft.startMs),
      endDate: new Date(draft.endMs),
    });
    if (!built.ok) throw new HealthExportError("invalid-record");
    records.push(built.value);
  }
  records.sort(
    (a, b) => a.startDate.getTime() - b.startDate.getTime() || typeOrder(a.type) - typeOrder(b.type),
  );

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<HealthData locale="en_US">',
    ` <ExportDate value="${formatAppleDate(now)}"/>`,
    ' <Me HKCharacteristicTypeIdentifierDateOfBirth="1994-04-07" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale" HKCharacteristicTypeIdentifierBloodType="HKBloodTypeNotSet" HKCharacteristicTypeIdentifierFitzpatrickSkinType="HKFitzpatrickSkinTypeNotSet" HKCharacteristicTypeIdentifierCardioFitnessMedicationsUse="None"/>',
    ...records.map(formatRecord),
    "</HealthData>",
    "",
  ].join("\n");
}
