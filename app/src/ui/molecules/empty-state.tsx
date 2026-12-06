import type { ComponentProps } from "react";
import { Button, Heading, IconChip, Text } from "../atoms";

type EmptyStateProps = {
  icon: ComponentProps<typeof IconChip>["name"];
  title: string;
  description?: string;
  level?: ComponentProps<typeof Heading>["level"];
  actionLabel?: string;
  onAction?: () => void;
};

export function EmptyState({ icon, title, description, level = 2, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="ui-empty-state">
      <IconChip name={icon} />
      {title.trim() && <Heading level={level}>{title.trim()}</Heading>}
      {description?.trim() && <Text>{description.trim()}</Text>}
      {actionLabel?.trim() && onAction && <Button onClick={onAction}>{actionLabel}</Button>}
    </div>
  );
}
