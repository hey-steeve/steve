import type { ComponentProps, ReactNode } from "react";
import { Heading, ProvenanceTag, Text } from "../atoms";
import { ListRow } from "../molecules";

type DeviceTrendsProps = {
  title: string;
  exportInfo?: { caption: string; source: ComponentProps<typeof ProvenanceTag>["source"] } | undefined;
  action?: { title: string; href: string } | undefined;
  children?: ReactNode;
};

export function DeviceTrends({ title, exportInfo, action, children }: DeviceTrendsProps) {
  return (
    <section className="ui-device-trends" aria-label={title}>
      <Heading level={2}>{title}</Heading>
      {action && <ListRow icon="transcript" tone="lavender" {...action} />}
      {exportInfo && (
        <p className="ui-device-trends__export">
          <Text variant="caption">{exportInfo.caption}</Text>
          <ProvenanceTag source={exportInfo.source} />
        </p>
      )}
      {children}
    </section>
  );
}
