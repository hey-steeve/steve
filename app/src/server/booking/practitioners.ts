import {
  createAnnuaireSanteClient,
  searchPractitioners,
  type DirectorySearchFailureReason,
  type PractitionerSource,
} from "@steve/directory";
import type { Practitioner } from "@steve/shared";
import { parseDirectoryFilters } from "../../chat/directory-query";
import { envString } from "../../app/api/env";
import { demoPractitioners, parisOrigin } from "../../chat/demo-practitioners";
import { live, scripted, type Sourced } from "../view-models/provenance";

export type BookingPractitioner = Sourced<Practitioner>;
export type DirectoryErrorReason = "rate-limited" | "unavailable";
export type PractitionerSearchOutcome =
  | { readonly kind: "results"; readonly practitioners: readonly BookingPractitioner[] }
  | { readonly kind: "empty" }
  | { readonly kind: "invalid" }
  | { readonly kind: "error"; readonly reason: DirectoryErrorReason };
export type PractitionerSelection =
  | { readonly kind: "selected"; readonly practitioner: BookingPractitioner }
  | { readonly kind: "not-found" }
  | { readonly kind: "error"; readonly reason: DirectoryErrorReason };
export type BookingDirectoryDeps = {
  readonly apiKey?: string | undefined;
  readonly fetch?: typeof globalThis.fetch;
};

const SEARCH_LIMIT = 6;
const RPPS_RE = /^\d{11}$/u;

function classify(reason: DirectorySearchFailureReason): DirectoryErrorReason | "invalid" {
  switch (reason) {
    case "rate-limited":
      return "rate-limited";
    case "timeout":
    case "http":
    case "network":
    case "malformed":
    case "missing-api-key":
      return "unavailable";
    case "invalid-query":
    case "unknown-specialty":
      return "invalid";
  }
}

function resolveApiKey(deps: BookingDirectoryDeps): string | undefined {
  const key = "apiKey" in deps ? deps.apiKey : envString("ESANTE_API_KEY");
  return key === undefined || key.trim() === "" ? undefined : key.trim();
}

function liveClient(apiKey: string, deps: BookingDirectoryDeps) {
  return createAnnuaireSanteClient({ apiKey, ...(deps.fetch ? { fetch: deps.fetch } : {}) });
}

export async function searchBookingPractitioners(
  input: unknown,
  deps: BookingDirectoryDeps = {},
): Promise<PractitionerSearchOutcome> {
  const filters = parseDirectoryFilters(input);
  if (filters === undefined) return { kind: "invalid" };
  const apiKey = resolveApiKey(deps);
  const source: PractitionerSource =
    apiKey === undefined
      ? {
          fetchPractitioners: ({ specialty }) =>
            Promise.resolve({
              ok: true,
              practitioners: demoPractitioners.filter((item) => item.specialtyCode === specialty.code),
            }),
        }
      : liveClient(apiKey, deps);
  const { maxDistanceKm, ...criteria } = filters;
  const outcome = await searchPractitioners(
    {
      ...criteria, limit: SEARCH_LIMIT,
      ...(maxDistanceKm === undefined ? {} : { maxDistanceKm: Number(maxDistanceKm), origin: parisOrigin }),
    },
    { source },
  );
  if (!outcome.ok) {
    const mapped = classify(outcome.reason);
    return mapped === "invalid" ? { kind: "invalid" } : { kind: "error", reason: mapped };
  }
  const tag = apiKey === undefined ? scripted<Practitioner> : live<Practitioner>;
  const practitioners = outcome.result.practitioners.slice(0, SEARCH_LIMIT).map((item) => tag(item));
  return practitioners.length === 0 ? { kind: "empty" } : { kind: "results", practitioners };
}

export async function resolvePractitionerSelection(
  rpps: unknown,
  deps: BookingDirectoryDeps = {},
): Promise<PractitionerSelection> {
  if (typeof rpps !== "string" || !RPPS_RE.test(rpps)) return { kind: "not-found" };
  const apiKey = resolveApiKey(deps);
  if (apiKey === undefined) {
    const found = demoPractitioners.find((item) => item.rpps === rpps);
    return found === undefined ? { kind: "not-found" } : { kind: "selected", practitioner: scripted(found) };
  }
  const outcome = await liveClient(apiKey, deps).fetchPractitionerByRpps(rpps);
  if (!outcome.ok) {
    const mapped = classify(outcome.reason);
    return { kind: "error", reason: mapped === "invalid" ? "unavailable" : mapped };
  }
  const found = outcome.practitioners.find((item) => item.rpps === rpps);
  return found === undefined ? { kind: "not-found" } : { kind: "selected", practitioner: live(found) };
}
