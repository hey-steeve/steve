import { getLocale, getT } from "../../i18n/server";
import { dateTimeLocales } from "../../i18n/config";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import { readInboxView } from "../../server/inbox/inbox-read.ts";
import { DocumentList, HeroHeader } from "../../ui/organisms";
import { DetailTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";
import type { InboxData } from "./inbox-data";
import { InboxList } from "./inbox-list";

export const dynamic = "force-dynamic";

const failed: InboxData = { pending: { status: "error" }, received: { status: "error" } };

export default async function InboxPage() {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  let data: InboxData;
  try {
    data = await readInboxView(getDemoRuntime());
  } catch {
    data = failed;
  }
  const { pending, received } = data;
  const nothing = pending.status === "ok" && pending.items.length === 0 && received.status === "ok" && received.items.length === 0;
  const stored = new Intl.DateTimeFormat(dateTimeLocales[locale], { day: "numeric", month: "short", timeZone: "Europe/Paris" });
  const receivedLabel = t("inbox.received.title");
  // Fixed slots: InboxList keeps its place in the tree, so its settled lines survive revalidation.
  const empty = nothing
    ? <EmptyState icon="mail" title={t("inbox.empty.title")} description={t("inbox.empty.description")} />
    : <EmptyState icon="mail" level={3} title={t("inbox.pending.empty.title")} description={t("inbox.pending.empty.description")} />;

  return (
    <main>
      <DetailTemplate title={t("inbox.title")} backHref="/" backLabel={t("common.back")}>
        {pending.status === "ok" && !nothing && (
          <HeroHeader title="" bigNumber={{
            value: new Intl.NumberFormat(dateTimeLocales[locale]).format(pending.count),
            caption: t(pending.count === 1 ? "inbox.count.one" : "inbox.count.other"),
          }} />
        )}
        {!nothing && <h2 className="ui-heading">{t("inbox.pending.title")}</h2>}
        {pending.status === "ok" ? (
          <InboxList items={pending.items} empty={empty} />
        ) : (
          <EmptyState icon="info" level={3} title={t("inbox.pending.error.title")} description={t("inbox.pending.error.description")} />
        )}
        {!nothing && <h2 className="ui-heading">{receivedLabel}</h2>}
        {!nothing && (received.status === "ok" ? (
          <DocumentList label={receivedLabel}
            empty={{ title: t("inbox.received.empty.title"), description: t("inbox.received.empty.description") }}
            items={received.items.map((item) => ({
              document: { id: item.id, title: item.title, date: stored.format(new Date(item.storedAt)), source: item.source },
            }))} />
        ) : (
          <EmptyState icon="info" level={3} title={t("inbox.received.error.title")} description={t("inbox.received.error.description")} />
        ))}
      </DetailTemplate>
    </main>
  );
}
