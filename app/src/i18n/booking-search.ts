import { conventionnements } from "@steve/shared";
import { directoryDistances } from "../chat/directory-query";
import type { CatalogKey } from "./catalogs/fr";

export function bookingSearchLabels(t: (key: CatalogKey) => string) {
  return {
    specialty: t("booking.specialty"), example: t("booking.specialty.example"),
    postalCode: t("booking.postalCode"), submit: t("booking.search"),
    maxDistanceKm: {
      label: t("booking.distance.label"),
      options: [
        { value: "", label: t("booking.distance.any") },
        ...directoryDistances.map((value) => ({ value, label: t("booking.distance.km").replace("{distance}", value) })),
      ],
    },
    conventionnement: {
      label: t("booking.sector.label"),
      options: [
        { value: "", label: t("booking.sector.all") },
        ...conventionnements.map((value) => ({ value, label: t(`booking.sector.${value}`) })),
      ],
    },
  };
}
