import { getT } from "../../i18n/server";
import { DetailTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";

export default async function InboxPage() {
  const t = await getT();
  return (
    <main>
      <DetailTemplate title={t("inbox.title")} backHref="/" backLabel={t("common.back")}>
        <EmptyState icon="mail" title={t("inbox.empty.title")} description={t("inbox.empty.description")} />
      </DetailTemplate>
    </main>
  );
}
