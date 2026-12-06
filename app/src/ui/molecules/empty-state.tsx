import type { ComponentProps } from "react";
import { Button, Heading, IconChip, Text } from "../atoms";

type EmptyStateProps = {
  icon: ComponentProps<typeof IconChip>["name"];
  title: string;
  description?: string;
  level?: ComponentProps<typeof Heading>["level"];
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
};

export function EmptyState({ icon, title, description, level = 2, actionLabel, actionHref, onAction }: EmptyStateProps) {
  return (
    <div className="ui-empty-state">
      <IconChip name={icon} />
      {title.trim() && <Heading level={level}>{title.trim()}</Heading>}
      {description?.trim() && <Text>{description.trim()}</Text>}
      {actionLabel?.trim() && (actionHref
        ? <a className="ui-button ui-button--secondary" href={actionHref}>{actionLabel}</a>
        : onAction && <Button onClick={onAction}>{actionLabel}</Button>)}
    </div>
  );
}
