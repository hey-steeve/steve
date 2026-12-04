import { parseObservation } from "@steve/shared";
import type {
  ActionLogWriter,
  Observation,
  ObservationFlag,
  ParseResult,
} from "@steve/shared";
import { possibleReadingTexts } from "./readings.ts";
import { explainerByCode } from "./sources.ts";
import type { BiomarkerSynthesis, Claim, Provenance } from "./sources.ts";
import { orderSeries, trendDirection } from "./trend.ts";

const flagLabel: Readonly<Record<ObservationFlag, string>> = {
  H: "high",
  L: "low",
  N: "normal",
};

const SUBJECT_ID = "biomarker-synthesis";

function isoDate(effectiveAt: string): string {
  return effectiveAt.slice(0, 10);
}

function reading(o: Observation): string {
  return `${o.value} ${o.unit} on ${isoDate(o.effectiveAt)}`;
}

function rangeText(o: Observation): string {
  const { low, high, text } = o.referenceRange;
  const parts: string[] = [];
  if (low !== undefined && high !== undefined) {
    parts.push(`${low} to ${high} ${o.unit}`);
  } else if (low !== undefined) {
    parts.push(`low limit ${low} ${o.unit}`);
  } else if (high !== undefined) {
    parts.push(`high limit ${high} ${o.unit}`);
  }
  if (text !== undefined) parts.push(`lab note: ${text}`);
  return `Lab reference range: ${parts.join(", ")}. Lab flag: ${flagLabel[o.flag]}.`;
}

function trendText(ordered: readonly Observation[]): string {
  const first = ordered[0];
  const last = ordered.at(-1);
  if (first === undefined || last === undefined) return "";
  const direction = trendDirection(ordered);
  if (direction === "first-reading") {
    return "Trend: first reading, no earlier value to compare.";
  }
  if (direction === "stable") {
    return `Trend: stable, ${reading(first)} and ${reading(last)}.`;
  }
  return `Trend: ${direction}, from ${reading(first)} to ${reading(last)}.`;
}

function synthesizeSeries(series: readonly Observation[]): BiomarkerSynthesis {
  const ordered = orderSeries(series);
  const latest = ordered.at(-1) ?? series[0];
  if (latest === undefined) throw new Error("insights: empty series");
  const lab: Provenance = ["lab-report"];
  const explainer = explainerByCode.get(latest.code);
  // No explainer: the lab report does not state the general readings, so omit them.
  const possibleReadings: Claim[] =
    explainer === undefined
      ? []
      : possibleReadingTexts[latest.flag].map((text) => ({
          text,
          sources: [explainer, "lab-report"],
        }));
  return {
    code: latest.code,
    unit: latest.unit,
    value: { text: `Latest value: ${reading(latest)}.`, sources: lab },
    referenceRange: { text: rangeText(latest), sources: lab },
    trend: { text: trendText(ordered), sources: lab },
    possibleReadings,
  };
}

/** One synthesis per code, in order of first appearance. Input is validated, not trusted. */
export function buildBiomarkerSynthesis(
  observations: readonly unknown[],
): ParseResult<readonly BiomarkerSynthesis[]> {
  const byCode = new Map<string, Observation[]>();
  for (const [index, input] of observations.entries()) {
    const parsed = parseObservation(input);
    if (!parsed.ok) {
      return {
        ok: false,
        error: {
          kind: "invalid",
          issues: parsed.error.issues.map((i) => ({
            path: `[${index}]${i.path === "" ? "" : `.${i.path}`}`,
            message: i.message,
          })),
        },
      };
    }
    const list = byCode.get(parsed.value.code) ?? [];
    list.push(parsed.value);
    byCode.set(parsed.value.code, list);
  }
  return {
    ok: true,
    value: [...byCode.values()].map((series) => synthesizeSeries(series)),
  };
}

export type SynthesisResult = {
  readonly syntheses: readonly BiomarkerSynthesis[];
  /** False when the action log append failed. The synthesis is still returned. */
  readonly logged: boolean;
};

export type SynthesisOptions = {
  readonly actionLog: ActionLogWriter;
  readonly clock: { readonly now: () => Date };
};

export async function synthesizeBiomarkers(
  observations: readonly unknown[],
  options: SynthesisOptions,
): Promise<ParseResult<SynthesisResult>> {
  const built = buildBiomarkerSynthesis(observations);
  if (!built.ok) return built;
  let logged = false;
  try {
    const appended = await options.actionLog.append({
      actor: { kind: "steve" },
      action: "synthesis",
      at: options.clock.now().toISOString(),
      outcome: {
        status: "success",
        detail: `biomarkers=${built.value.length}`,
      },
      subject: { kind: "synthesis", id: SUBJECT_ID },
    });
    logged = appended.ok;
  } catch {
    logged = false;
  }
  return { ok: true, value: { syntheses: built.value, logged } };
}
