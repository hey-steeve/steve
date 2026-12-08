import type { CatalogKey } from "../../i18n";
import { CardSurface, Heading } from "../../ui/atoms";
import {
  ActionLogTimeline, BookingCallButton, BookingCallResult, DeviceTrends, HeroHeader, PillNav, PractitionerDetail, PractitionerResults,
  PractitionerSearch, Sheet, TrendChart, type ActionLogTimelineItem,
} from "../../ui/organisms";

const navItems = [
  { id: "home", href: "#booking-health", icon: "home" },
  { id: "agenda", href: "#booking-history", icon: "calendar" },
  { id: "documents", href: "#health-readings", icon: "folder" },
  { id: "challenges", href: "#gallery-nav-challenges", icon: "trophy" },
] as const;

export function BookingHealthDemos({ t }: { t: (key: CatalogKey) => string }) {
  const bookingLabel = t("gallery.booking.title");
  const practitioner = { id: "gallery-practitioner", name: t("gallery.shell.clinician"),
    specialty: t("gallery.shell.specialty"), location: "69001 Lyon", source: "scripted" } as const;
  const bookings = [
    { id: "booked", source: "live", title: t("gallery.booking.booked"), when: t("gallery.booking.bookedAt"),
      actor: t("gallery.booking.actor"), detail: t("gallery.booking.detail"),
      outcome: { status: "success", label: t("gallery.booking.success") } },
    { id: "failed", source: "live", title: t("gallery.booking.failed"), when: t("gallery.booking.failedAt"),
      outcome: { status: "failure", label: t("gallery.booking.failure") } },
    { id: "requested", source: "scripted", title: t("gallery.booking.requested"), when: t("gallery.booking.requestedAt"), icon: "mail" },
  ] satisfies readonly ActionLogTimelineItem[];
  const points = [
    { id: "oct", value: 40, label: t("gallery.health.october") },
    { id: "nov", value: 38, label: t("gallery.health.november") },
    { id: "dec", value: 44, label: t("gallery.health.december") },
  ] as const;
  const chart = {
    title: t("gallery.health.marker"), unit: t("gallery.health.unit"), chartLabel: t("gallery.health.chart"),
    sourcesLabel: t("gallery.health.sources"),
    sources: [
      { id: "report", title: t("gallery.health.report") },
      { id: "guide", title: t("gallery.health.guide"), publisher: t("gallery.health.publisher"), href: "https://medlineplus.gov/lab-tests/" },
    ],
  } as const;
  const liveChart = {
    ...chart, source: "live", points, latest: { value: String(points[2].value), when: points[2].label },
    directionLabel: t("gallery.health.direction"), referenceLabel: t("gallery.health.reference"),
  } as const;
  const healthTitle = t("gallery.health.title");

  return (
    <>
      <CardSurface>
        <div className="ui-gallery-stack" data-ui-preview="organisms/PractitionerSearch">
          <Heading level={2}>{t("booking.title")}</Heading>
          <PractitionerSearch action="/booking" values={{}} labels={{ specialty: t("booking.specialty"),
            example: t("booking.specialty.example"), postalCode: t("booking.postalCode"), submit: t("booking.search") }} />
          <div data-ui-preview="organisms/PractitionerResults"><PractitionerResults label={t("booking.results")}
            items={[{ ...practitioner, href: "#gallery-practitioner" }]} /></div>
          <div id="gallery-practitioner" data-ui-preview="organisms/PractitionerDetail"><PractitionerDetail
            item={practitioner} sector={t("booking.sector.secteur-1")} /></div>
          <div data-ui-preview="organisms/BookingCallButton"><BookingCallButton label={t("booking.call")} /></div>
          <div data-ui-preview="organisms/BookingCallResult"><BookingCallResult label={t("booking.result.label")}
            timelineLabel={t("booking.call.progress.label")} busy={false} retryLabel={t("booking.result.retry")}
            view={{ title: t("booking.result.confirmed.title"), icon: "calendar", links: [{ href: "/agenda", label: t("booking.result.agenda"), primary: true }],
              items: [{ id: "placed", source: "scripted", title: t("booking.result.step.placed"), when: "" }] }} /></div>
        </div>
      </CardSurface>
      <CardSurface>
        <section id="booking-history" className="ui-gallery-stack" data-ui-preview="organisms/ActionLogTimeline">
          <Heading level={2}>{bookingLabel}</Heading>
          <ActionLogTimeline items={bookings} label={bookingLabel} />
          <ActionLogTimeline items={[]} label={bookingLabel} empty={{ title: t("gallery.booking.empty") }} />
        </section>
      </CardSurface>
      <CardSurface>
        <section id="health-readings" className="ui-gallery-stack" data-ui-preview="organisms/TrendChart">
          <Heading level={2}>{chart.chartLabel}</Heading>
          <TrendChart {...liveChart} id="readings-live" />
          <TrendChart {...chart} id="readings-scripted" source="scripted" points={points} />
          <TrendChart {...chart} id="readings-single" source="live" points={points.slice(-1)} latest={liveChart.latest} />
          <TrendChart {...chart} id="readings-flat" source="live" points={points.map((point) => ({ ...point, value: 44 }))} />
        </section>
      </CardSurface>
      <div data-ui-preview="organisms/DeviceTrends">
        <DeviceTrends title={t("health.device.title")} exportInfo={{ caption: t("health.export.caption"), source: "scripted" }} />
      </div>
      <section id="booking-health" className="ui-gallery-shell ui-gallery-booking-health"
        aria-label={healthTitle} data-ui-preview="compositions/booking-health">
        <HeroHeader title={healthTitle} headingLevel={2} bigNumber={{ value: "1", caption: t("gallery.health.countCaption") }}
          mascot={<img alt="" src="/mascot/bubbles-hd.webp" />} />
        <Sheet>
          <TrendChart {...liveChart} id="composition-readings" />
          <Heading level={3}>{bookingLabel}</Heading>
          <ActionLogTimeline items={bookings.map((item) => ({ ...item, id: `composition-${item.id}` }))} label={bookingLabel} />
        </Sheet>
        <PillNav items={navItems} center={{ href: "#gallery-nav-steve" }} active="home" />
      </section>
    </>
  );
}
