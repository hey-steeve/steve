import { getLocale, getT } from "../../i18n/server";
import { readDocumentList } from "../../server/documents/documents-read";
import { getDemoRuntime } from "../../server/demo/demo-runtime";
import { TabTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";
import { AppNav } from "../app-nav";
import { DocumentListClient } from "./document-list-client";
import { documentDate } from "./format";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  const [locale, t] = await Promise.all([getLocale(), getT()]);
  const read = await readDocumentList(getDemoRuntime()).catch(() => ({ status: "error" }) as const);
  const count = read.status === "ok" ? read.count : 0;
  const title = t("nav.documents");
  const hero = {
    title,
    date: t("documents.vault"),
    ...(read.status === "ok" && {
      bigNumber: { value: new Intl.NumberFormat(locale).format(count), caption: t(count === 1 ? "documents.count.one" : "documents.count.many") },
      mascot: <img src="/mascot/documents.webp" alt="" />,
    }),
  };
  return (
    <main>
      <TabTemplate hero={hero} sheetLabel={t("documents.recent")} nav={<AppNav current="/documents" />}>
        {read.status === "error" && <EmptyState icon="info" level={2} title={t("documents.error")} />}
        {read.status === "ok" && count === 0 && (
          <EmptyState icon="folder" level={2} title={t("documents.empty.title")} description={t("documents.empty.description")} />
        )}
        {read.status === "ok" && count > 0 && (
          <>
            <h2 className="ui-heading">{t("documents.recent")}</h2>
            <DocumentListClient items={read.items.map(({ document, storedAt, summary }) => ({
              id: document.id,
              title: document.name,
              date: documentDate(locale, storedAt),
              source: document.source,
              summary: summary && { id: summary.id, text: summary.text, source: summary.source },
            }))} />
          </>
        )}
      </TabTemplate>
    </main>
  );
}
