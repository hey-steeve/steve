import type { ComponentProps, ReactNode } from "react";
import { Heading, ProvenanceTag, Text } from "../atoms";

type DeviceTrendsProps = {
  title: string;
  exportInfo?: { caption: string; source: ComponentProps<typeof ProvenanceTag>["source"] } | undefined;
  children?: ReactNode;
};

export function DeviceTrends({ title, exportInfo, children }: DeviceTrendsProps) {
  return (
    <section className="ui-device-trends" aria-label={title}>
      <Heading level={2}>{title}</Heading>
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
