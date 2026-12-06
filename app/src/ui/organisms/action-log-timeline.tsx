import type { ComponentProps } from "react";
import { IconChip, ProvenanceTag, Tag, Text } from "../atoms";
import { EmptyState } from "../molecules";

export type ActionLogTimelineItem = {
  id: string;
  source: ComponentProps<typeof ProvenanceTag>["source"];
  title: string;
  when: string;
  actor?: string;
  detail?: string;
  outcome?: { status: "success" | "failure"; label: string };
  icon?: ComponentProps<typeof IconChip>["name"];
};

type ActionLogTimelineProps = {
  items: readonly ActionLogTimelineItem[];
  label: string;
  empty?: { title: string; description?: string };
};

export function ActionLogTimeline({ items, label, empty }: ActionLogTimelineProps) {
  if (items.length === 0) return empty ? <EmptyState icon="calendar" level={3} {...empty} /> : null;

  return (
    <ol className="ui-action-log" role="list" aria-label={label.trim() || undefined}>
      {items.map(({ id, source, title, when, actor, detail, outcome, icon = "calendar" }) => {
        const action = title.trim();
        const time = when.trim();
        const byline = actor?.trim();
        const description = detail?.trim();
        const outcomeLabel = outcome?.label.trim();
        return (
          <li key={id} data-item-id={id} className="ui-action-log__item">
            <IconChip name={icon} />
            <div className="ui-action-log__body">
              {action && <Text variant="label">{action}</Text>}
              <div className="ui-action-log__row">
                {time && <Text variant="caption">{time}</Text>}
                {byline && <Text variant="caption">{byline}</Text>}
              </div>
              {description && <Text variant="caption">{description}</Text>}
              <div className="ui-action-log__row">
                {outcome && outcomeLabel && <Tag tone={outcome.status === "success" ? "mint" : "peach"}>{outcomeLabel}</Tag>}
                <ProvenanceTag source={source} />
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
