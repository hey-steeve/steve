import type { Practitioner } from "@steve/shared";
import Link from "next/link";
import type { DirectoryFilters } from "../../chat/directory-query";
import { useLocale, useT } from "../../i18n";
import { DirectoryResults } from "../../ui/organisms";

export function DirectoryWidget({ filters, practitioners, demo, onRefine }: {
  readonly filters: DirectoryFilters;
  readonly practitioners: readonly Practitioner[];
  readonly demo: boolean;
  readonly onRefine?: (() => void) | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const distanceFormat = new Intl.NumberFormat(locale === "en" ? "en-GB" : locale, { maximumFractionDigits: 1 });
  function sectorLabel(sector: Practitioner["conventionnement"]) {
    if (sector === undefined) return undefined;
    return t(sector === "secteur-2-optam" ? "chat.directory.optam" : `booking.sector.${sector}`);
  }

  return (
    <DirectoryResults
      label={t("chat.directory.results")}
      specialty={filters.specialty}
      place={[filters.postalCode, sectorLabel(filters.conventionnement)].filter(Boolean).join(" · ")}
      items={practitioners.map(({ rpps, firstName, lastName, address, conventionnement, distanceKm, phone }) => ({
        id: JSON.stringify([rpps, address.postalCode, address.line]),
        name: `${firstName} ${lastName}`,
        description: [
          address.city,
          distanceKm === undefined ? undefined : t("chat.directory.distance").replace("{distance}", distanceFormat.format(distanceKm)),
          sectorLabel(conventionnement),
        ].filter(Boolean).join(" · "),
        address: [address.line, `${address.postalCode} ${address.city}`].filter(Boolean).join(", "),
        phone: demo ? undefined : phone,
        bookingLink: (
          <Link className="ui-button ui-button--secondary" href={`/booking?practitioner=${encodeURIComponent(rpps)}`}>
            {t("booking.title")}
          </Link>
        ),
      }))}
      source={demo ? undefined : t("chat.directory.source")}
      refineLabel={t("chat.directory.refine")}
      onRefine={onRefine}
    />
  );
}
