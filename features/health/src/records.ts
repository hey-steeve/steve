export const HEALTH_RECORD_LIST = [
  { type: "HKQuantityTypeIdentifierBodyMass", unit: "kg" },
  { type: "HKQuantityTypeIdentifierStepCount", unit: "count" },
  { type: "HKQuantityTypeIdentifierActiveEnergyBurned", unit: "kcal" },
] as const;

export type HealthRecordType = (typeof HEALTH_RECORD_LIST)[number]["type"];

export type HealthRecordUnit<T extends HealthRecordType = HealthRecordType> = Extract<
  (typeof HEALTH_RECORD_LIST)[number],
  { readonly type: T }
>["unit"];

export type HealthRecord = {
  readonly [T in HealthRecordType]: {
    readonly type: T;
    readonly unit: HealthRecordUnit<T>;
    readonly value: number;
    readonly sourceName: string;
    readonly startDate: Date;
    readonly endDate: Date;
  };
}[HealthRecordType];

export interface HealthRecordInput {
  readonly type: string;
  readonly value: number;
  readonly sourceName: string;
  readonly startDate: Date;
  readonly endDate: Date;
}

export type HealthRecordResult =
  | { readonly ok: true; readonly value: HealthRecord }
  | { readonly ok: false; readonly error: "unknown-type" | "invalid-date" | "invalid-value" };

export function typeOrder(type: HealthRecordType): number {
  return HEALTH_RECORD_LIST.findIndex((entry) => entry.type === type);
}

/** The only way to build a record. The unit comes from the closed list. */
export function buildRecord(input: HealthRecordInput): HealthRecordResult {
  const entry = HEALTH_RECORD_LIST.find((candidate) => candidate.type === input.type);
  if (entry === undefined) return { ok: false, error: "unknown-type" };
  if (!Number.isFinite(input.value)) return { ok: false, error: "invalid-value" };
  if (Number.isNaN(input.startDate.getTime()) || Number.isNaN(input.endDate.getTime())) {
    return { ok: false, error: "invalid-date" };
  }
  if (input.endDate.getTime() < input.startDate.getTime()) {
    return { ok: false, error: "invalid-date" };
  }
  return {
    ok: true,
    value: {
      ...entry,
      value: input.value,
      sourceName: input.sourceName,
      startDate: input.startDate,
      endDate: input.endDate,
    },
  };
}
