import { expect, it } from "vitest";
import { parseDirectoryFilters } from "./directory-query";

const query = { specialty: "généraliste", postalCode: "75011", conventionnement: "secteur-1" };

it.each(["2", "5", "10"])("accepts a distance of %s km alongside a contract sector", (maxDistanceKm) => {
  expect(parseDirectoryFilters({ ...query, maxDistanceKm })).toEqual({ ...query, maxDistanceKm });
});

it.each(["", "3", "02", " 2", "2.0", "Infinity", 2, ["2"], null])("rejects an invalid distance (%j)", (maxDistanceKm) => {
  expect(parseDirectoryFilters({ ...query, maxDistanceKm })).toBeUndefined();
});

it("accepts searches without a distance and keeps chat's original filters", () => {
  expect(parseDirectoryFilters(query)).toEqual(query);
  expect(parseDirectoryFilters({ ...query, maxDistanceKm: "3" }, { includeDistance: false })).toEqual(query);
  expect(parseDirectoryFilters({ ...query, conventionnement: "secteur-3" }, { includeDistance: false })).toBeUndefined();
});
