import type { ComponentProps } from "react";
import { Button, Heading, IconChip, ProvenanceTag, Text } from "../atoms";
import { ActionLogTimeline, type ActionLogTimelineItem } from "./action-log-timeline";

type Link = { href: string; label: string; primary?: boolean };

/** Live region for the scripted booking call: progress rows while pending, then the outcome. */
export function BookingCallResult({ label, timelineLabel, busy, view, retryLabel, onRetry }: {
  label: string;
  timelineLabel: string;
  busy: boolean;
  view: {
    title: string; description?: string; icon: ComponentProps<typeof IconChip>["name"];
    items: readonly ActionLogTimelineItem[]; links: readonly Link[];
    source?: "live" | "scripted" | undefined;
  };
  retryLabel: string;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <section className="ui-empty-state" aria-label={label} aria-live="polite" aria-busy={busy}>
      <IconChip name={view.icon} />
      <Heading level={2}>{view.title}</Heading>
      {view.description && <Text>{view.description}</Text>}
      {view.source && view.items.length === 0 && <ProvenanceTag source={view.source} />}
      <ActionLogTimeline items={view.items} label={timelineLabel} />
      {onRetry && !busy && <Button variant="secondary" onClick={onRetry}>{retryLabel}</Button>}
      {!busy && view.links.map(({ href, label: text, primary }) => (
        <a key={href} className={`ui-button ui-button--${primary ? "primary" : "secondary"}`} href={href}>{text}</a>
      ))}
    </section>
  );
}
