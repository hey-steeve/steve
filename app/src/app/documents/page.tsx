import { getT } from "../../i18n/server";
import { TabTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";
import { AppNav } from "../app-nav";

export default async function DocumentsPage() {
  const t = await getT();
  return (
    <main>
      <TabTemplate nav={<AppNav current="/documents" />}>
        <EmptyState icon="folder" level={1} title={t("documents.empty.title")} description={t("documents.empty.description")} />
      </TabTemplate>
    </main>
  );
}
