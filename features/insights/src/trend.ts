import type { Observation } from "@steve/shared";

export type TrendDirection = "first-reading" | "rising" | "falling" | "stable";

/** Oldest first. Ties keep input order. Only readings in the latest unit count. */
export function orderSeries(
  series: readonly Observation[],
): readonly Observation[] {
  const sorted = [...series].sort(
    (a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt),
  );
  const unit = sorted.at(-1)?.unit;
  return sorted.filter((o) => o.unit === unit);
}

/** First against last value, plain number comparison. No interpretation. */
export function trendDirection(
  ordered: readonly Observation[],
): TrendDirection {
  const first = ordered[0];
  const last = ordered.at(-1);
  if (first === undefined || last === undefined || ordered.length < 2) {
    return "first-reading";
  }
  if (last.value > first.value) return "rising";
  if (last.value < first.value) return "falling";
  return "stable";
}
