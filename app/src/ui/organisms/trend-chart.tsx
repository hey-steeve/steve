import type { ComponentProps } from "react";
import { CardSurface, Heading, ProvenanceTag, Text } from "../atoms";

export type InsightSource = { id: string; title: string; publisher?: string; href?: string };
type TrendPoint = { id: string; value: number; label: string };
type TrendChartProps = {
  id: string;
  source: ComponentProps<typeof ProvenanceTag>["source"];
  title: string;
  unit?: string;
  latest?: { value: string; when: string };
  points: readonly TrendPoint[];
  directionLabel?: string;
  referenceLabel?: string;
  chartLabel: string;
  sourcesLabel: string;
  sources: readonly [InsightSource, ...InsightSource[]];
  headingLevel?: 2 | 3 | 4;
};

const width = 320;
const height = 128;
const inset = 12;

function plot(points: readonly TrendPoint[]) {
  let min = Infinity;
  let max = -Infinity;
  for (const { value } of points) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  // Halving before subtraction keeps the range finite at opposite numeric extremes.
  const divisor = Number.isFinite(max - min) ? 1 : 2;
  const low = min / divisor;
  const range = max / divisor - low;
  return points.map(({ id, value }, index) => ({
    id,
    x: points.length === 1 ? width / 2 : inset + index / (points.length - 1) * (width - 2 * inset),
    y: range === 0 ? height / 2 : height - inset - (value / divisor - low) / range * (height - 2 * inset),
  }));
}

function externalHref(href?: string) {
  if (!href?.trim()) return undefined;
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function TrendChart({ id, source, title, unit, latest, points, directionLabel, referenceLabel,
  chartLabel, sourcesLabel, sources, headingLevel = 3 }: TrendChartProps) {
  const visibleSources = sources.filter((entry) => entry.title.trim());
  if (visibleSources.length === 0) return null;

  const heading = title.trim();
  const chartName = chartLabel.trim();
  const sourcesName = sourcesLabel.trim();
  const units = unit?.trim();
  const suffix = units ? ` ${units}` : "";
  const value = latest?.value.trim();
  const when = latest?.when.trim();
  const direction = directionLabel?.trim();
  const reference = referenceLabel?.trim();
  const readings = points.filter(({ value }) => Number.isFinite(value));
  const coordinates = plot(readings);

  return (
    <article className="ui-trend-chart" data-item-id={id}>
      <CardSurface>
        <div className="ui-trend-chart__title">
          {heading && <Heading level={headingLevel}>{heading}</Heading>}
          <ProvenanceTag source={source} />
        </div>
        {(value || when) && <div className="ui-trend-chart__latest">
          {value && <Text variant="label">{value}{suffix}</Text>}
          {when && <Text variant="caption">{when}</Text>}
        </div>}
        <svg className="ui-trend-chart__plot" viewBox={`0 0 ${width} ${height}`}
          role="img" aria-label={chartName || undefined} focusable="false">
          {chartName && <title>{chartName}</title>}
          {coordinates.length > 1 && <polyline points={coordinates.map(({ x, y }) => `${x},${y}`).join(" ")} />}
          {coordinates.map(({ id, x, y }) => <circle key={id} cx={x} cy={y} />)}
        </svg>
        <ul className="ui-trend-chart__readings" role="list">
          {readings.map(({ id, label, value }) => (
            <li key={id}><Text variant="caption">{label.trim() && `${label.trim()}: `}{value}{suffix}</Text></li>
          ))}
        </ul>
        {direction && <Text variant="caption">{direction}</Text>}
        {reference && <blockquote className="ui-trend-chart__reference"><Text variant="caption">{reference}</Text></blockquote>}
        <div className="ui-trend-chart__sources">
          {sourcesName && <Text variant="label">{sourcesName}</Text>}
          <ul role="list" aria-label={sourcesName || undefined}>
            {visibleSources.map(({ id, title, publisher, href }) => {
              const name = title.trim();
              const link = externalHref(href);
              const publisherName = publisher?.trim();
              return <li key={id}>
                {link ? <a href={link} rel="noopener noreferrer" target="_blank">{name}</a> : <Text>{name}</Text>}
                {publisherName && <Text variant="caption">{publisherName}</Text>}
              </li>;
            })}
          </ul>
        </div>
      </CardSurface>
    </article>
  );
}
