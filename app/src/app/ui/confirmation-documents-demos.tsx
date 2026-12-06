"use client";

import { useT } from "../../i18n";
import { CardSurface, Heading } from "../../ui/atoms";
import { DocumentRow, type DocumentRowProps } from "../../ui/molecules";
import { ConfirmationCard, DocumentList, DocumentSections, DocumentSend, HeroHeader, PillNav, Sheet } from "../../ui/organisms";

const items = [
  { id: "home", href: "#shell", icon: "home" },
  { id: "agenda", href: "#shell-agenda", icon: "calendar" },
  { id: "documents", href: "#gallery-documents", icon: "folder" },
  { id: "challenges", href: "#gallery-nav-challenges", icon: "trophy" },
] as const;
const center = { href: "#gallery-nav-steve" };
const kinds = ["report", "prescription", "receipt"] as const;

function demoAction() {}

export function ConfirmationDocumentsDemos() {
  const t = useT();
  const confirmation = {
    status: t("gallery.inbox.status"), received: t("gallery.inbox.received"),
    name: t("gallery.shell.clinician"), subtitle: t("gallery.shell.specialty"),
    proposed: { label: t("gallery.inbox.proposed"), value: t("gallery.inbox.proposedTime") },
    note: t("gallery.inbox.note"), confirmLabel: t("gallery.confirm.confirm"), declineLabel: t("gallery.inbox.ignore"),
    onConfirm: demoAction, onDecline: demoAction,
  };
  const reason = t("gallery.inbox.reason");
  const linked = { label: t("gallery.inbox.linked"), title: confirmation.name,
    when: `${t("gallery.time.date")} · ${t("gallery.time.morning")}` };
  const recent = t("gallery.documents.recent");
  const empty = { title: t("gallery.empty.title"), description: t("gallery.empty.description") };

  function row(prefix: string, kind: (typeof kinds)[number], withSummary = true, source: DocumentRowProps["document"]["source"] = "live"): DocumentRowProps {
    const id = `${prefix}-${kind}`;
    return {
      document: {
        id, title: t(`gallery.documents.${kind}.title`), date: t(`gallery.documents.${kind}.date`),
        source, tone: kind === "receipt" ? "peach" : "lavender", onOpen: demoAction,
      },
      openLabel: t(`gallery.documents.${kind}.open`),
      ...(withSummary && { summary: {
        id: `${id}-summary`, label: t("gallery.documents.summary"), text: t(`gallery.documents.${kind}.summary`), source: "scripted" as const,
      } }),
    };
  }

  return (
    <>
      <CardSurface>
        <Heading level={2}>{t("gallery.inbox.cards")}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/ConfirmationCard">
          <ConfirmationCard {...confirmation} id="confirmation-default" source="live" />
          <ConfirmationCard {...confirmation} id="confirmation-reason" source="scripted" reason={reason} />
          <ConfirmationCard {...confirmation} id="confirmation-linked" source="live" linked={linked} />
          <ConfirmationCard {...confirmation} id="confirmation-loading" source="scripted" loading />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{t("gallery.documents.rows")}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="molecules/DocumentRow">
          <DocumentRow {...row("row", "report")} />
          <DocumentRow {...row("row", "prescription", false)} />
          <DocumentRow {...row("row", "receipt", false, "scripted")} />
        </div>
      </CardSurface>
      <CardSurface>
        <Heading level={2}>{recent}</Heading>
        <div className="ui-gallery-stack" data-ui-preview="organisms/DocumentList">
          <DocumentList label={recent} items={kinds.map((kind) => row("list", kind))} />
          <DocumentList label={recent} items={[]} empty={empty} />
        </div>
      </CardSurface>
      <CardSurface>
        <div className="ui-gallery-stack" data-ui-preview="organisms/DocumentSections">
          <DocumentSections sections={[{ id: "sections-summary", heading: t("gallery.documents.summary"),
            text: t("gallery.documents.report.summary"), source: "scripted" }]} />
        </div>
      </CardSurface>
      <CardSurface>
        <div className="ui-gallery-stack" data-ui-preview="organisms/DocumentSend">
          <DocumentSend
            labels={{
              title: t("documents.send.title"), recipients: t("documents.send.recipients"), next: t("documents.send.next"),
              confirmTitle: t("documents.send.confirm.title"), document: t("documents.send.document"), recipient: t("documents.send.recipient"),
              warning: t("documents.send.warning"), confirm: t("documents.send.confirm"), cancel: t("documents.send.cancel"), retry: t("common.retry"),
            }}
            documentName={t("gallery.documents.report.title")} recipients={[{ id: "gallery-a", label: t("documents.send.recipient") }]}
            step="confirm" selectedId="gallery-a" pending={false} resultRef={null} onSelect={() => undefined} onNext={() => undefined}
            onConfirm={() => undefined} onCancel={() => undefined} onRetry={() => undefined}
            result={{ title: t("documents.send.sent"), source: "scripted" }} />
        </div>
      </CardSurface>
      <div className="ui-gallery-shell" data-ui-preview="compositions/confirmations">
        <HeroHeader headingLevel={2} title={t("gallery.stat.inbox")} date={t("gallery.hero.date")}
          bigNumber={{ value: String(1), caption: t("gallery.inbox.caption") }} mascot={<img alt="" src="/mascot/mailbox.webp" />} />
        <Sheet><ConfirmationCard {...confirmation} id="inbox-confirmation" source="scripted" reason={reason} /></Sheet>
        <PillNav items={items} center={center} active={undefined} />
      </div>
      <div className="ui-gallery-shell" id="gallery-documents" data-ui-preview="compositions/documents">
        <HeroHeader headingLevel={2} title={t("gallery.stat.documents")}
          bigNumber={{ value: String(kinds.length), caption: t("gallery.documents.caption") }} mascot={<img alt="" src="/mascot/documents.webp" />} />
        <Sheet label={recent}>
          <Heading level={3}>{recent}</Heading>
          <DocumentList label={recent} items={kinds.map((kind) => ({ ...row("documents", kind), headingLevel: 4 }))} />
        </Sheet>
        <PillNav items={items} center={center} active="documents" />
      </div>
    </>
  );
}
