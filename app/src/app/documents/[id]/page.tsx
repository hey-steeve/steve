import { notFound } from "next/navigation";
import { getLocale, getT } from "../../../i18n/server";
import { getDemoRuntime } from "../../../server/demo/demo-runtime";
import { readDocumentDetail } from "../../../server/documents/documents-read";
import { readSendRecipients } from "../../../server/documents/send-recipients-read";
import { DocumentSections } from "../../../ui/organisms";
import { DetailTemplate } from "../../../ui/templates";
import { EmptyState } from "../../../ui/templates/empty-state";
import { documentDate, documentSize } from "../format";
import { DocumentSendFlow } from "./document-send";

export const dynamic = "force-dynamic";

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [locale, t, { id }] = await Promise.all([getLocale(), getT(), params]);
  const demo = getDemoRuntime();
  const [read, recipients] = await Promise.all([
    readDocumentDetail(demo, id).catch(() => ({ status: "error" }) as const),
    readSendRecipients(demo),
  ]);
  if (read.status === "not-found") notFound();
  const back = { backHref: "/documents", backLabel: t("common.back") };
  if (read.status === "error") {
    return (
      <main>
        <DetailTemplate title={t("nav.documents")} {...back}>
          <EmptyState icon="info" level={2} title={t("documents.detail.error")} />
        </DetailTemplate>
      </main>
    );
  }
  const { document, summary } = read;
  return (
    <main>
      <DetailTemplate title={document.name} {...back}>
        <p className="ui-text ui-text--caption">{documentDate(locale, document.storedAt)} · {documentSize(locale, t, document.sizeBytes)}</p>
        <DocumentSections sections={[
          summary
            ? { id: summary.id, heading: t("documents.summary.label"), text: summary.text, source: summary.source }
            : { id: `summary-${document.id}`, heading: t("documents.summary.label"), text: t("documents.summary.none"), source: "live" },
          { id: document.id, heading: t("documents.content.label"), text: document.text, source: document.source },
        ]} />
        {recipients.length > 0 && <DocumentSendFlow documentId={document.id} documentName={document.name} recipients={recipients} />}
      </DetailTemplate>
    </main>
  );
}
