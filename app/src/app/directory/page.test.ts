import { redirect } from "next/navigation";
import { beforeEach, expect, it, vi } from "vitest";
import DirectoryPage from "./page";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

beforeEach(() => {
  vi.mocked(redirect).mockClear();
});

it("redirects to Booking without a query when search params are absent", async () => {
  await DirectoryPage({});
  expect(redirect).toHaveBeenCalledExactlyOnceWith("/booking");
});

it("forwards and encodes all Booking search parameters", async () => {
  await DirectoryPage({
    searchParams: Promise.resolve({
      specialty: "médecine générale",
      postalCode: "75011",
      practitioner: "10000000001",
      maxDistanceKm: "2",
      conventionnement: "secteur-1",
    }),
  });
  expect(redirect).toHaveBeenCalledExactlyOnceWith(
    "/booking?specialty=m%C3%A9decine+g%C3%A9n%C3%A9rale&postalCode=75011&practitioner=10000000001&maxDistanceKm=2&conventionnement=secteur-1",
  );
});

it("ignores the Booking demo scenario and unknown query parameters", async () => {
  await DirectoryPage({
    searchParams: Promise.resolve({
      practitioner: "10000000001",
      scenario: "refused",
      unknown: "ignored",
    }),
  });
  expect(redirect).toHaveBeenCalledExactlyOnceWith("/booking?practitioner=10000000001");
});

it.each([
  { params: { specialty: ["dentiste"], postalCode: "75011" }, href: "/booking?postalCode=75011" },
  { params: { specialty: "dentiste", postalCode: ["75011", "75012"] }, href: "/booking?specialty=dentiste" },
  { params: { specialty: ["dentiste"], postalCode: ["75011"], practitioner: ["10000000001"],
    maxDistanceKm: ["2", "5"], conventionnement: ["secteur-1"] }, href: "/booking" },
])("ignores array values in $params", async ({ params, href }) => {
  await DirectoryPage({ searchParams: Promise.resolve(params) });
  expect(redirect).toHaveBeenCalledExactlyOnceWith(href);
});
