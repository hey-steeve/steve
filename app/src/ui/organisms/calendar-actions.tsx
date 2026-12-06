import type { ComponentProps } from "react";
import { ProvenanceTag, Text } from "../atoms";
import { ListRow } from "../molecules";

type CalendarActionsProps = {
  book: { href: string; title: string; subtitle: string };
  sync: { id: string; label: string; source: ComponentProps<typeof ProvenanceTag>["source"] };
};

export function CalendarActions({ book, sync }: CalendarActionsProps) {
  return (
    <>
      <a className="ui-list-row-link" href={book.href}>
        <ListRow icon="phone" tone="mint" title={book.title} subtitle={book.subtitle} />
      </a>
      <div data-item-id={sync.id}>
        <Text variant="caption">{sync.label}</Text>{" "}
        <ProvenanceTag source={sync.source} />
      </div>
    </>
  );
}
