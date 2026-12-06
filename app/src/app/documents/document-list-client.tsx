"use client";

import { useRouter } from "next/navigation";
import { useT } from "../../i18n";
import { DocumentList } from "../../ui/organisms";

export type DocumentListItem = {
  id: string;
  title: string;
  date: string;
  source: "live" | "scripted";
  summary: { id: string; text: string; source: "live" | "scripted" } | null;
};

export function DocumentListClient({ items }: { items: readonly DocumentListItem[] }) {
  const t = useT();
  const router = useRouter();
  const label = t("documents.recent");
  return (
    <DocumentList label={label} items={items.map(({ id, title, date, source, summary }) => ({
      document: { id, title, date, source, onOpen: () => router.push(`/documents/${encodeURIComponent(id)}`) },
      openLabel: t("documents.open").replace("{title}", title),
      headingLevel: 3,
      ...(summary && { summary: { ...summary, label: t("documents.summary.label") } }),
    }))} />
  );
}
