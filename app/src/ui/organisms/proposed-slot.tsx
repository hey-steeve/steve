import type { ComponentProps, ReactNode } from "react";
import { ProvenanceTag, Text } from "../atoms";

export function ProposedSlot({ label, when, who, action, source }: {
  readonly label: string;
  readonly when: string;
  readonly who: string;
  readonly action: ReactNode;
  readonly source?: ComponentProps<typeof ProvenanceTag>["source"];
}) {
  return (
    <section className="ui-proposed-slot" aria-label={label}>
      <Text variant="caption">{label}</Text>
      <Text variant="label">{when}</Text>
      <Text>{who}</Text>
      {source && <div><ProvenanceTag source={source} /></div>}
      {action}
    </section>
  );
}
