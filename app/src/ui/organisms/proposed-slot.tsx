import type { ReactNode } from "react";
import { Text } from "../atoms";

export function ProposedSlot({ label, when, who, action }: {
  readonly label: string;
  readonly when: string;
  readonly who: string;
  readonly action: ReactNode;
}) {
  return (
    <section className="ui-proposed-slot" aria-label={label}>
      <Text variant="caption">{label}</Text>
      <Text variant="label">{when}</Text>
      <Text>{who}</Text>
      {action}
    </section>
  );
}
