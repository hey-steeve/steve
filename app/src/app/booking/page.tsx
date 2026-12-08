import { parseDirectoryFilters, parseDirectorySelections, type DirectoryFilters } from "../../chat/directory-query";
import { bookingSearchLabels } from "../../i18n/booking-search";
import { getLocale, getT } from "../../i18n/server";
import {
  resolvePractitionerSelection, searchBookingPractitioners, type BookingPractitioner, type DirectoryErrorReason,
} from "../../server/booking/practitioners";
import { PractitionerDetail, PractitionerResults, PractitionerSearch } from "../../ui/organisms";
import { FlowTemplate } from "../../ui/templates";
import { EmptyState } from "../../ui/templates/empty-state";
import { BookingCall } from "./booking-call";
import { parseScenario } from "./scenario";

function stringParam(value: string | string[] | undefined) {
  return typeof value === "string" ? value : undefined;
}

function bookingHref(filters: DirectoryFilters | undefined, rpps?: string) {
  const query = new URLSearchParams({ ...(rpps === undefined ? {} : { practitioner: rpps }), ...filters });
  return query.size ? `/booking?${query}` : "/booking";
}

function practitionerView({ rpps, firstName, lastName, specialtyLabel, address, source }: BookingPractitioner) {
  return { id: rpps, name: `${firstName} ${lastName}`, specialty: specialtyLabel, source,
    location: `${address.postalCode} ${address.city}`.trim(), addressLine: address.line };
}

export default async function BookingPage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, t] = await Promise.all([searchParams, getT()]);
  const rpps = stringParam(params?.["practitioner"]);
  const values = {
    specialty: stringParam(params?.["specialty"]),
    postalCode: stringParam(params?.["postalCode"]),
    maxDistanceKm: params?.["maxDistanceKm"] || undefined,
    conventionnement: params?.["conventionnement"] || undefined,
  };
  const filters = parseDirectoryFilters(values);
  const searchHref = bookingHref(filters);
  const title = t("booking.title");
  const step = { total: 2, label: title };
  const directoryError = (reason: DirectoryErrorReason, retryHref: string) => (
    <EmptyState icon="info" title={t(reason === "rate-limited" ? "booking.error.rateLimited" : "booking.error.unavailable")}
      actionHref={retryHref} actionLabel={t("common.retry")} />
  );

  if (rpps !== undefined) {
    const selection = await resolvePractitionerSelection(rpps);
    const scenario = parseScenario(params?.["scenario"]);
    const item = selection.kind === "selected" && selection.practitioner;
    return (
      <main>
        <FlowTemplate title={title} step={{ ...step, current: 2 }} backHref={searchHref} backLabel={t("common.back")}>
          {item && <PractitionerDetail item={practitionerView(item)} phone={item.phone}
            sector={t(`booking.sector.${item.conventionnement ?? "unknown"}`)} />}
          {item && <BookingCall key={`${item.rpps}:${scenario}`} rpps={item.rpps} practitionerName={`${item.firstName} ${item.lastName}`}
            scenario={scenario} searchHref={searchHref} />}
          {selection.kind === "not-found" && <EmptyState icon="search" title={t("booking.notFound")}
            actionHref={searchHref} actionLabel={t("booking.backToSearch")} />}
          {selection.kind === "error" && directoryError(selection.reason, bookingHref(filters, rpps))}
        </FlowTemplate>
      </main>
    );
  }

  const outcome = filters ? await searchBookingPractitioners(filters) : undefined;
  const invalid = outcome?.kind === "invalid" || (!filters && Object.values(values).some((value) => value !== undefined));
  const selections = parseDirectorySelections(values);
  const distance = outcome?.kind === "results" ? new Intl.NumberFormat(await getLocale(), {
    style: "unit", unit: "kilometer", maximumFractionDigits: 1,
  }) : undefined;

  return (
    <main>
      <FlowTemplate title={title} step={{ ...step, current: 1 }} backHref="/" backLabel={t("common.back")}>
        <PractitionerSearch key={JSON.stringify(values)} action="/booking"
          values={{ specialty: values.specialty, postalCode: values.postalCode, ...selections }}
          error={invalid ? t("booking.invalid") : undefined} labels={bookingSearchLabels(t)} />
        {outcome?.kind === "results" && <PractitionerResults label={t("booking.results")} items={outcome.practitioners.map((item) => ({
          ...practitionerView(item), href: bookingHref(filters, item.rpps),
          distance: item.distanceKm === undefined ? undefined : distance?.format(item.distanceKm),
        }))} />}
        {outcome?.kind === "empty" && <EmptyState icon="search" title={t("booking.empty.title")} description={t("booking.empty.description")} />}
        {outcome?.kind === "error" && directoryError(outcome.reason, searchHref)}
      </FlowTemplate>
    </main>
  );
}
