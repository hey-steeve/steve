import { conventionnements, type Conventionnement } from "@steve/shared";

export const directoryDistances = ["2", "5", "10"] as const;

export type DirectoryFilters = {
  readonly specialty: string;
  readonly postalCode: string;
  readonly conventionnement?: Conventionnement;
  readonly maxDistanceKm?: typeof directoryDistances[number];
};

export const sectorLabels: Record<Conventionnement, string> = {
  "secteur-1": "Sector 1",
  "secteur-2": "Sector 2",
  "secteur-2-optam": "Sector 2 OPTAM",
  "non-conventionne": "Not contracted",
};

export function parseDirectorySelections({ maxDistanceKm, conventionnement }: {
  maxDistanceKm?: unknown;
  conventionnement?: unknown;
}) {
  return {
    maxDistanceKm: directoryDistances.find((entry) => entry === maxDistanceKm),
    conventionnement: conventionnements.find((entry) => entry === conventionnement),
  };
}

export function parseDirectoryFilters(value: unknown, { includeDistance = true } = {}): DirectoryFilters | undefined {
  if (typeof value !== "object" || value === null || !("specialty" in value) || !("postalCode" in value)) {
    return;
  }
  const { specialty, postalCode } = value;
  if (
    typeof specialty !== "string" || specialty.trim() === "" || specialty.length > 80 ||
    typeof postalCode !== "string" || !/^\d{5}$/u.test(postalCode)
  ) {
    return;
  }
  const sector = "conventionnement" in value ? value.conventionnement : undefined;
  const distance = includeDistance && "maxDistanceKm" in value ? value.maxDistanceKm : undefined;
  const { maxDistanceKm, conventionnement } = parseDirectorySelections({ maxDistanceKm: distance, conventionnement: sector });
  if (sector !== undefined && conventionnement === undefined) return;
  if (distance !== undefined && maxDistanceKm === undefined) return;
  return {
    specialty, postalCode,
    ...(maxDistanceKm === undefined ? {} : { maxDistanceKm }),
    ...(conventionnement === undefined ? {} : { conventionnement }),
  };
}
