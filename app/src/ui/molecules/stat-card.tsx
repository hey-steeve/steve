import type { ComponentProps } from "react";
import { CardSurface, IconChip, Text } from "../atoms";

type StatCardProps = {
  icon: ComponentProps<typeof IconChip>["name"];
  tone: NonNullable<ComponentProps<typeof IconChip>["tone"]>;
  title: string;
  caption: string;
};

export function StatCard({ icon, tone, title, caption }: StatCardProps) {
  return (
    <div className={`ui-stat-card ui-stat-card--${tone}`}>
      <CardSurface>
        <IconChip name={icon} tone={tone} />
        <Text variant="label">{title}</Text>
        <Text variant="caption">{caption}</Text>
      </CardSurface>
    </div>
  );
}
