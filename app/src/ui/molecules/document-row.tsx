import type { ComponentProps } from "react";
import { Button, Heading, IconChip, ProvenanceTag, Text } from "../atoms";

type Source = ComponentProps<typeof ProvenanceTag>["source"];
type DocumentDetails = {
  id: string;
  title: string;
  date: string;
  source: Source;
  icon?: ComponentProps<typeof IconChip>["name"];
  tone?: ComponentProps<typeof IconChip>["tone"];
};

export type DocumentRowProps = {
  summary?: { id: string; text: string; label: string; source: Source };
  headingLevel?: ComponentProps<typeof Heading>["level"];
} & (
  | { document: DocumentDetails & { onOpen?: () => void }; openLabel: string }
  | { document: DocumentDetails & { onOpen?: never }; openLabel?: never }
);

export function DocumentRow({ document, summary, openLabel, headingLevel = 3 }: DocumentRowProps) {
  const { id, title, date, source, icon = "folder", tone = "lavender", onOpen } = document;
  const openName = openLabel?.trim();
  return (
    <article className="ui-document-row">
      <div className="ui-document-row__document" data-item-id={id}>
        <IconChip name={icon} tone={tone} />
        <div>
          {title.trim() && <Heading level={headingLevel}>{title}</Heading>}
          {date.trim() && <Text variant="caption">{date}</Text>}{" "}
          <ProvenanceTag source={source} />
        </div>
        {onOpen && openName && (
          <Button className="ui-document-row__open" variant="secondary" trailingIcon="arrow-right"
            aria-label={openName} onClick={onOpen} />
        )}
      </div>
      {summary && summary.text.trim() && (
        <div className="ui-document-row__summary" data-item-id={summary.id}>
          {summary.label.trim() && <Text variant="label">{summary.label}</Text>}{" "}
          <Text>{summary.text}</Text>{" "}
          <ProvenanceTag source={summary.source} />
        </div>
      )}
    </article>
  );
}
