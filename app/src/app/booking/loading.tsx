import { getT } from "../../i18n/server";
import { EmptyState } from "../../ui/templates/empty-state";

export default async function BookingLoading() {
  const t = await getT();
  return <main><div role="status"><EmptyState icon="clock" level={1} title={t("common.loading")} /></div></main>;
}
