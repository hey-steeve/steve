import type { ComponentProps } from "react";
import { Icon, IconChip, Text } from "../atoms";

type ListRowProps = {
  icon: ComponentProps<typeof IconChip>["name"];
  tone: NonNullable<ComponentProps<typeof IconChip>["tone"]>;
  title: string;
  subtitle?: string;
  onClick?: () => void;
};

export function ListRow({ icon, tone, title, subtitle, onClick }: ListRowProps) {
  const content = (
    <>
      <IconChip name={icon} tone={tone} />
      <span className="ui-list-row__text">
        <Text variant="label">{title}</Text>
        {subtitle?.trim() && <>{" "}<Text variant="caption">{subtitle}</Text></>}
      </span>
      <Icon name="chevron-right" />
    </>
  );
  return onClick
    ? <button className="ui-list-row" type="button" onClick={onClick}>{content}</button>
    : <div className="ui-list-row">{content}</div>;
}
