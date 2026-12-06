import { DocumentRow, EmptyState, type DocumentRowProps } from "../molecules";

type DocumentListProps = {
  items: readonly DocumentRowProps[];
  label: string;
  empty?: { title: string; description?: string };
};

export function DocumentList({ items, label, empty }: DocumentListProps) {
  if (items.length === 0) return empty ? <EmptyState icon="folder" level={3} {...empty} /> : null;

  return (
    <ul className="ui-document-list" role="list" aria-label={label.trim() || undefined}>
      {items.map((item) => (
        <li key={item.document.id}><DocumentRow {...item} /></li>
      ))}
    </ul>
  );
}
