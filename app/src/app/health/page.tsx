import { dateTimeLocales } from "../../i18n/config";
import { getLocale, getT } from "../../i18n/server";
import { demoModeOn } from "../../server/demo/demo-mode";
import { getDemoRuntime } from "../../server/demo/demo-runtime.ts";
import { readHealthView, type HealthView } from "../../server/health/health-read.ts";
import { DeviceTrends, TrendChart } from "../../ui/organisms";
import { DetailTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";
import { steveHrefFor } from "../tabs";

export const dynamic = "force-dynamic";

async function getHealthView(): Promise<HealthView> {
  try {
    return await readHealthView(getDemoRuntime());
  } catch {
    return { status: "error" };
  }
}

export default async function HealthPage() {
  const [t, locale, data] = await Promise.all([getT(), getLocale(), getHealthView()]);
  const tag = dateTimeLocales[locale];
  const date = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "Europe/Paris" });
  const number = new Intl.NumberFormat(tag);
  const exportInfo = data.status === "ok" ? { ...data.export, caption: t("health.export.caption") } : undefined;

  return (
    <main>
      <DetailTemplate title={t("health.title")} backHref="/" backLabel={t("common.back")}>
        <DeviceTrends title={t("health.device.title")} exportInfo={exportInfo}
          action={demoModeOn() ? { title: t("nav.steve"), href: steveHrefFor("lab") } : undefined}>
          {data.status === "ok" ? data.items.map(({ id, source, points }) => {
            const first = points[0];
            const latest = points.at(-1) ?? first;
            const direction = latest.value > first.value ? "higher" : latest.value < first.value ? "lower" : "equal";
            const value = number.format(latest.value);
            return (
              <TrendChart key={id} id={id} source={source} title={t(`health.measure.${id}`)}
                unit={id === "steps" ? t("health.unit.steps") : latest.unit}
                latest={{ value, when: t("health.latest").replace("{date}", date.format(latest.start)) }}
                points={points.map((point) => ({ id: point.start.toISOString(), value: point.value, label: date.format(point.start) }))}
                {...(points.length >= 2 && {
                  directionLabel: t(`health.direction.${direction}`).replace("{latest}", value).replace("{first}", number.format(first.value)),
                })}
                chartLabel={t(`health.chart.${id}`)} sourcesLabel={t("health.sources")}
                sources={[{ id: "apple-health-export", title: t("health.source.export"), publisher: data.export.publisher }]} />
            );
          }) : (
            <EmptyState icon="info" level={3} title={t(data.status === "empty" ? "health.empty.title" : "health.error.title")} />
          )}
        </DeviceTrends>
      </DetailTemplate>
    </main>
  );
}
