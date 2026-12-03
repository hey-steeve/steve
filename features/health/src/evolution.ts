import type { ImportedRecord } from "./parse-export.ts";
import type { HealthRecordType } from "./records.ts";

export interface EvolutionPeriod {
  readonly from: Date;
  readonly to: Date;
  readonly bucket: "day" | "week";
}

export interface EvolutionPoint {
  readonly start: Date;
  readonly value: number;
  readonly unit: string;
}

const DAY_MS = 86_400_000;
const LB_TO_KG = 0.45359237;
const BODY_MASS: HealthRecordType = "HKQuantityTypeIdentifierBodyMass";

function bucketStart(ms: number, bucket: "day" | "week"): number {
  const day = Math.floor(ms / DAY_MS);
  if (bucket === "day") return day * DAY_MS;
  const sinceMonday = (((day + 3) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  return (day - sinceMonday) * DAY_MS;
}

/**
 * Evolution of one measure over `[from, to)`, in UTC. A record belongs to the bucket of its
 * `startDate`. Steps and kcal are summed. Body mass is the last reading, in kg. Empty buckets are omitted.
 */
export function evolution(
  records: readonly ImportedRecord[],
  type: HealthRecordType,
  period: EvolutionPeriod,
): readonly EvolutionPoint[] {
  const from = period.from.getTime();
  const to = period.to.getTime();
  const buckets = new Map<number, { value: number; at: number; unit: string }>();
  for (const record of records) {
    const at = record.startDate.getTime();
    if (record.type !== type || !(at >= from && at < to)) continue;
    const key = bucketStart(at, period.bucket);
    const current = buckets.get(key);
    if (type === BODY_MASS) {
      if (current !== undefined && current.at > at) continue;
      const kg = record.unit === "lb" ? record.value * LB_TO_KG : record.value;
      buckets.set(key, { value: kg, at, unit: "kg" });
    } else {
      buckets.set(key, { value: (current?.value ?? 0) + record.value, at, unit: record.unit });
    }
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([key, bucket]) => ({ start: new Date(key), value: bucket.value, unit: bucket.unit }));
}
