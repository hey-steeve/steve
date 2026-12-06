import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Icon, IconChip, Text } from "../atoms";

type ListRowProps = {
  icon: ComponentProps<typeof IconChip>["name"];
  tone: NonNullable<ComponentProps<typeof IconChip>["tone"]>;
  title: string;
  subtitle?: string;
  href?: string;
  children?: ReactNode;
  onClick?: () => void;
};

export function ListRow({ icon, tone, title, subtitle, href, children, onClick }: ListRowProps) {
  const content = (
    <>
      <IconChip name={icon} tone={tone} />
      <span className="ui-list-row__text">
        <Text variant="label">{title}</Text>
        {subtitle?.trim() && <>{" "}<Text variant="caption">{subtitle}</Text></>}
        {children}
      </span>
      <Icon name="chevron-right" />
    </>
  );
  if (href) return <Link className="ui-list-row" href={href} prefetch={false}>{content}</Link>;
  return onClick
    ? <button className="ui-list-row" type="button" onClick={onClick}>{content}</button>
    : <div className="ui-list-row">{content}</div>;
}
