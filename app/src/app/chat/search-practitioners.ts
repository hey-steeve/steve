"use server";

import { createAnnuaireSanteClient, searchPractitioners } from "@steve/directory";
import type { Practitioner } from "@steve/shared";
import { demoPractitioners } from "../../chat/demo-practitioners";
import { parseDirectoryFilters } from "../../chat/directory-query";
import { envString } from "../api/env";

export type DirectoryResult =
  | { readonly kind: "found"; readonly practitioners: readonly Practitioner[]; readonly demo: boolean }
  | { readonly kind: "failed" };

const demoOrigin = { lat: 48.858, lon: 2.371 };
export async function runPractitionerSearch(input: unknown): Promise<DirectoryResult> {
  const parsed = parseDirectoryFilters(input, { includeDistance: false });
  if (parsed === undefined) return { kind: "failed" };
  const { maxDistanceKm: _unused, ...filters } = parsed;
  const apiKey = envString("ESANTE_API_KEY");
  const demo = apiKey === undefined;
  const outcome = await searchPractitioners(
    { ...filters, limit: 4, ...(demo && filters.postalCode === "75011" ? { origin: demoOrigin } : {}) },
    {
      source: apiKey === undefined
        ? { fetchPractitioners: ({ specialty }) => Promise.resolve({
            ok: true,
            practitioners: demoPractitioners.filter((item) => item.specialtyCode === specialty.code),
          }) }
        : createAnnuaireSanteClient({ apiKey }),
    },
  );
  return outcome.ok
    ? { kind: "found", practitioners: outcome.result.practitioners, demo }
    : { kind: "failed" };
}
