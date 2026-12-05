import type { ComponentProps } from "react";
import { Icon } from "./icon";

type IconChipProps = ComponentProps<typeof Icon> & {
  tone?: "lavender" | "peach" | "mint";
};

export function IconChip({ tone = "lavender", ...icon }: IconChipProps) {
  return (
    <span className={`ui-icon-chip ui-icon-chip--${tone}`}>
      <Icon {...icon} />
    </span>
  );
}
