import type { ComponentProps } from "react";
import { CardSurface, IconChip, Tag, Text } from "../atoms";

type StatCardProps = {
  icon: ComponentProps<typeof IconChip>["name"];
  tone: NonNullable<ComponentProps<typeof IconChip>["tone"]>;
  title: string;
  caption: string;
  href?: string;
  badge?: string;
};

export function StatCard({ icon, tone, title, caption, href, badge }: StatCardProps) {
  const Surface = href ? "a" : "div";
  return (
    <Surface className={`ui-stat-card ui-stat-card--${tone}`} href={href} aria-label={href ? `${title} ${caption}` : undefined}>
      <CardSurface>
        <div className="ui-stat-card__icons">
          <IconChip name={icon} tone={tone} />
          {badge && <span role="img" aria-label={caption}><Tag tone={tone}>{badge}</Tag></span>}
        </div>
        <Text variant="label">{title}</Text>
        <Text variant="caption">{caption}</Text>
      </CardSurface>
    </Surface>
  );
}
