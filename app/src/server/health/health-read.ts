import "server-only";
import { DEMO_EXPORT_DAYS, DEMO_SOURCE_NAME, evolution, generateDemoExport, parseHealthExport,
  type EvolutionPeriod, type EvolutionPoint } from "@steve/health";
import type { DemoRuntime } from "../demo/demo-runtime.ts";
import { scripted, type Sourced } from "../view-models/provenance.ts";

const measures = [
  { id: "weight", type: "HKQuantityTypeIdentifierBodyMass" },
  { id: "steps", type: "HKQuantityTypeIdentifierStepCount" },
  { id: "energy", type: "HKQuantityTypeIdentifierActiveEnergyBurned" },
] as const;

type DeviceTrend = Sourced<{
  readonly id: (typeof measures)[number]["id"];
  readonly points: readonly [EvolutionPoint, ...EvolutionPoint[]];
}>;

export type HealthView =
  | { readonly status: "ok"; readonly items: readonly DeviceTrend[]; readonly export: Sourced<{ readonly publisher: string }> }
  | { readonly status: "empty" | "error" };

export async function readHealthView(demo: Pick<DemoRuntime, "now">): Promise<HealthView> {
  try {
    const now = await demo.now();
    const parsed = parseHealthExport(generateDemoExport({ now: () => now }));
    if (!parsed.ok) return { status: "error" };

    // Both the demo export and evolution use UTC days. Include the current day in the window.
    const to = new Date(now);
    to.setUTCHours(24, 0, 0, 0);
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - DEMO_EXPORT_DAYS);
    const period: EvolutionPeriod = { from, to, bucket: "day" };
    const items = measures.flatMap(({ id, type }) => {
      const [first, ...rest] = evolution(parsed.value, type, period).filter(({ value }) => Number.isFinite(value));
      return first === undefined ? [] : [scripted({ id, points: [first, ...rest] as const })];
    });
    return items.length === 0
      ? { status: "empty" }
      : { status: "ok", items, export: scripted({ publisher: DEMO_SOURCE_NAME }) };
  } catch {
    return { status: "error" };
  }
}
